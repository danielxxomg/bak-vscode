/**
 * TypeScript definitions and strict runtime validators for the frozen
 * `bak` wire/v1 `--json` contract (`schema_version: 1`).
 */

export const SCHEMA_VERSION = 1 as const;

export const BAK_COMMANDS = [
  "status",
  "snap",
  "list",
  "diff",
  "restore",
  "undo",
  "export",
  "import",
  "doctor",
  "schedule",
  "hook",
  "config",
] as const;

export type BakCommand = (typeof BAK_COMMANDS)[number];

export const BAK_ERROR_CODES = [
  "DRIFT_CONFLICT",
  "TOKEN_EXPIRED",
  "CREDENTIAL_POLICY_BLOCKED",
  "ENCRYPTION_REQUIRED",
  "VALIDATION_ERROR",
  "IO_ERROR",
  "CAS_CORRUPT",
  "LOCK_BUSY",
  "ENV_MISSING",
  "UNSUPPORTED_OPERATION",
  "SCAN_FOUND_SECRETS",
] as const;

export type BakErrorCode = (typeof BAK_ERROR_CODES)[number];

export const SNAPSHOT_REASONS = [
  "manual",
  "scheduled",
  "hook",
  "pre-restore",
  "pre-export",
] as const;

export type SnapshotReason = (typeof SNAPSHOT_REASONS)[number];

export const STATUS_STATES = [
  "clean",
  "drifted",
  "uninitialized",
  "degraded",
] as const;

export type StatusState = (typeof STATUS_STATES)[number];

export const SCHEDULER_BACKENDS = [
  "systemd-user",
  "launchd",
  "task-scheduler",
  "none",
] as const;

export type SchedulerBackend = (typeof SCHEDULER_BACKENDS)[number];

export const DIFF_STATUSES = [
  "added",
  "removed",
  "modified",
  "type_changed",
  "skipped_credential",
  "unchanged",
] as const;

export type DiffStatus = (typeof DIFF_STATUSES)[number];

export const REDACTED_MARKERS = [
  "[REDACTED: credential file]",
  "[REDACTED: credential file excluded from MCP output]",
] as const;

export type RedactedMarker = (typeof REDACTED_MARKERS)[number];

export const RESTORE_PHASES = ["preview", "applied"] as const;
export type RestorePhase = (typeof RESTORE_PHASES)[number];

export const RESTORE_ACTIONS = [
  "restore",
  "delete",
  "create",
  "skip_credential",
  "unchanged",
] as const;

export type RestoreAction = (typeof RESTORE_ACTIONS)[number];

export const DOCTOR_CHECK_STATUSES = ["pass", "warn", "fail", "skip"] as const;
export type DoctorCheckStatus = (typeof DOCTOR_CHECK_STATUSES)[number];

export interface BakError {
  code: BakErrorCode;
  message: string;
  retryable: boolean;
  hint: string | null;
}

export interface BakSuccessEnvelope<C extends BakCommand, T extends object> {
  schema_version: typeof SCHEMA_VERSION;
  ok: true;
  command: C;
  data: T;
  warnings: string[];
  error: null;
}

export interface BakErrorEnvelope {
  schema_version: typeof SCHEMA_VERSION;
  ok: false;
  command: BakCommand;
  data: null;
  warnings: string[];
  error: BakError;
}

export type BakEnvelope<C extends BakCommand, T extends object> =
  | BakSuccessEnvelope<C, T>
  | BakErrorEnvelope;

export interface LastSnapshot {
  id: string;
  created_at: string;
  reason: SnapshotReason;
  file_count: number;
  dedup_bytes: number;
  contains_credentials: boolean;
}

export interface SchedulerStatus {
  installed: boolean;
  backend: SchedulerBackend;
  interval_seconds: number | null;
  last_run_at: string | null;
  stale: boolean;
}

export interface SecurityStatus {
  include_credentials: boolean;
  include_credentials_enabled_at: string | null;
  store_mode: string;
}

export interface StatusData {
  state: StatusState;
  tracked_agents: string[];
  drifted_count: number;
  last_snapshot: LastSnapshot | null;
  scheduler: SchedulerStatus;
  security: SecurityStatus;
}

export interface SnapData {
  created: boolean;
  reason: SnapshotReason;
  snapshot_id: string | null;
  contains_credentials: boolean;
  skipped_count: number;
  dedup_bytes: number;
}

export interface SnapshotSummary {
  id: string;
  created_at: string;
  reason: SnapshotReason;
  label: string | null;
  agents: string[];
  file_count: number;
  dedup_bytes: number;
  contains_credentials: boolean;
  contains_rotating_auth: boolean;
}

export interface ListData {
  limit: number;
  next_cursor: string | null;
  snapshots: SnapshotSummary[];
}

export interface FileDiff {
  path: string;
  agent: string | null;
  status: DiffStatus;
  binary: boolean;
  redacted: boolean;
  size_bytes: number | null;
  sha256_prefix: string | null;
  hunk: string | null;
  lines_added: number;
  lines_removed: number;
}

export interface DiffData {
  from: string | null;
  to: string;
  stat_only: boolean;
  max_lines: number;
  truncated: boolean;
  files: FileDiff[];
}

export interface RestoreFile {
  path: string;
  action: RestoreAction;
  is_credential: boolean;
}

export interface RestoreData {
  phase: RestorePhase;
  target_snapshot_id: string;
  confirm_token: string | null;
  expires_at: string | null;
  safety_snapshot_id: string | null;
  restored_count: number;
  skipped_credential_count: number;
  files: RestoreFile[];
  warnings: string[];
}

export interface DoctorCheck {
  id: string;
  status: DoctorCheckStatus;
  message: string;
  hint: string | null;
}

export interface OmarchyExclusions {
  detected: boolean;
  skipped_symlink_count: number;
  account_store_excluded: boolean;
  rules: string[];
}

export interface BrokenSymlink {
  path: string;
  agent: string | null;
  reason: string;
}

export interface DoctorData {
  healthy: boolean;
  checks: DoctorCheck[];
  v1_detected_read_only: boolean;
  omarchy_exclusions: OmarchyExclusions;
  broken_symlinks: BrokenSymlink[];
  include_credentials: boolean;
  include_credentials_enabled_at: string | null;
}

export type ConfigData = Record<string, unknown>;

export const SNAPSHOT_ID_RE = /^snap_[0-9]{8}T[0-9]{6}Z_[0-9a-f]{8}$/;
export const CONFIRM_TOKEN_RE = /^ctok_[0-9a-f]{16}$/;
export const UTC_TIMESTAMP_RE =
  /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]+)?Z$/;
export const STORE_MODE_RE = /^(0[0-7]{3}|user-sid-dacl|dacl-present-unverified|unknown)$/;
export const SHA256_PREFIX_RE = /^[0-9a-f]{8,64}$/;
export const DOCTOR_CHECK_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
export const SNAPSHOT_REF_RE = /^(live|snap_[0-9]{8}T[0-9]{6}Z_[0-9a-f]{8})$/;

export class SchemaValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SchemaValidationError";
  }
}

export type BakClientErrorCode =
  | BakErrorCode
  | "BINARY_NOT_FOUND"
  | "INVALID_OUTPUT"
  | "EXEC_FAILED"
  | "TIMEOUT"
  | "OUTPUT_TOO_LARGE";

export class BakCliError extends Error {
  readonly code: BakClientErrorCode;
  readonly retryable: boolean;
  readonly hint: string | null;
  readonly exitCode: number | null;

  constructor(options: {
    code: BakClientErrorCode;
    message: string;
    retryable: boolean;
    hint: string | null;
    exitCode: number | null;
  }) {
    super(options.message);
    this.name = "BakCliError";
    this.code = options.code;
    this.retryable = options.retryable;
    this.hint = options.hint;
    this.exitCode = options.exitCode;
  }
}

type JsonRecord = Record<string, unknown>;

function fail(message: string): never {
  throw new SchemaValidationError(`invalid bak wire/v1 payload: ${message}`);
}

function asRecord(value: unknown, label: string): JsonRecord {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    fail(`${label} must be an object`);
  }
  return value as JsonRecord;
}

function assertExactKeys(
  record: JsonRecord,
  expected: readonly string[],
  label: string,
): void {
  const allowed = new Set(expected);
  for (const key of expected) {
    if (!Object.prototype.hasOwnProperty.call(record, key)) {
      fail(`${label}.${key} is required`);
    }
  }
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) {
      fail(`${label}.${key} is not allowed`);
    }
  }
}

function asBoolean(value: unknown, label: string): boolean {
  if (typeof value !== "boolean") {
    fail(`${label} must be a boolean`);
  }
  return value;
}

function asNonEmptyString(value: unknown, label: string): string {
  if (typeof value !== "string" || value.length === 0) {
    fail(`${label} must be a non-empty string`);
  }
  return value;
}

function asNullableNonEmptyString(value: unknown, label: string): string | null {
  if (value === null) {
    return null;
  }
  return asNonEmptyString(value, label);
}

function asStringArray(value: unknown, label: string, unique = false): string[] {
  if (!Array.isArray(value)) {
    fail(`${label} must be an array`);
  }
  const seen = unique ? new Set<string>() : undefined;
  const result: string[] = [];
  for (let i = 0; i < value.length; i += 1) {
    const item = asNonEmptyString(value[i], `${label}[${i}]`);
    if (seen) {
      if (seen.has(item)) {
        fail(`${label} must contain unique items`);
      }
      seen.add(item);
    }
    result.push(item);
  }
  return result;
}

function asNonNegativeInt(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    fail(`${label} must be a non-negative integer`);
  }
  return value;
}

function asBoundedInt(
  value: unknown,
  min: number,
  max: number,
  label: string,
): number {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < min ||
    value > max
  ) {
    fail(`${label} must be an integer between ${min} and ${max}`);
  }
  return value;
}

function asEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  label: string,
): T {
  if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) {
    fail(`${label} must be one of ${allowed.join(", ")}`);
  }
  return value as T;
}

function asPatternString(
  value: unknown,
  pattern: RegExp,
  label: string,
): string {
  const str = asNonEmptyString(value, label);
  if (!pattern.test(str)) {
    fail(`${label} does not match expected format`);
  }
  return str;
}

function asNullablePatternString(
  value: unknown,
  pattern: RegExp,
  label: string,
): string | null {
  if (value === null) {
    return null;
  }
  return asPatternString(value, pattern, label);
}

function parseCredentialEnabledAt(
  includeCredentials: boolean,
  rawTimestamp: unknown,
  label: string,
): string | null {
  const enabledAt = asNullablePatternString(rawTimestamp, UTC_TIMESTAMP_RE, label);
  if (!includeCredentials && enabledAt !== null) {
    fail(`${label} must be null when include_credentials is false`);
  }
  if (includeCredentials && enabledAt === null) {
    fail(`${label} must be a UTC timestamp when include_credentials is true`);
  }
  return enabledAt;
}

/**
 * Validates a standalone `error.schema.json` object.
 */
export function parseBakError(raw: unknown, label = "error"): BakError {
  const record = asRecord(raw, label);
  assertExactKeys(record, ["code", "message", "retryable", "hint"], label);
  return {
    code: asEnum(record["code"], BAK_ERROR_CODES, `${label}.code`),
    message: asNonEmptyString(record["message"], `${label}.message`),
    retryable: asBoolean(record["retryable"], `${label}.retryable`),
    hint: asNullableNonEmptyString(record["hint"], `${label}.hint`),
  };
}

/**
 * Validates the base `envelope.schema.json` wrapper before command-specific parsing.
 */
export function parseEnvelope(
  raw: unknown,
):
  | BakSuccessEnvelope<BakCommand, JsonRecord>
  | BakErrorEnvelope {
  const record = asRecord(raw, "envelope");
  assertExactKeys(
    record,
    ["schema_version", "ok", "command", "data", "warnings", "error"],
    "envelope",
  );
  if (record["schema_version"] !== SCHEMA_VERSION) {
    fail(`unsupported schema_version (expected ${SCHEMA_VERSION})`);
  }
  const ok = asBoolean(record["ok"], "envelope.ok");
  const command = asEnum(record["command"], BAK_COMMANDS, "envelope.command");
  const warnings = asStringArray(record["warnings"], "envelope.warnings");

  if (ok) {
    if (record["error"] !== null) {
      fail("envelope.error must be null when ok is true");
    }
    return {
      schema_version: SCHEMA_VERSION,
      ok: true,
      command,
      data: asRecord(record["data"], "envelope.data"),
      warnings,
      error: null,
    };
  }

  if (record["data"] !== null) {
    fail("envelope.data must be null when ok is false");
  }
  return {
    schema_version: SCHEMA_VERSION,
    ok: false,
    command,
    data: null,
    warnings,
    error: parseBakError(record["error"], "envelope.error"),
  };
}

function parseSuccessFor<C extends BakCommand>(
  raw: unknown,
  expectedCommands: readonly C[],
): BakSuccessEnvelope<C, JsonRecord> {
  const envelope = parseEnvelope(raw);
  if (!envelope.ok) {
    fail(`expected ok=true envelope, received error ${envelope.error.code}`);
  }
  if (!(expectedCommands as readonly string[]).includes(envelope.command)) {
    fail(
      `unexpected command "${envelope.command}" (expected ${expectedCommands.join(" or ")})`,
    );
  }
  return envelope as BakSuccessEnvelope<C, JsonRecord>;
}

/**
 * Parses and validates a `bak status --json` envelope.
 */
export function parseStatusEnvelope(
  raw: unknown,
): BakSuccessEnvelope<"status", StatusData> {
  const env = parseSuccessFor(raw, ["status"]);
  const d = env.data;
  assertExactKeys(
    d,
    [
      "state",
      "tracked_agents",
      "drifted_count",
      "last_snapshot",
      "scheduler",
      "security",
    ],
    "data",
  );

  let lastSnapshot: LastSnapshot | null = null;
  if (d["last_snapshot"] !== null) {
    const ls = asRecord(d["last_snapshot"], "data.last_snapshot");
    assertExactKeys(
      ls,
      [
        "id",
        "created_at",
        "reason",
        "file_count",
        "dedup_bytes",
        "contains_credentials",
      ],
      "data.last_snapshot",
    );
    lastSnapshot = {
      id: asPatternString(ls["id"], SNAPSHOT_ID_RE, "data.last_snapshot.id"),
      created_at: asPatternString(
        ls["created_at"],
        UTC_TIMESTAMP_RE,
        "data.last_snapshot.created_at",
      ),
      reason: asEnum(
        ls["reason"],
        SNAPSHOT_REASONS,
        "data.last_snapshot.reason",
      ),
      file_count: asNonNegativeInt(
        ls["file_count"],
        "data.last_snapshot.file_count",
      ),
      dedup_bytes: asNonNegativeInt(
        ls["dedup_bytes"],
        "data.last_snapshot.dedup_bytes",
      ),
      contains_credentials: asBoolean(
        ls["contains_credentials"],
        "data.last_snapshot.contains_credentials",
      ),
    };
  }

  const sched = asRecord(d["scheduler"], "data.scheduler");
  assertExactKeys(
    sched,
    ["installed", "backend", "interval_seconds", "last_run_at", "stale"],
    "data.scheduler",
  );
  const intervalRaw = sched["interval_seconds"];
  const intervalSeconds =
    intervalRaw === null
      ? null
      : asBoundedInt(
          intervalRaw,
          60,
          Number.MAX_SAFE_INTEGER,
          "data.scheduler.interval_seconds",
        );

  const sec = asRecord(d["security"], "data.security");
  assertExactKeys(
    sec,
    ["include_credentials", "include_credentials_enabled_at", "store_mode"],
    "data.security",
  );
  const includeCredentials = asBoolean(
    sec["include_credentials"],
    "data.security.include_credentials",
  );
  const includeCredentialsEnabledAt = parseCredentialEnabledAt(
    includeCredentials,
    sec["include_credentials_enabled_at"],
    "data.security.include_credentials_enabled_at",
  );

  return {
    ...env,
    data: {
      state: asEnum(d["state"], STATUS_STATES, "data.state"),
      tracked_agents: asStringArray(
        d["tracked_agents"],
        "data.tracked_agents",
        true,
      ),
      drifted_count: asNonNegativeInt(d["drifted_count"], "data.drifted_count"),
      last_snapshot: lastSnapshot,
      scheduler: {
        installed: asBoolean(sched["installed"], "data.scheduler.installed"),
        backend: asEnum(
          sched["backend"],
          SCHEDULER_BACKENDS,
          "data.scheduler.backend",
        ),
        interval_seconds: intervalSeconds,
        last_run_at: asNullablePatternString(
          sched["last_run_at"],
          UTC_TIMESTAMP_RE,
          "data.scheduler.last_run_at",
        ),
        stale: asBoolean(sched["stale"], "data.scheduler.stale"),
      },
      security: {
        include_credentials: includeCredentials,
        include_credentials_enabled_at: includeCredentialsEnabledAt,
        store_mode: asPatternString(
          sec["store_mode"],
          STORE_MODE_RE,
          "data.security.store_mode",
        ),
      },
    },
  };
}

/**
 * Parses and validates a `bak snap --json` envelope.
 */
export function parseSnapEnvelope(
  raw: unknown,
): BakSuccessEnvelope<"snap", SnapData> {
  const env = parseSuccessFor(raw, ["snap"]);
  const d = env.data;
  assertExactKeys(
    d,
    [
      "created",
      "reason",
      "snapshot_id",
      "contains_credentials",
      "skipped_count",
      "dedup_bytes",
    ],
    "data",
  );
  const created = asBoolean(d["created"], "data.created");
  const snapshotId = asNullablePatternString(
    d["snapshot_id"],
    SNAPSHOT_ID_RE,
    "data.snapshot_id",
  );
  if (created && snapshotId === null) {
    fail("data.snapshot_id must be present when created is true");
  }
  return {
    ...env,
    data: {
      created,
      reason: asEnum(d["reason"], SNAPSHOT_REASONS, "data.reason"),
      snapshot_id: snapshotId,
      contains_credentials: asBoolean(
        d["contains_credentials"],
        "data.contains_credentials",
      ),
      skipped_count: asNonNegativeInt(d["skipped_count"], "data.skipped_count"),
      dedup_bytes: asNonNegativeInt(d["dedup_bytes"], "data.dedup_bytes"),
    },
  };
}

/**
 * Parses and validates a `bak list --json` envelope.
 */
export function parseListEnvelope(
  raw: unknown,
): BakSuccessEnvelope<"list", ListData> {
  const env = parseSuccessFor(raw, ["list"]);
  const d = env.data;
  assertExactKeys(d, ["limit", "next_cursor", "snapshots"], "data");
  if (!Array.isArray(d["snapshots"])) {
    fail("data.snapshots must be an array");
  }
  if (d["snapshots"].length > 200) {
    fail("data.snapshots exceeds maximum bound of 200");
  }
  const snapshots: SnapshotSummary[] = d["snapshots"].map((item, idx) => {
    const s = asRecord(item, `data.snapshots[${idx}]`);
    assertExactKeys(
      s,
      [
        "id",
        "created_at",
        "reason",
        "label",
        "agents",
        "file_count",
        "dedup_bytes",
        "contains_credentials",
        "contains_rotating_auth",
      ],
      `data.snapshots[${idx}]`,
    );
    const labelRaw = s["label"];
    let label: string | null = null;
    if (labelRaw !== null) {
      label = asNonEmptyString(labelRaw, `data.snapshots[${idx}].label`);
      if (label.length > 128) {
        fail(`data.snapshots[${idx}].label exceeds 128 characters`);
      }
    }
    return {
      id: asPatternString(
        s["id"],
        SNAPSHOT_ID_RE,
        `data.snapshots[${idx}].id`,
      ),
      created_at: asPatternString(
        s["created_at"],
        UTC_TIMESTAMP_RE,
        `data.snapshots[${idx}].created_at`,
      ),
      reason: asEnum(
        s["reason"],
        SNAPSHOT_REASONS,
        `data.snapshots[${idx}].reason`,
      ),
      label,
      agents: asStringArray(
        s["agents"],
        `data.snapshots[${idx}].agents`,
        true,
      ),
      file_count: asNonNegativeInt(
        s["file_count"],
        `data.snapshots[${idx}].file_count`,
      ),
      dedup_bytes: asNonNegativeInt(
        s["dedup_bytes"],
        `data.snapshots[${idx}].dedup_bytes`,
      ),
      contains_credentials: asBoolean(
        s["contains_credentials"],
        `data.snapshots[${idx}].contains_credentials`,
      ),
      contains_rotating_auth: asBoolean(
        s["contains_rotating_auth"],
        `data.snapshots[${idx}].contains_rotating_auth`,
      ),
    };
  });

  return {
    ...env,
    data: {
      limit: asBoundedInt(d["limit"], 1, 200, "data.limit"),
      next_cursor: asNullableNonEmptyString(
        d["next_cursor"],
        "data.next_cursor",
      ),
      snapshots,
    },
  };
}

/**
 * Parses and validates a `bak diff --json` envelope, enforcing redaction invariants.
 */
export function parseDiffEnvelope(
  raw: unknown,
): BakSuccessEnvelope<"diff", DiffData> {
  const env = parseSuccessFor(raw, ["diff"]);
  const d = env.data;
  assertExactKeys(
    d,
    ["from", "to", "stat_only", "max_lines", "truncated", "files"],
    "data",
  );
  if (!Array.isArray(d["files"])) {
    fail("data.files must be an array");
  }
  const files: FileDiff[] = d["files"].map((item, idx) => {
    const f = asRecord(item, `data.files[${idx}]`);
    assertExactKeys(
      f,
      [
        "path",
        "agent",
        "status",
        "binary",
        "redacted",
        "size_bytes",
        "sha256_prefix",
        "hunk",
        "lines_added",
        "lines_removed",
      ],
      `data.files[${idx}]`,
    );
    const status = asEnum(
      f["status"],
      DIFF_STATUSES,
      `data.files[${idx}].status`,
    );
    const redacted = asBoolean(f["redacted"], `data.files[${idx}].redacted`);
    const hunkRaw = f["hunk"];
    if (hunkRaw !== null && typeof hunkRaw !== "string") {
      fail(`data.files[${idx}].hunk must be a string or null`);
    }
    const hunk = hunkRaw;

    if (status === "skipped_credential" || redacted) {
      if (!redacted) {
        fail(
          `data.files[${idx}].redacted must be true when status is skipped_credential`,
        );
      }
      if (
        hunk !== null &&
        !(REDACTED_MARKERS as readonly string[]).includes(hunk)
      ) {
        fail(`data.files[${idx}].hunk leaked unredacted credential content`);
      }
    }

    const sizeRaw = f["size_bytes"];
    const sizeBytes =
      sizeRaw === null
        ? null
        : asNonNegativeInt(sizeRaw, `data.files[${idx}].size_bytes`);

    return {
      path: asNonEmptyString(f["path"], `data.files[${idx}].path`),
      agent: asNullableNonEmptyString(f["agent"], `data.files[${idx}].agent`),
      status,
      binary: asBoolean(f["binary"], `data.files[${idx}].binary`),
      redacted,
      size_bytes: sizeBytes,
      sha256_prefix: asNullablePatternString(
        f["sha256_prefix"],
        SHA256_PREFIX_RE,
        `data.files[${idx}].sha256_prefix`,
      ),
      hunk,
      lines_added: asNonNegativeInt(
        f["lines_added"],
        `data.files[${idx}].lines_added`,
      ),
      lines_removed: asNonNegativeInt(
        f["lines_removed"],
        `data.files[${idx}].lines_removed`,
      ),
    };
  });

  return {
    ...env,
    data: {
      from: asNullablePatternString(d["from"], SNAPSHOT_REF_RE, "data.from"),
      to: asPatternString(d["to"], SNAPSHOT_REF_RE, "data.to"),
      stat_only: asBoolean(d["stat_only"], "data.stat_only"),
      max_lines: asBoundedInt(d["max_lines"], 1, 200, "data.max_lines"),
      truncated: asBoolean(d["truncated"], "data.truncated"),
      files,
    },
  };
}

/**
 * Parses and validates a `bak restore --json` or `bak undo --json` envelope.
 */
export function parseRestoreEnvelope(
  raw: unknown,
  expectedCommand: "restore" | "undo" = "restore",
): BakSuccessEnvelope<"restore" | "undo", RestoreData> {
  const env = parseSuccessFor(raw, [expectedCommand]);
  const d = env.data;
  assertExactKeys(
    d,
    [
      "phase",
      "target_snapshot_id",
      "confirm_token",
      "expires_at",
      "safety_snapshot_id",
      "restored_count",
      "skipped_credential_count",
      "files",
      "warnings",
    ],
    "data",
  );
  const phase = asEnum(d["phase"], RESTORE_PHASES, "data.phase");
  const confirmToken = asNullablePatternString(
    d["confirm_token"],
    CONFIRM_TOKEN_RE,
    "data.confirm_token",
  );
  const expiresAt = asNullablePatternString(
    d["expires_at"],
    UTC_TIMESTAMP_RE,
    "data.expires_at",
  );
  const safetySnapshotId = asNullablePatternString(
    d["safety_snapshot_id"],
    SNAPSHOT_ID_RE,
    "data.safety_snapshot_id",
  );
  const restoredCount = asNonNegativeInt(
    d["restored_count"],
    "data.restored_count",
  );

  if (phase === "preview") {
    if (confirmToken === null) {
      fail("data.confirm_token is required in preview phase");
    }
    if (expiresAt === null) {
      fail("data.expires_at is required in preview phase");
    }
    if (safetySnapshotId !== null) {
      fail("data.safety_snapshot_id must be null in preview phase");
    }
    if (restoredCount !== 0) {
      fail("data.restored_count must be 0 in preview phase");
    }
  } else {
    if (confirmToken !== null) {
      fail("data.confirm_token must be null in applied phase");
    }
    if (expiresAt !== null) {
      fail("data.expires_at must be null in applied phase");
    }
    if (safetySnapshotId === null) {
      fail("data.safety_snapshot_id is required in applied phase");
    }
  }

  if (!Array.isArray(d["files"])) {
    fail("data.files must be an array");
  }
  const files: RestoreFile[] = d["files"].map((item, idx) => {
    const f = asRecord(item, `data.files[${idx}]`);
    assertExactKeys(f, ["path", "action", "is_credential"], `data.files[${idx}]`);
    return {
      path: asNonEmptyString(f["path"], `data.files[${idx}].path`),
      action: asEnum(f["action"], RESTORE_ACTIONS, `data.files[${idx}].action`),
      is_credential: asBoolean(
        f["is_credential"],
        `data.files[${idx}].is_credential`,
      ),
    };
  });

  return {
    ...env,
    data: {
      phase,
      target_snapshot_id: asPatternString(
        d["target_snapshot_id"],
        SNAPSHOT_ID_RE,
        "data.target_snapshot_id",
      ),
      confirm_token: confirmToken,
      expires_at: expiresAt,
      safety_snapshot_id: safetySnapshotId,
      restored_count: restoredCount,
      skipped_credential_count: asNonNegativeInt(
        d["skipped_credential_count"],
        "data.skipped_credential_count",
      ),
      files,
      warnings: asStringArray(d["warnings"], "data.warnings"),
    },
  };
}

/**
 * Parses and validates a `bak doctor --json` envelope.
 */
export function parseDoctorEnvelope(
  raw: unknown,
): BakSuccessEnvelope<"doctor", DoctorData> {
  const env = parseSuccessFor(raw, ["doctor"]);
  const d = env.data;
  assertExactKeys(
    d,
    [
      "healthy",
      "checks",
      "v1_detected_read_only",
      "omarchy_exclusions",
      "broken_symlinks",
      "include_credentials",
      "include_credentials_enabled_at",
    ],
    "data",
  );
  if (!Array.isArray(d["checks"]) || d["checks"].length === 0) {
    fail("data.checks must be a non-empty array");
  }
  const checks: DoctorCheck[] = d["checks"].map((item, idx) => {
    const c = asRecord(item, `data.checks[${idx}]`);
    assertExactKeys(c, ["id", "status", "message", "hint"], `data.checks[${idx}]`);
    return {
      id: asPatternString(
        c["id"],
        DOCTOR_CHECK_ID_RE,
        `data.checks[${idx}].id`,
      ),
      status: asEnum(
        c["status"],
        DOCTOR_CHECK_STATUSES,
        `data.checks[${idx}].status`,
      ),
      message: asNonEmptyString(c["message"], `data.checks[${idx}].message`),
      hint: asNullableNonEmptyString(c["hint"], `data.checks[${idx}].hint`),
    };
  });

  const om = asRecord(d["omarchy_exclusions"], "data.omarchy_exclusions");
  assertExactKeys(
    om,
    ["detected", "skipped_symlink_count", "account_store_excluded", "rules"],
    "data.omarchy_exclusions",
  );

  if (!Array.isArray(d["broken_symlinks"])) {
    fail("data.broken_symlinks must be an array");
  }
  const brokenSymlinks: BrokenSymlink[] = d["broken_symlinks"].map((item, idx) => {
    const b = asRecord(item, `data.broken_symlinks[${idx}]`);
    assertExactKeys(
      b,
      ["path", "agent", "reason"],
      `data.broken_symlinks[${idx}]`,
    );
    return {
      path: asNonEmptyString(b["path"], `data.broken_symlinks[${idx}].path`),
      agent: asNullableNonEmptyString(
        b["agent"],
        `data.broken_symlinks[${idx}].agent`,
      ),
      reason: asNonEmptyString(
        b["reason"],
        `data.broken_symlinks[${idx}].reason`,
      ),
    };
  });

  const includeCredentials = asBoolean(
    d["include_credentials"],
    "data.include_credentials",
  );
  const includeCredentialsEnabledAt = parseCredentialEnabledAt(
    includeCredentials,
    d["include_credentials_enabled_at"],
    "data.include_credentials_enabled_at",
  );

  return {
    ...env,
    data: {
      healthy: asBoolean(d["healthy"], "data.healthy"),
      checks,
      v1_detected_read_only: asBoolean(
        d["v1_detected_read_only"],
        "data.v1_detected_read_only",
      ),
      omarchy_exclusions: {
        detected: asBoolean(om["detected"], "data.omarchy_exclusions.detected"),
        skipped_symlink_count: asNonNegativeInt(
          om["skipped_symlink_count"],
          "data.omarchy_exclusions.skipped_symlink_count",
        ),
        account_store_excluded: asBoolean(
          om["account_store_excluded"],
          "data.omarchy_exclusions.account_store_excluded",
        ),
        rules: asStringArray(
          om["rules"],
          "data.omarchy_exclusions.rules",
          true,
        ),
      },
      broken_symlinks: brokenSymlinks,
      include_credentials: includeCredentials,
      include_credentials_enabled_at: includeCredentialsEnabledAt,
    },
  };
}

/**
 * Parses a `bak config --json` envelope. Its `data` payload schema is deferred
 * in wire/v1, so only the base envelope invariant is enforced here.
 */
export function parseConfigEnvelope(
  raw: unknown,
): BakSuccessEnvelope<"config", ConfigData> {
  return parseSuccessFor(raw, ["config"]);
}
