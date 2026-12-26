/**
 * Thin, shell-free `execFile` wrapper around the `bak --json` CLI.
 * Zero business logic, zero string concatenation into shells, zero workspace
 * setting overrides for either `binaryPath` or `include_credentials`.
 */

import { execFile as nodeExecFile } from "node:child_process";
import path from "node:path";
import {
  BakCliError,
  CONFIRM_TOKEN_RE,
  CURSOR_RE,
  SNAPSHOT_ID_RE,
  SNAPSHOT_REF_RE,
  SchemaValidationError,
  parseConfigEnvelope,
  parseDiffEnvelope,
  parseDoctorEnvelope,
  parseEnvelope,
  parseListEnvelope,
  parseRestoreEnvelope,
  parseSnapEnvelope,
  parseStatusEnvelope,
  type BakSuccessEnvelope,
  type ConfigData,
  type DiffData,
  type DoctorData,
  type ListData,
  type RestoreData,
  type SnapData,
  type StatusData,
} from "./types";

export const DEFAULT_BINARY_PATH = "bak";
export const DEFAULT_TIMEOUT_MS = 30_000;
export const DEFAULT_MAX_BUFFER_BYTES = 1024 * 1024;

export interface ExecFileOptions {
  shell: false;
  timeout: number;
  maxBuffer: number;
  windowsHide: true;
  encoding: "utf8";
}

export interface ExecFileError extends Error {
  code?: string | number | null | undefined;
  killed?: boolean | undefined;
  signal?: NodeJS.Signals | string | null | undefined;
}

export type ExecFileCallback = (
  error: ExecFileError | null,
  stdout: string,
  stderr: string,
) => void;

export type ExecFileFn = (
  file: string,
  args: readonly string[],
  options: ExecFileOptions,
  callback: ExecFileCallback,
) => void;

export interface ConfigurationInspectLike {
  inspect<T>(section: string):
    | {
        defaultValue?: T | undefined;
        globalValue?: T | undefined;
        workspaceValue?: T | undefined;
        workspaceFolderValue?: T | undefined;
      }
    | undefined;
}

export interface ResolveBinaryPathOptions {
  onRejected?: ((reason: string) => void) | undefined;
}

/**
 * Resolves `bak.binaryPath` strictly from user-level (`globalValue`) settings.
 * Workspace and workspace-folder overrides (`.vscode/settings.json`) are always
 * ignored so untrusted repositories cannot redirect execution.
 */
export function resolveBinaryPath(
  config: ConfigurationInspectLike | undefined,
  options?: ResolveBinaryPathOptions,
): string {
  const inspected = config?.inspect<unknown>("binaryPath");
  const candidate = inspected?.globalValue;
  if (candidate === undefined) {
    return DEFAULT_BINARY_PATH;
  }
  if (typeof candidate !== "string") {
    options?.onRejected?.("must be a string");
    return DEFAULT_BINARY_PATH;
  }
  const trimmed = candidate.trim();
  if (trimmed.length === 0) {
    options?.onRejected?.("empty value");
    return DEFAULT_BINARY_PATH;
  }
  if (trimmed.includes("\0")) {
    options?.onRejected?.("contains NUL byte");
    return DEFAULT_BINARY_PATH;
  }
  const hasPathSeparator = trimmed.includes("/") || trimmed.includes("\\");
  if (hasPathSeparator && !path.isAbsolute(trimmed)) {
    options?.onRejected?.("relative path with separator");
    return DEFAULT_BINARY_PATH;
  }
  return trimmed;
}

function assertValidCursor(cursor: string): string {
  if (!CURSOR_RE.test(cursor)) {
    throw new BakCliError({
      code: "VALIDATION_ERROR",
      message: "invalid pagination cursor format",
      retryable: false,
      hint: "use the next_cursor returned by bak list --json",
      exitCode: 2,
    });
  }
  return cursor;
}

function assertValidSnapshotId(snapshotId: string): string {
  if (!SNAPSHOT_ID_RE.test(snapshotId)) {
    throw new BakCliError({
      code: "VALIDATION_ERROR",
      message: "invalid snapshot identifier format",
      retryable: false,
      hint: "pick a snapshot returned by bak list --json",
      exitCode: 2,
    });
  }
  return snapshotId;
}

function assertValidSnapshotRef(ref: string): string {
  if (!SNAPSHOT_REF_RE.test(ref)) {
    throw new BakCliError({
      code: "VALIDATION_ERROR",
      message: "invalid snapshot reference format",
      retryable: false,
      hint: "expected 'live' or a valid snapshot id",
      exitCode: 2,
    });
  }
  return ref;
}

function assertValidConfirmToken(token: string): string {
  if (!CONFIRM_TOKEN_RE.test(token)) {
    throw new BakCliError({
      code: "VALIDATION_ERROR",
      message: "invalid confirm token format",
      retryable: false,
      hint: "re-run dry-run preview to obtain a fresh confirm_token",
      exitCode: 2,
    });
  }
  return token;
}

function defaultExecFile(
  file: string,
  args: readonly string[],
  options: ExecFileOptions,
  callback: ExecFileCallback,
): void {
  nodeExecFile(file, [...args], options, (error, stdout, stderr) => {
    callback(
      error as ExecFileError | null,
      typeof stdout === "string" ? stdout : String(stdout),
      typeof stderr === "string" ? stderr : String(stderr),
    );
  });
}

function numericExitCode(error: ExecFileError | null): number | null {
  if (!error) {
    return 0;
  }
  return typeof error.code === "number" ? error.code : null;
}

function parseJsonStdout(stdout: string, exitCode: number | null): unknown {
  const trimmed = stdout.trim();
  if (trimmed.length === 0) {
    throw new BakCliError({
      code: "INVALID_OUTPUT",
      message: "bak returned empty output instead of a wire/v1 JSON envelope",
      retryable: false,
      hint: "verify the configured bak binary supports --json schema_version 1",
      exitCode,
    });
  }
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    throw new BakCliError({
      code: "INVALID_OUTPUT",
      message: "bak returned malformed JSON output",
      retryable: false,
      hint: "verify the configured bak binary supports --json schema_version 1",
      exitCode,
    });
  }
}

export interface BakClientOptions {
  binaryPath: string;
  execFileFn?: ExecFileFn | undefined;
  timeoutMs?: number | undefined;
  maxBufferBytes?: number | undefined;
}

export class BakClient {
  private readonly binaryPath: string;
  private readonly execFileFn: ExecFileFn;
  private readonly timeoutMs: number;
  private readonly maxBufferBytes: number;

  constructor(options: BakClientOptions) {
    this.binaryPath = options.binaryPath;
    this.execFileFn = options.execFileFn ?? defaultExecFile;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.maxBufferBytes = options.maxBufferBytes ?? DEFAULT_MAX_BUFFER_BYTES;
  }

  private async runRaw(args: readonly string[]): Promise<unknown> {
    const execOptions: ExecFileOptions = {
      shell: false,
      timeout: this.timeoutMs,
      maxBuffer: this.maxBufferBytes,
      windowsHide: true,
      encoding: "utf8",
    };

    const result = await new Promise<{
      error: ExecFileError | null;
      stdout: string;
    }>((resolve) => {
      this.execFileFn(this.binaryPath, args, execOptions, (error, stdout) => {
        resolve({ error, stdout });
      });
    });

    const exitCode = numericExitCode(result.error);

    if (result.error && result.error.code === "ENOENT") {
      throw new BakCliError({
        code: "BINARY_NOT_FOUND",
        message: "bak binary was not found on PATH or at the configured bak.binaryPath",
        retryable: false,
        hint: "install bak or set the user-level bak.binaryPath setting",
        exitCode: null,
      });
    }

    if (
      result.error &&
      (result.error.code === "EACCES" || result.error.code === "EPERM")
    ) {
      throw new BakCliError({
        code: "EXEC_FAILED",
        message: "permission denied executing the configured bak binary",
        retryable: false,
        hint: "check execute permissions on the configured bak.binaryPath",
        exitCode: null,
      });
    }

    // Check maxBuffer and timeout before parsing stdout so truncated JSON
    // is never misreported as INVALID_OUTPUT, and maxBuffer kills are not
    // misclassified as TIMEOUT.
    if (result.error && result.error.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") {
      throw new BakCliError({
        code: "OUTPUT_TOO_LARGE",
        message: `bak output exceeded the ${this.maxBufferBytes}-byte safety buffer`,
        retryable: false,
        hint: "run bak directly in a terminal or narrow the diff/list request",
        exitCode: null,
      });
    }

    if (
      result.error &&
      (result.error.code === "ETIMEDOUT" || result.error.killed === true)
    ) {
      throw new BakCliError({
        code: "TIMEOUT",
        message: `bak command timed out after ${this.timeoutMs} ms`,
        retryable: true,
        hint: "retry once lock or filesystem activity clears, or run bak doctor",
        exitCode: null,
      });
    }

    if (
      result.error &&
      typeof result.error.signal === "string" &&
      result.error.signal.length > 0
    ) {
      throw new BakCliError({
        code: "EXEC_FAILED",
        message: `bak command was terminated by signal ${result.error.signal}`,
        retryable: false,
        hint: "retry once system pressure clears, or run bak doctor",
        exitCode: null,
      });
    }

    if (result.stdout.trim().length > 0) {
      const parsed = parseJsonStdout(result.stdout, exitCode);
      let envelope;
      try {
        envelope = parseEnvelope(parsed);
      } catch (err) {
        const message =
          err instanceof SchemaValidationError
            ? err.message
            : "bak returned an unexpected JSON envelope";
        throw new BakCliError({
          code: "INVALID_OUTPUT",
          message,
          retryable: false,
          hint: "update bak or bak-vscode so both speak wire/v1",
          exitCode,
        });
      }
      if (!envelope.ok) {
        throw new BakCliError({
          code: envelope.error.code,
          message: envelope.error.message,
          retryable: envelope.error.retryable,
          hint: envelope.error.hint,
          exitCode,
        });
      }
      if (result.error) {
        throw new BakCliError({
          code: "EXEC_FAILED",
          message: `bak exited abnormally (code ${exitCode ?? "unknown"}) despite ok=true envelope`,
          retryable: false,
          hint: "inspect bak doctor output",
          exitCode,
        });
      }
      return parsed;
    }

    if (result.error) {
      throw new BakCliError({
        code: "EXEC_FAILED",
        message: "bak command failed without returning a JSON error envelope",
        retryable: false,
        hint: "verify the configured bak binary is up to date",
        exitCode,
      });
    }

    throw new BakCliError({
      code: "INVALID_OUTPUT",
      message: "bak returned empty output instead of a wire/v1 JSON envelope",
      retryable: false,
      hint: "verify the configured bak binary supports --json schema_version 1",
      exitCode: 0,
    });
  }

  private async runParsed<T>(
    args: readonly string[],
    parser: (raw: unknown) => T,
  ): Promise<T> {
    const raw = await this.runRaw(args);
    try {
      return parser(raw);
    } catch (err) {
      if (err instanceof BakCliError) {
        throw err;
      }
      const message =
        err instanceof SchemaValidationError
          ? err.message
          : "bak response failed wire/v1 validation";
      throw new BakCliError({
        code: "INVALID_OUTPUT",
        message,
        retryable: false,
        hint: "update bak or bak-vscode so both speak wire/v1",
        exitCode: 0,
      });
    }
  }

  status(): Promise<BakSuccessEnvelope<"status", StatusData>> {
    return this.runParsed(["status", "--json"], parseStatusEnvelope);
  }

  snap(): Promise<BakSuccessEnvelope<"snap", SnapData>> {
    return this.runParsed(["snap", "--if-changed", "--json"], parseSnapEnvelope);
  }

  list(
    limit = 25,
    cursor?: string,
  ): Promise<BakSuccessEnvelope<"list", ListData>> {
    const normalized = Number.isFinite(limit) ? Math.trunc(limit) : 25;
    const clamped = Math.max(1, Math.min(200, normalized));
    const args: string[] = ["list", "--limit", String(clamped)];
    if (cursor !== undefined) {
      args.push("--cursor", assertValidCursor(cursor));
    }
    args.push("--json");
    return this.runParsed(args, parseListEnvelope);
  }

  diff(
    from?: string,
    to?: string,
  ): Promise<BakSuccessEnvelope<"diff", DiffData>> {
    const args: string[] = ["diff"];
    if (from !== undefined) {
      args.push(assertValidSnapshotRef(from));
    }
    if (to !== undefined) {
      args.push(assertValidSnapshotRef(to));
    }
    args.push("--json");
    return this.runParsed(args, parseDiffEnvelope);
  }

  restorePreview(
    snapshotId: string,
  ): Promise<BakSuccessEnvelope<"restore" | "undo", RestoreData>> {
    const safeId = assertValidSnapshotId(snapshotId);
    return this.runParsed(
      ["restore", safeId, "--dry-run", "--json"],
      (raw) => parseRestoreEnvelope(raw, "restore"),
    );
  }

  restoreApply(
    snapshotId: string,
    confirmToken: string,
  ): Promise<BakSuccessEnvelope<"restore" | "undo", RestoreData>> {
    const safeId = assertValidSnapshotId(snapshotId);
    const safeToken = assertValidConfirmToken(confirmToken);
    return this.runParsed(
      ["restore", safeId, "--confirm-token", safeToken, "--json"],
      (raw) => parseRestoreEnvelope(raw, "restore"),
    );
  }

  undoPreview(): Promise<BakSuccessEnvelope<"restore" | "undo", RestoreData>> {
    return this.runParsed(["undo", "--dry-run", "--json"], (raw) =>
      parseRestoreEnvelope(raw, "undo"),
    );
  }

  undoApply(
    confirmToken: string,
  ): Promise<BakSuccessEnvelope<"restore" | "undo", RestoreData>> {
    const safeToken = assertValidConfirmToken(confirmToken);
    return this.runParsed(
      ["undo", "--confirm-token", safeToken, "--json"],
      (raw) => parseRestoreEnvelope(raw, "undo"),
    );
  }

  doctor(): Promise<BakSuccessEnvelope<"doctor", DoctorData>> {
    return this.runParsed(["doctor", "--json"], parseDoctorEnvelope);
  }

  async setIncludeCredentials(
    enabled: boolean,
  ): Promise<BakSuccessEnvelope<"config", ConfigData>> {
    const response = await this.runParsed(
      ["config", "set", "include_credentials", enabled ? "true" : "false", "--json"],
      parseConfigEnvelope,
    );
    const echoed = response.data["include_credentials"];
    if (typeof echoed !== "boolean" || echoed !== enabled) {
      throw new BakCliError({
        code: "INVALID_OUTPUT",
        message: `bak config set echoed unexpected include_credentials value (expected ${enabled})`,
        retryable: false,
        hint: "run bak config get include_credentials --json to verify current state",
        exitCode: 0,
      });
    }
    return response;
  }
}
