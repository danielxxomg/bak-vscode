/**
 * Pure presentation and formatting helpers for `bak-vscode`.
 * Zero VS Code API imports or codicon markup so every formatter is unit-tested
 * directly under Node and rendered safely by the extension adapter.
 */

import {
  REDACTED_MARKERS,
  type BakCliError,
  type DiffData,
  type DoctorData,
  type RestoreData,
  type SnapData,
  type SnapshotSummary,
  type StatusData,
} from "./types";

export type SemanticIcon =
  | "shield"
  | "warning"
  | "error"
  | "history"
  | "check"
  | "skip";

export interface StatusBarPresentation {
  icon: SemanticIcon;
  text: string;
  tooltip: string;
  tone: "default" | "warning" | "error";
}

export interface ModalSpec {
  message: string;
  detail: string;
  confirmLabel: string;
}

export interface SnapshotPickView {
  label: string;
  description: string;
  detail: string;
  snapshotId: string;
}

export interface DoctorPickView {
  icon: SemanticIcon;
  label: string;
  description: string;
  detail: string;
}

const CONTROL_CHARS_SINGLE_LINE_RE = /[\r\n\t\u0000-\u001f\u007f-\u009f]+/g;
const CONTROL_CHARS_MULTI_LINE_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g;
const CODICON_OPEN_RE = /\$\(/g;

/**
 * Collapses newlines/control characters and neutralizes VS Code `$(codicon)`
 * sequences in single-line UI surfaces (status bar, QuickPick labels, notifications).
 */
export function sanitizeSingleLine(value: string): string {
  return value
    .replace(CONTROL_CHARS_SINGLE_LINE_RE, " ")
    .replace(CODICON_OPEN_RE, "$ (")
    .trim();
}

/**
 * Strips non-printable control characters (keeping `\n` and `\t`) and neutralizes
 * VS Code `$(codicon)` sequences in multi-line tooltips and modals.
 */
export function sanitizeMultiLine(value: string): string {
  return value
    .replace(/\r\n?/g, "\n")
    .replace(CONTROL_CHARS_MULTI_LINE_RE, "")
    .replace(CODICON_OPEN_RE, "$ (");
}

function sanitizeDiffText(value: string): string {
  return value.replace(/\r\n?/g, "\n").replace(CONTROL_CHARS_MULTI_LINE_RE, "");
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KiB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

function shortSnapshotId(id: string): string {
  return id.length > 22 ? id.slice(-8) : id;
}

export function formatStatusBar(
  status: StatusData | null,
  error?: BakCliError | undefined,
): StatusBarPresentation {
  if (!status) {
    if (error?.code === "BINARY_NOT_FOUND") {
      return {
        icon: "warning",
        text: "bak missing",
        tooltip: [
          "bak CLI was not found.",
          "Install bak or set user-level bak.binaryPath.",
          "Click to retry status check.",
        ].join("\n"),
        tone: "warning",
      };
    }
    return {
      icon: "error",
      text: "bak error",
      tooltip: error
        ? `bak status failed: ${sanitizeSingleLine(error.code)} — ${sanitizeSingleLine(error.message)}`
        : "bak status unavailable. Click to retry.",
      tone: "error",
    };
  }

  const credsOn = status.security.include_credentials;
  const stale = status.scheduler.stale;
  const degraded = status.state === "degraded";
  const drift = status.drifted_count;
  const agents = status.tracked_agents.map(sanitizeSingleLine);

  const lines: string[] = [
    `bak state: ${status.state}`,
    `Tracked agents: ${agents.length > 0 ? agents.join(", ") : "none"}`,
    `Drifted files: ${drift}`,
    status.last_snapshot
      ? `Last snapshot: ${sanitizeSingleLine(status.last_snapshot.id)} (${status.last_snapshot.reason}, ${sanitizeSingleLine(status.last_snapshot.created_at)})`
      : "Last snapshot: none",
    `Scheduler: ${status.scheduler.installed ? status.scheduler.backend : "not installed"}${stale ? " (STALE)" : ""}`,
    `Store mode: ${sanitizeSingleLine(status.security.store_mode)}`,
  ];

  if (credsOn) {
    const enabledAt = sanitizeSingleLine(
      status.security.include_credentials_enabled_at ?? "unknown",
    );
    lines.push(`WARNING: Credentials INCLUDED since ${enabledAt}`);
    const labels: string[] = [];
    if (degraded) {
      labels.push("DEGRADED");
    }
    labels.push("CREDS ON");
    const extras: string[] = [];
    if (drift > 0) {
      extras.push(`${drift} drifted`);
    }
    if (stale) {
      extras.push("stale");
    }
    const suffix = extras.length > 0 ? ` (${extras.join(", ")})` : "";
    return {
      icon: "warning",
      text: `bak ${labels.join(" · ")}${suffix}`,
      tooltip: lines.join("\n"),
      tone: "warning",
    };
  }

  lines.push("Credentials: excluded (default)");

  if (degraded || stale) {
    const label =
      degraded && stale ? "degraded (stale)" : stale ? "stale" : "degraded";
    return {
      icon: "warning",
      text: `bak ${label}`,
      tooltip: lines.join("\n"),
      tone: "warning",
    };
  }

  if (status.state === "uninitialized") {
    return {
      icon: "shield",
      text: "bak init",
      tooltip: lines.join("\n"),
      tone: "default",
    };
  }

  if (drift > 0) {
    return {
      icon: "history",
      text: `bak ${drift} drifted`,
      tooltip: lines.join("\n"),
      tone: "default",
    };
  }

  return {
    icon: "shield",
    text: "bak clean",
    tooltip: lines.join("\n"),
    tone: "default",
  };
}

export function formatStatusSummary(status: StatusData): {
  notification: string;
  report: string;
} {
  const enabledAt = sanitizeSingleLine(
    status.security.include_credentials_enabled_at ?? "unknown",
  );
  const credsText = status.security.include_credentials
    ? `INCLUDED (since ${enabledAt})`
    : "excluded (default)";

  const notification = status.security.include_credentials
    ? `bak: ${status.state} (${status.drifted_count} drifted) — WARNING: credentials INCLUDED`
    : `bak: ${status.state} (${status.drifted_count} drifted, scheduler ${status.scheduler.stale ? "stale" : status.scheduler.installed ? "ok" : "off"})`;

  const agents = status.tracked_agents.map(sanitizeSingleLine);
  const reportLines = [
    `State: ${status.state}`,
    `Tracked agents: ${agents.length > 0 ? agents.join(", ") : "none"}`,
    `Drifted count: ${status.drifted_count}`,
    status.last_snapshot
      ? `Last snapshot: ${sanitizeSingleLine(status.last_snapshot.id)} | ${sanitizeSingleLine(status.last_snapshot.created_at)} | ${status.last_snapshot.reason} | ${status.last_snapshot.file_count} files | ${formatBytes(status.last_snapshot.dedup_bytes)} | contains_credentials=${status.last_snapshot.contains_credentials}`
      : "Last snapshot: none",
    `Scheduler: installed=${status.scheduler.installed} backend=${status.scheduler.backend} interval=${status.scheduler.interval_seconds ?? "n/a"}s last_run=${sanitizeSingleLine(status.scheduler.last_run_at ?? "never")} stale=${status.scheduler.stale}`,
    `Security: include_credentials=${credsText} store_mode=${sanitizeSingleLine(status.security.store_mode)}`,
  ];

  return { notification, report: reportLines.join("\n") };
}

export function formatSnapSummary(snap: SnapData): string {
  if (!snap.created) {
    return `bak: no changes detected (${snap.skipped_count} skipped)`;
  }
  return `bak: created snapshot ${sanitizeSingleLine(snap.snapshot_id ?? "unknown")} (${formatBytes(snap.dedup_bytes)}, ${snap.skipped_count} skipped)`;
}

export function formatDiffDocument(
  diff: DiffData,
  warnings: readonly string[],
): string {
  const lines: string[] = [
    `# bak masked diff (${sanitizeSingleLine(diff.from ?? "empty")} -> ${sanitizeSingleLine(diff.to)})`,
    `# stat_only=${diff.stat_only} max_lines=${diff.max_lines} truncated=${diff.truncated}`,
    "# Credential-flagged files are always masked as [REDACTED].",
  ];

  for (const warning of warnings) {
    lines.push(`# WARNING: ${sanitizeSingleLine(warning)}`);
  }
  lines.push("");

  if (diff.files.length === 0) {
    lines.push("No changes.");
    return `${lines.join("\n")}\n`;
  }

  for (const file of diff.files) {
    const safePath = sanitizeSingleLine(file.path);
    const agent = file.agent ? ` [${sanitizeSingleLine(file.agent)}]` : "";
    const meta = `+${file.lines_added} -${file.lines_removed}`;
    const size = file.size_bytes !== null ? `, ${formatBytes(file.size_bytes)}` : "";
    lines.push(`=== ${file.status.toUpperCase()}: ${safePath}${agent} (${meta}${size}) ===`);

    if (file.status === "skipped_credential" || file.redacted) {
      const marker =
        file.hunk !== null &&
        (REDACTED_MARKERS as readonly string[]).includes(file.hunk)
          ? file.hunk
          : "[REDACTED: credential file]";
      lines.push(marker);
    } else if (file.binary) {
      lines.push(
        `[binary file: ${file.size_bytes ?? "unknown"} bytes, sha256:${sanitizeSingleLine(file.sha256_prefix ?? "unknown")}]`,
      );
    } else if (file.hunk !== null) {
      lines.push(sanitizeDiffText(file.hunk));
    } else if (file.status === "unchanged") {
      lines.push("(unchanged)");
    } else {
      lines.push("(no hunk available)");
    }
    lines.push("");
  }

  return `${lines.join("\n")}\n`;
}

export function formatSnapshotPickItem(snap: SnapshotSummary): SnapshotPickView {
  const safeId = sanitizeSingleLine(snap.id);
  const label = snap.label
    ? `${sanitizeSingleLine(snap.label)} (${shortSnapshotId(safeId)})`
    : safeId;
  const flags: string[] = [];
  if (snap.contains_credentials) {
    flags.push("CREDS");
  }
  if (snap.contains_rotating_auth) {
    flags.push("ROTATING AUTH");
  }
  const description = [
    snap.reason,
    sanitizeSingleLine(snap.created_at),
    ...flags,
  ].join(" · ");
  const agents = snap.agents.map(sanitizeSingleLine);
  const detail = `${snap.file_count} files · ${formatBytes(snap.dedup_bytes)} · agents: ${agents.join(", ") || "none"}`;
  return {
    label,
    description,
    detail,
    snapshotId: snap.id,
  };
}

const MAX_MODAL_FILES = 10;

export function formatRestoreConfirmModal(
  data: RestoreData,
  kind: "restore" | "undo",
): ModalSpec {
  const changingFiles = data.files.filter(
    (f) => f.action === "restore" || f.action === "create" || f.action === "delete",
  );
  const credentialOverwrites = changingFiles.filter((f) => f.is_credential);
  const actionVerb = kind === "undo" ? "Undo" : "Restore";
  const targetId = sanitizeSingleLine(data.target_snapshot_id);
  const message = `${actionVerb} ${changingFiles.length} file(s) from ${targetId}? (${data.skipped_credential_count} credential file(s) skipped)`;

  const detailLines: string[] = [
    `Files affected: ${changingFiles.length} (restore/create/delete)`,
  ];
  for (const file of changingFiles.slice(0, MAX_MODAL_FILES)) {
    const credTag = file.is_credential ? " [CREDENTIAL]" : "";
    detailLines.push(`  - ${file.action}: ${sanitizeSingleLine(file.path)}${credTag}`);
  }
  const remaining = changingFiles.length - MAX_MODAL_FILES;
  if (remaining > 0) {
    detailLines.push(`  - +${remaining} more`);
  }
  detailLines.push(
    `Credential files skipped: ${data.skipped_credential_count}`,
    `Token expires at: ${sanitizeSingleLine(data.expires_at ?? "unknown")}`,
    "A mandatory pre-restore safety snapshot will be created before applying changes.",
  );
  if (credentialOverwrites.length > 0) {
    detailLines.push(
      `WARNING: ${credentialOverwrites.length} credential-flagged file(s) will be overwritten or removed. Rotating OAuth/auth credentials may sign you out or break active sessions.`,
    );
  }
  for (const warning of data.warnings) {
    detailLines.push(`Warning: ${sanitizeMultiLine(warning)}`);
  }

  return {
    message,
    detail: detailLines.join("\n"),
    confirmLabel: `${actionVerb} Now`,
  };
}

export function formatRestoreAppliedMessage(
  data: RestoreData,
  kind: "restore" | "undo",
): string {
  const noun = kind === "undo" ? "undo" : "restore";
  return `bak: ${noun} applied (${data.restored_count} restored, ${data.skipped_credential_count} credential file(s) skipped). Safety snapshot: ${sanitizeSingleLine(data.safety_snapshot_id ?? "unknown")}`;
}

export function formatDoctorReport(
  doctor: DoctorData,
  warnings: readonly string[],
): string {
  const enabledAt = sanitizeSingleLine(
    doctor.include_credentials_enabled_at ?? "unknown",
  );
  const lines: string[] = [
    `Doctor healthy: ${doctor.healthy}`,
    `Legacy v1 config detected (read-only, untouched): ${doctor.v1_detected_read_only}`,
    `Credentials: ${doctor.include_credentials ? `INCLUDED (since ${enabledAt})` : "excluded (default)"}`,
    `Omarchy exclusions: detected=${doctor.omarchy_exclusions.detected} skipped_symlinks=${doctor.omarchy_exclusions.skipped_symlink_count} account_store_excluded=${doctor.omarchy_exclusions.account_store_excluded}`,
    `Broken symlinks: ${doctor.broken_symlinks.length}`,
    "",
    "Checks:",
  ];

  for (const check of doctor.checks) {
    const hint = check.hint ? ` (hint: ${sanitizeSingleLine(check.hint)})` : "";
    lines.push(
      `  [${check.status.toUpperCase()}] ${sanitizeSingleLine(check.id)}: ${sanitizeSingleLine(check.message)}${hint}`,
    );
  }

  if (doctor.broken_symlinks.length > 0) {
    lines.push("", "Broken symlinks:");
    for (const link of doctor.broken_symlinks) {
      const agent = sanitizeSingleLine(link.agent ?? "unknown");
      lines.push(
        `  - ${sanitizeSingleLine(link.path)} [${agent}]: ${sanitizeSingleLine(link.reason)}`,
      );
    }
  }

  if (warnings.length > 0) {
    lines.push("", "Warnings:");
    for (const warning of warnings) {
      lines.push(`  - ${sanitizeSingleLine(warning)}`);
    }
  }

  return `${lines.join("\n")}\n`;
}

export function formatDoctorQuickPickItems(
  doctor: DoctorData,
): DoctorPickView[] {
  const items: DoctorPickView[] = doctor.checks.map((check) => ({
    icon:
      check.status === "pass"
        ? "check"
        : check.status === "warn"
          ? "warning"
          : check.status === "fail"
            ? "error"
            : "skip",
    label: sanitizeSingleLine(check.id),
    description: check.status.toUpperCase(),
    detail: sanitizeSingleLine(
      check.hint ? `${check.message} — ${check.hint}` : check.message,
    ),
  }));

  if (doctor.include_credentials) {
    const enabledAt = sanitizeSingleLine(
      doctor.include_credentials_enabled_at ?? "unknown",
    );
    items.unshift({
      icon: "warning",
      label: "include_credentials",
      description: "ENABLED",
      detail: `Credential capture enabled since ${enabledAt}.`,
    });
  }

  return items;
}

export function formatToggleCredentialsModal(
  currentlyEnabled: boolean,
): ModalSpec {
  if (!currentlyEnabled) {
    return {
      message: "Enable credential capture (include_credentials = true)?",
      detail: [
        "Local scope: Credential-flagged files (such as .credentials.json and auth.json) will be stored exact byte-for-byte in your restricted local CAS store.",
        "Rolling back rotated OAuth/refresh tokens can sign you out or break active sessions.",
        "Export scope: Enabling this switch alone NEVER exports secrets. Exports still require --include-credentials, --confirm-credentials, and mandatory age encryption (--plain-dir is blocked).",
        "bak MCP and bak-vscode masked diffs always redact credential files.",
        "This change is saved directly in bak/v2/config.toml, never in VS Code settings.",
      ].join("\n\n"),
      confirmLabel: "Enable Credential Capture",
    };
  }

  return {
    message: "Disable credential capture (include_credentials = false)?",
    detail: [
      "Future automatic and manual snapshots will exclude credential-flagged files again (default safe mode).",
      "Existing snapshots that already contain credentials remain in your local CAS store until pruned.",
      "This change is saved directly in bak/v2/config.toml, never in VS Code settings.",
    ].join("\n\n"),
    confirmLabel: "Disable Credential Capture",
  };
}

export function formatCliError(error: BakCliError): string {
  const hint = error.hint ? ` Hint: ${sanitizeSingleLine(error.hint)}` : "";
  return `bak [${sanitizeSingleLine(error.code)}]: ${sanitizeSingleLine(error.message)}.${hint}`;
}
