/**
 * VS Code / Open VSX extension entrypoint for `bak`.
 *
 * Security invariants:
 * - Zero business logic: delegates orchestration to `BakController`.
 * - Every CLI call runs `bak --json` via `execFile` with `shell: false`.
 * - User-level `bak.binaryPath` only (`globalValue`); workspace settings are ignored.
 * - No `include_credentials` or passphrase settings exist in VS Code configuration.
 * - All diffs are masked in a read-only virtual document (`bak-diff:`).
 */

import * as vscode from "vscode";
import { BakClient, resolveBinaryPath } from "./cli";
import { BakController } from "./controller";
import type { SemanticIcon, StatusBarPresentation } from "./format";

const DIFF_SCHEME = "bak-diff";
const DIFF_URI = vscode.Uri.parse(`${DIFF_SCHEME}:latest.diff`);

const CODICON_MAP: Record<SemanticIcon, string> = {
  shield: "$(shield)",
  warning: "$(warning)",
  error: "$(error)",
  history: "$(history)",
  check: "$(check)",
  skip: "$(circle-slash)",
};

function renderCodicon(icon: SemanticIcon): string {
  return CODICON_MAP[icon];
}

class BakDiffProvider implements vscode.TextDocumentContentProvider {
  private readonly emitter = new vscode.EventEmitter<vscode.Uri>();
  private readonly contents = new Map<string, string>();

  readonly onDidChange = this.emitter.event;

  setContent(uri: vscode.Uri, text: string): void {
    this.contents.set(uri.toString(), text);
    this.emitter.fire(uri);
  }

  clear(uri: vscode.Uri): void {
    this.contents.delete(uri.toString());
  }

  provideTextDocumentContent(uri: vscode.Uri): string {
    return this.contents.get(uri.toString()) ?? "No diff loaded.\n";
  }

  dispose(): void {
    this.contents.clear();
    this.emitter.dispose();
  }
}

function applyStatusBar(
  item: vscode.StatusBarItem,
  view: StatusBarPresentation,
): void {
  item.text = `${renderCodicon(view.icon)} ${view.text}`;
  item.tooltip = view.tooltip;
  if (view.tone === "warning") {
    item.backgroundColor = new vscode.ThemeColor("statusBarItem.warningBackground");
    item.color = new vscode.ThemeColor("statusBarItem.warningForeground");
  } else if (view.tone === "error") {
    item.backgroundColor = new vscode.ThemeColor("statusBarItem.errorBackground");
    item.color = new vscode.ThemeColor("statusBarItem.errorForeground");
  } else {
    item.backgroundColor = undefined;
    item.color = undefined;
  }
}

export function activate(context: vscode.ExtensionContext): void {
  const output = vscode.window.createOutputChannel("bak");
  const diffProvider = new BakDiffProvider();
  const statusBar = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Right,
    100,
  );
  statusBar.command = "bak.status";
  statusBar.text = "$(sync~spin) bak";
  statusBar.tooltip = "Refreshing bak status...";
  statusBar.show();

  context.subscriptions.push(
    output,
    diffProvider,
    statusBar,
    vscode.workspace.registerTextDocumentContentProvider(DIFF_SCHEME, diffProvider),
  );

  const controller = new BakController({
    createClient: () => {
      const config = vscode.workspace.getConfiguration("bak");
      return new BakClient({
        binaryPath: resolveBinaryPath(config, {
          onRejected: (reason) => {
            output.appendLine(
              `[warning] ignoring invalid user-level bak.binaryPath (${reason}); falling back to "bak"`,
            );
          },
        }),
      });
    },
    setStatusBar: (view) => applyStatusBar(statusBar, view),
    appendOutput: (line) => output.appendLine(line),
    showOutput: (preserveFocus = true) => output.show(preserveFocus),
    showInfo: (message) => {
      void vscode.window.showInformationMessage(message);
    },
    showWarning: (message) => {
      void vscode.window.showWarningMessage(message);
    },
    showError: (message) => {
      void vscode.window.showErrorMessage(message);
    },
    confirmModal: async (modal) => {
      const choice = await vscode.window.showWarningMessage(
        modal.message,
        { modal: true, detail: modal.detail },
        modal.confirmLabel,
      );
      return choice === modal.confirmLabel;
    },
    pickSnapshot: async (items, options) => {
      const quickItems = items.map((choice) => ({
        label: choice.label,
        description: choice.description,
        detail: choice.detail,
        choice,
      }));
      const picked = await vscode.window.showQuickPick(quickItems, {
        title: options.title,
        placeHolder: options.placeHolder,
        matchOnDescription: true,
        matchOnDetail: true,
      });
      return picked?.choice;
    },
    pickDoctorItem: async (items, options) => {
      const quickItems = items.map((item) => ({
        ...item,
        label: `${renderCodicon(item.icon)} ${item.label}`,
      }));
      return vscode.window.showQuickPick(quickItems, {
        title: options.title,
        placeHolder: options.placeHolder,
      });
    },
    showDiffDocument: async (content) => {
      diffProvider.setContent(DIFF_URI, content);
      const doc = await vscode.workspace.openTextDocument(DIFF_URI);
      await vscode.window.showTextDocument(doc, { preview: true });
    },
    clearDiffDocument: () => diffProvider.clear(DIFF_URI),
  });

  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("bak.binaryPath")) {
        void controller.refreshStatus(false);
      }
    }),
    vscode.workspace.onDidCloseTextDocument((doc) => {
      if (doc.uri.toString() === DIFF_URI.toString()) {
        controller.clearDiff();
      }
    }),
    vscode.commands.registerCommand("bak.status", () => controller.refreshStatus(true)),
    vscode.commands.registerCommand("bak.snap", () => controller.runSnapFlow()),
    vscode.commands.registerCommand("bak.diff", () => controller.runDiffFlow()),
    vscode.commands.registerCommand("bak.restore", () => controller.runRestoreFlow()),
    vscode.commands.registerCommand("bak.undo", () => controller.runUndoFlow()),
    vscode.commands.registerCommand("bak.doctor", () => controller.runDoctorFlow()),
    vscode.commands.registerCommand("bak.toggleCredentials", () =>
      controller.runToggleCredentialsFlow(),
    ),
  );

  void controller.refreshStatus(false);
}

export function deactivate(): void {
  // All disposables are registered on context.subscriptions.
}
