/**
 * VS Code / Open VSX extension entrypoint for `bak`.
 *
 * Security invariants:
 * - Zero business logic: every action shells out to `bak --json` via `execFile`
 *   with `shell: false`.
 * - User-level `bak.binaryPath` only (`globalValue`); workspace settings are ignored.
 * - No `include_credentials` or passphrase settings exist in VS Code configuration.
 * - All diffs are masked in a read-only virtual document (`bak-diff:`).
 */

import * as vscode from "vscode";
import { BakClient, resolveBinaryPath } from "./cli";
import { LatestRequestGuard } from "./request-guard";
import {
  formatCliError,
  formatDiffDocument,
  formatDoctorQuickPickItems,
  formatDoctorReport,
  formatRestoreAppliedMessage,
  formatRestoreConfirmModal,
  formatSnapSummary,
  formatSnapshotPickItem,
  formatStatusBar,
  formatStatusSummary,
  formatToggleCredentialsModal,
} from "./format";
import { BakCliError } from "./types";

const DIFF_SCHEME = "bak-diff";
const DIFF_URI = vscode.Uri.parse(`${DIFF_SCHEME}:latest.diff`);

class BakDiffProvider implements vscode.TextDocumentContentProvider {
  private readonly emitter = new vscode.EventEmitter<vscode.Uri>();
  private readonly contents = new Map<string, string>();

  readonly onDidChange = this.emitter.event;

  setContent(uri: vscode.Uri, text: string): void {
    this.contents.set(uri.toString(), text);
    this.emitter.fire(uri);
  }

  provideTextDocumentContent(uri: vscode.Uri): string {
    return this.contents.get(uri.toString()) ?? "No diff loaded.\n";
  }

  dispose(): void {
    this.contents.clear();
    this.emitter.dispose();
  }
}

function toBakError(error: unknown): BakCliError {
  if (error instanceof BakCliError) {
    return error;
  }
  return new BakCliError({
    code: "EXEC_FAILED",
    message: "unexpected extension error while invoking bak",
    retryable: false,
    hint: "open the bak Output channel for details",
    exitCode: null,
  });
}

function createClient(): BakClient {
  const config = vscode.workspace.getConfiguration("bak");
  return new BakClient({
    binaryPath: resolveBinaryPath(config),
  });
}

function applyStatusBar(
  item: vscode.StatusBarItem,
  view: ReturnType<typeof formatStatusBar>,
): void {
  item.text = view.text;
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

  const logError = (action: string, err: BakCliError): void => {
    output.appendLine(`[error] ${action}: ${formatCliError(err)}`);
  };

  const statusRefreshGuard = new LatestRequestGuard();

  const refreshStatus = async (interactive: boolean): Promise<void> => {
    const requestId = statusRefreshGuard.next();
    try {
      const response = await createClient().status();
      if (!statusRefreshGuard.isLatest(requestId)) {
        return;
      }
      applyStatusBar(statusBar, formatStatusBar(response.data));
      if (interactive) {
        const summary = formatStatusSummary(response.data);
        output.appendLine(`[status] ${new Date().toISOString()}`);
        output.appendLine(summary.report);
        for (const warning of response.warnings) {
          output.appendLine(`[warning] ${warning}`);
        }
        output.show(true);
        if (response.data.security.include_credentials) {
          void vscode.window.showWarningMessage(summary.notification);
        } else {
          void vscode.window.showInformationMessage(summary.notification);
        }
      }
    } catch (unknownErr) {
      if (!statusRefreshGuard.isLatest(requestId)) {
        return;
      }
      const err = toBakError(unknownErr);
      applyStatusBar(statusBar, formatStatusBar(null, err));
      logError("status", err);
      if (interactive) {
        void vscode.window.showErrorMessage(formatCliError(err));
      }
    }
  };

  const runRestoreFlow = async (kind: "restore" | "undo", snapshotId?: string): Promise<void> => {
    const client = createClient();
    const preview =
      kind === "undo"
        ? await client.undoPreview()
        : await client.restorePreview(snapshotId ?? "");

    if (!preview.data.confirm_token) {
      throw new BakCliError({
        code: "INVALID_OUTPUT",
        message: `${kind} preview did not include a confirm_token`,
        retryable: false,
        hint: "re-run the command after updating bak",
        exitCode: null,
      });
    }

    const modal = formatRestoreConfirmModal(preview.data, kind);
    const choice = await vscode.window.showWarningMessage(
      modal.message,
      { modal: true, detail: modal.detail },
      modal.confirmLabel,
    );
    if (choice !== modal.confirmLabel) {
      output.appendLine(`[${kind}] cancelled by user`);
      return;
    }

    const applied =
      kind === "undo"
        ? await client.undoApply(preview.data.confirm_token)
        : await client.restoreApply(
            preview.data.target_snapshot_id,
            preview.data.confirm_token,
          );
    const message = formatRestoreAppliedMessage(applied.data, kind);
    output.appendLine(`[${kind}] ${message}`);
    void vscode.window.showInformationMessage(message);
    await refreshStatus(false);
  };

  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("bak.binaryPath")) {
        void refreshStatus(false);
      }
    }),

    vscode.commands.registerCommand("bak.status", async () => {
      await refreshStatus(true);
    }),

    vscode.commands.registerCommand("bak.snap", async () => {
      try {
        const response = await createClient().snap();
        const message = formatSnapSummary(response.data);
        output.appendLine(`[snap] ${message}`);
        void vscode.window.showInformationMessage(message);
        await refreshStatus(false);
      } catch (unknownErr) {
        const err = toBakError(unknownErr);
        logError("snap", err);
        void vscode.window.showErrorMessage(formatCliError(err));
      }
    }),

    vscode.commands.registerCommand("bak.diff", async () => {
      try {
        const response = await createClient().diff();
        const content = formatDiffDocument(response.data, response.warnings);
        diffProvider.setContent(DIFF_URI, content);
        const doc = await vscode.workspace.openTextDocument(DIFF_URI);
        await vscode.window.showTextDocument(doc, { preview: true });
      } catch (unknownErr) {
        const err = toBakError(unknownErr);
        logError("diff", err);
        void vscode.window.showErrorMessage(formatCliError(err));
      }
    }),

    vscode.commands.registerCommand("bak.restore", async () => {
      try {
        const list = await createClient().list(25);
        if (list.data.snapshots.length === 0) {
          void vscode.window.showInformationMessage("bak: no snapshots found.");
          return;
        }
        const items = list.data.snapshots.map((snap) => {
          const view = formatSnapshotPickItem(snap);
          return {
            label: view.label,
            description: view.description,
            detail: view.detail,
            snapshotId: view.snapshotId,
          };
        });
        const picked = await vscode.window.showQuickPick(items, {
          title: "bak: Select Snapshot to Restore (Dry-Run Preview First)",
          placeHolder: "Choose a snapshot",
          matchOnDescription: true,
          matchOnDetail: true,
        });
        if (!picked) {
          return;
        }
        await runRestoreFlow("restore", picked.snapshotId);
      } catch (unknownErr) {
        const err = toBakError(unknownErr);
        logError("restore", err);
        void vscode.window.showErrorMessage(formatCliError(err));
      }
    }),

    vscode.commands.registerCommand("bak.undo", async () => {
      try {
        await runRestoreFlow("undo");
      } catch (unknownErr) {
        const err = toBakError(unknownErr);
        logError("undo", err);
        void vscode.window.showErrorMessage(formatCliError(err));
      }
    }),

    vscode.commands.registerCommand("bak.doctor", async () => {
      try {
        const response = await createClient().doctor();
        output.appendLine(`[doctor] ${new Date().toISOString()}`);
        output.appendLine(formatDoctorReport(response.data, response.warnings));
        output.show(true);

        const picked = await vscode.window.showQuickPick(
          formatDoctorQuickPickItems(response.data),
          {
            title: response.data.healthy
              ? "bak doctor — Healthy"
              : "bak doctor — Issues Detected",
            placeHolder: "Review checks (full report written to bak Output channel)",
          },
        );
        if (picked) {
          output.show(true);
        }
      } catch (unknownErr) {
        const err = toBakError(unknownErr);
        logError("doctor", err);
        void vscode.window.showErrorMessage(formatCliError(err));
      }
    }),

    vscode.commands.registerCommand("bak.toggleCredentials", async () => {
      try {
        const client = createClient();
        const status = await client.status();
        const currentlyEnabled = status.data.security.include_credentials;
        const targetEnabled = !currentlyEnabled;
        const modal = formatToggleCredentialsModal(currentlyEnabled);

        const choice = await vscode.window.showWarningMessage(
          modal.message,
          { modal: true, detail: modal.detail },
          modal.confirmLabel,
        );
        if (choice !== modal.confirmLabel) {
          output.appendLine("[toggleCredentials] cancelled by user");
          return;
        }

        await client.setIncludeCredentials(targetEnabled);
        output.appendLine(
          `[toggleCredentials] include_credentials set to ${targetEnabled}`,
        );
        if (targetEnabled) {
          void vscode.window.showWarningMessage(
            "bak: credential capture is now ENABLED (local CAS + encrypted-only export).",
          );
        } else {
          void vscode.window.showInformationMessage(
            "bak: credential capture is now disabled (default safe mode).",
          );
        }
        await refreshStatus(false);
      } catch (unknownErr) {
        const err = toBakError(unknownErr);
        logError("toggleCredentials", err);
        void vscode.window.showErrorMessage(formatCliError(err));
      }
    }),
  );

  void refreshStatus(false);
}

export function deactivate(): void {
  // All disposables are registered on context.subscriptions.
}
