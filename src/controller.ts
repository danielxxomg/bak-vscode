/**
 * Pure extension orchestration controller for `bak-vscode`.
 * Zero VS Code imports so status refresh, restore/undo flows, diff previews,
 * doctor reporting, and credential toggles are unit-tested directly under Node.
 */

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
  type DoctorPickView,
  type ModalSpec,
  type SnapshotPickView,
  type StatusBarPresentation,
} from "./format";
import { LatestRequestGuard } from "./request-guard";
import {
  BakCliError,
  type BakSuccessEnvelope,
  type ConfigData,
  type DiffData,
  type DoctorData,
  type ListData,
  type RestoreData,
  type SnapData,
  type StatusData,
} from "./types";

export interface BakClientLike {
  status(): Promise<BakSuccessEnvelope<"status", StatusData>>;
  snap(): Promise<BakSuccessEnvelope<"snap", SnapData>>;
  list(limit?: number): Promise<BakSuccessEnvelope<"list", ListData>>;
  diff(from?: string, to?: string): Promise<BakSuccessEnvelope<"diff", DiffData>>;
  restorePreview(
    snapshotId: string,
  ): Promise<BakSuccessEnvelope<"restore" | "undo", RestoreData>>;
  restoreApply(
    snapshotId: string,
    confirmToken: string,
  ): Promise<BakSuccessEnvelope<"restore" | "undo", RestoreData>>;
  undoPreview(): Promise<BakSuccessEnvelope<"restore" | "undo", RestoreData>>;
  undoApply(
    confirmToken: string,
  ): Promise<BakSuccessEnvelope<"restore" | "undo", RestoreData>>;
  doctor(): Promise<BakSuccessEnvelope<"doctor", DoctorData>>;
  setIncludeCredentials(
    enabled: boolean,
  ): Promise<BakSuccessEnvelope<"config", ConfigData>>;
}

export interface BakControllerHost {
  createClient(): BakClientLike;
  setStatusBar(view: StatusBarPresentation): void;
  appendOutput(line: string): void;
  showOutput(preserveFocus?: boolean): void;
  showInfo(message: string): void;
  showWarning(message: string): void;
  showError(message: string): void;
  confirmModal(modal: ModalSpec): Promise<boolean>;
  pickSnapshot(
    items: readonly SnapshotPickView[],
    options: { title: string; placeHolder: string },
  ): Promise<SnapshotPickView | undefined>;
  pickDoctorItem(
    items: readonly DoctorPickView[],
    options: { title: string; placeHolder: string },
  ): Promise<DoctorPickView | undefined>;
  showDiffDocument(content: string): Promise<void>;
  clearDiffDocument(): void;
  nowIso?(): string;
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

export class BakController {
  private readonly host: BakControllerHost;
  private readonly statusRefreshGuard = new LatestRequestGuard();

  constructor(host: BakControllerHost) {
    this.host = host;
  }

  private timestamp(): string {
    return this.host.nowIso ? this.host.nowIso() : new Date().toISOString();
  }

  private logError(action: string, err: BakCliError): void {
    this.host.appendOutput(`[error] ${action}: ${formatCliError(err)}`);
  }

  async refreshStatus(interactive: boolean): Promise<void> {
    const requestId = this.statusRefreshGuard.next();
    try {
      const response = await this.host.createClient().status();
      if (!this.statusRefreshGuard.isLatest(requestId)) {
        return;
      }
      this.host.setStatusBar(formatStatusBar(response.data));
      if (interactive) {
        const summary = formatStatusSummary(response.data);
        this.host.appendOutput(`[status] ${this.timestamp()}`);
        this.host.appendOutput(summary.report);
        for (const warning of response.warnings) {
          this.host.appendOutput(`[warning] ${warning}`);
        }
        this.host.showOutput(true);
        if (response.data.security.include_credentials) {
          this.host.showWarning(summary.notification);
        } else {
          this.host.showInfo(summary.notification);
        }
      }
    } catch (unknownErr) {
      if (!this.statusRefreshGuard.isLatest(requestId)) {
        return;
      }
      const err = toBakError(unknownErr);
      this.host.setStatusBar(formatStatusBar(null, err));
      this.logError("status", err);
      if (interactive) {
        this.host.showError(formatCliError(err));
      }
    }
  }

  private async executeRestore(
    kind: "restore" | "undo",
    snapshotId?: string,
  ): Promise<void> {
    const client = this.host.createClient();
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
    const confirmed = await this.host.confirmModal(modal);
    if (!confirmed) {
      this.host.appendOutput(`[${kind}] cancelled by user`);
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
    this.host.appendOutput(`[${kind}] ${message}`);
    this.host.showInfo(message);
    await this.refreshStatus(false);
  }

  async runSnapFlow(): Promise<void> {
    try {
      const response = await this.host.createClient().snap();
      const message = formatSnapSummary(response.data);
      this.host.appendOutput(`[snap] ${message}`);
      this.host.showInfo(message);
      await this.refreshStatus(false);
    } catch (unknownErr) {
      const err = toBakError(unknownErr);
      this.logError("snap", err);
      this.host.showError(formatCliError(err));
    }
  }

  async runDiffFlow(): Promise<void> {
    try {
      const response = await this.host.createClient().diff();
      const content = formatDiffDocument(response.data, response.warnings);
      await this.host.showDiffDocument(content);
    } catch (unknownErr) {
      const err = toBakError(unknownErr);
      this.logError("diff", err);
      this.host.showError(formatCliError(err));
    }
  }

  async runRestoreFlow(): Promise<void> {
    try {
      const list = await this.host.createClient().list(25);
      if (list.data.snapshots.length === 0) {
        this.host.showInfo("bak: no snapshots found.");
        return;
      }
      const items = list.data.snapshots.map((snap) =>
        formatSnapshotPickItem(snap),
      );
      const picked = await this.host.pickSnapshot(items, {
        title: "bak: Select Snapshot to Restore (Dry-Run Preview First)",
        placeHolder: "Choose a snapshot",
      });
      if (!picked) {
        return;
      }
      await this.executeRestore("restore", picked.snapshotId);
    } catch (unknownErr) {
      const err = toBakError(unknownErr);
      this.logError("restore", err);
      this.host.showError(formatCliError(err));
    }
  }

  async runUndoFlow(): Promise<void> {
    try {
      await this.executeRestore("undo");
    } catch (unknownErr) {
      const err = toBakError(unknownErr);
      this.logError("undo", err);
      this.host.showError(formatCliError(err));
    }
  }

  async runDoctorFlow(): Promise<void> {
    try {
      const response = await this.host.createClient().doctor();
      this.host.appendOutput(`[doctor] ${this.timestamp()}`);
      this.host.appendOutput(
        formatDoctorReport(response.data, response.warnings),
      );
      this.host.showOutput(true);

      const picked = await this.host.pickDoctorItem(
        formatDoctorQuickPickItems(response.data),
        {
          title: response.data.healthy
            ? "bak doctor — Healthy"
            : "bak doctor — Issues Detected",
          placeHolder:
            "Review checks (full report written to bak Output channel)",
        },
      );
      if (picked) {
        this.host.showOutput(true);
      }
    } catch (unknownErr) {
      const err = toBakError(unknownErr);
      this.logError("doctor", err);
      this.host.showError(formatCliError(err));
    }
  }

  async runToggleCredentialsFlow(): Promise<void> {
    try {
      const client = this.host.createClient();
      const status = await client.status();
      const currentlyEnabled = status.data.security.include_credentials;
      const targetEnabled = !currentlyEnabled;
      const modal = formatToggleCredentialsModal(currentlyEnabled);

      const confirmed = await this.host.confirmModal(modal);
      if (!confirmed) {
        this.host.appendOutput("[toggleCredentials] cancelled by user");
        return;
      }

      await client.setIncludeCredentials(targetEnabled);
      this.host.appendOutput(
        `[toggleCredentials] include_credentials set to ${targetEnabled}`,
      );
      if (targetEnabled) {
        this.host.showWarning(
          "bak: credential capture is now ENABLED (local CAS + encrypted-only export).",
        );
      } else {
        this.host.showInfo(
          "bak: credential capture is now disabled (default safe mode).",
        );
      }
      await this.refreshStatus(false);
    } catch (unknownErr) {
      const err = toBakError(unknownErr);
      this.logError("toggleCredentials", err);
      this.host.showError(formatCliError(err));
    }
  }

  clearDiff(): void {
    this.host.clearDiffDocument();
  }
}
