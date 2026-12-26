/**
 * Pure extension orchestration controller for `bak-vscode`.
 * Zero VS Code imports so status refresh, paginated snapshot pickers,
 * double-restore locking, diff previews, doctor reporting, and credential
 * toggles are unit-tested directly under Node.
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

const LIST_PAGE_SIZE = 25;

export type SnapshotPickChoice =
  | {
      kind: "latest";
      label: string;
      description: string;
      detail: string;
    }
  | {
      kind: "snapshot";
      label: string;
      description: string;
      detail: string;
      snapshotId: string;
    }
  | {
      kind: "load_more";
      label: string;
      description: string;
      detail: string;
      cursor: string;
    };

export interface BakClientLike {
  status(): Promise<BakSuccessEnvelope<"status", StatusData>>;
  snap(): Promise<BakSuccessEnvelope<"snap", SnapData>>;
  list(
    limit?: number,
    cursor?: string,
  ): Promise<BakSuccessEnvelope<"list", ListData>>;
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
    items: readonly SnapshotPickChoice[],
    options: { title: string; placeHolder: string },
  ): Promise<SnapshotPickChoice | undefined>;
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
  private mutationInFlight = false;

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

  private async pickSnapshotPaginated(
    client: BakClientLike,
    options: {
      title: string;
      placeHolder: string;
      includeLatest: boolean;
    },
  ): Promise<
    | { kind: "latest" }
    | { kind: "snapshot"; snapshotId: string }
    | { kind: "empty" }
    | { kind: "cancelled" }
  > {
    const accumulated: SnapshotPickChoice[] = [];
    const seenCursors = new Set<string>();
    let cursor: string | undefined;
    let nextCursor: string | null = null;

    for (;;) {
      try {
        const page = await client.list(LIST_PAGE_SIZE, cursor);
        for (const snap of page.data.snapshots) {
          accumulated.push({
            kind: "snapshot",
            ...formatSnapshotPickItem(snap),
          });
        }
        nextCursor = page.data.next_cursor;
      } catch (unknownErr) {
        if (!options.includeLatest) {
          throw unknownErr;
        }
        const err = toBakError(unknownErr);
        this.logError("diff-list", err);
        if (accumulated.length === 0) {
          this.host.showWarning(
            "bak: snapshot list unavailable; showing latest masked diff.",
          );
          return { kind: "latest" };
        }
        this.host.showWarning(
          "bak: could not load older snapshots; showing loaded history.",
        );
        nextCursor = null;
      }

      if (accumulated.length === 0 && !options.includeLatest) {
        return { kind: "empty" };
      }

      const items: SnapshotPickChoice[] = [];
      if (options.includeLatest) {
        items.push({
          kind: "latest",
          label: "Latest snapshot -> live",
          description: "default",
          detail: "Show masked diff against the most recent snapshot",
        });
      }
      items.push(...accumulated);

      if (nextCursor !== null && !seenCursors.has(nextCursor)) {
        items.push({
          kind: "load_more",
          label: "Load older snapshots...",
          description: `${accumulated.length} loaded`,
          detail: `Fetch next ${LIST_PAGE_SIZE} snapshots from history`,
          cursor: nextCursor,
        });
      }

      const picked = await this.host.pickSnapshot(items, {
        title: options.title,
        placeHolder: options.placeHolder,
      });
      if (!picked) {
        return { kind: "cancelled" };
      }
      if (picked.kind === "load_more") {
        seenCursors.add(picked.cursor);
        cursor = picked.cursor;
        continue;
      }
      if (picked.kind === "latest") {
        return { kind: "latest" };
      }
      return { kind: "snapshot", snapshotId: picked.snapshotId };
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

  private async withMutationLock(
    action: "restore" | "undo",
    run: () => Promise<void>,
  ): Promise<void> {
    if (this.mutationInFlight) {
      const msg = "bak: another restore or undo operation is already in progress.";
      this.host.appendOutput(`[${action}] ignored: mutation already in flight`);
      this.host.showWarning(msg);
      return;
    }
    this.mutationInFlight = true;
    try {
      await run();
    } finally {
      this.mutationInFlight = false;
    }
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
      const client = this.host.createClient();
      const choice = await this.pickSnapshotPaginated(client, {
        title: "bak: Select Baseline for Masked Diff",
        placeHolder: "Compare latest snapshot or pick an older snapshot",
        includeLatest: true,
      });
      if (choice.kind === "cancelled") {
        return;
      }
      const response =
        choice.kind === "snapshot"
          ? await client.diff(choice.snapshotId, "live")
          : await client.diff();
      const content = formatDiffDocument(response.data, response.warnings);
      await this.host.showDiffDocument(content);
    } catch (unknownErr) {
      const err = toBakError(unknownErr);
      this.logError("diff", err);
      this.host.showError(formatCliError(err));
    }
  }

  async runRestoreFlow(): Promise<void> {
    await this.withMutationLock("restore", async () => {
      try {
        const choice = await this.pickSnapshotPaginated(
          this.host.createClient(),
          {
            title: "bak: Select Snapshot to Restore (Dry-Run Preview First)",
            placeHolder: "Choose a snapshot",
            includeLatest: false,
          },
        );
        if (choice.kind === "empty") {
          this.host.showInfo("bak: no snapshots found.");
          return;
        }
        if (choice.kind !== "snapshot") {
          return;
        }
        await this.executeRestore("restore", choice.snapshotId);
      } catch (unknownErr) {
        const err = toBakError(unknownErr);
        this.logError("restore", err);
        this.host.showError(formatCliError(err));
      }
    });
  }

  async runUndoFlow(): Promise<void> {
    await this.withMutationLock("undo", async () => {
      try {
        await this.executeRestore("undo");
      } catch (unknownErr) {
        const err = toBakError(unknownErr);
        this.logError("undo", err);
        this.host.showError(formatCliError(err));
      }
    });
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
    let attemptedWrite = false;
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

      attemptedWrite = true;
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
      if (attemptedWrite) {
        // Reconcile the effective setting (or mark status as error/unknown)
        // because bak may have committed the change before the ack failed.
        await this.refreshStatus(false);
      }
    }
  }

  clearDiff(): void {
    this.host.clearDiffDocument();
  }
}
