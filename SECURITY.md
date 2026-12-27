# Security Policy

## Supported Versions

Security updates target the latest published release of `bak-vscode`. The extension requires `bak` v2.0.0+ (`wire/v1`, `schema_version: 1`) and does not support legacy Go `bak` v1.

| Version | Supported |
| --- | --- |
| `0.2.x` | Yes |
| `0.1.x` | No (superseded) |

## Reporting a Vulnerability

**Do not open a public issue for security vulnerabilities.**

If GitHub Private Vulnerability Reporting is enabled on [`danielxxomg/bak-vscode`](https://github.com/danielxxomg/bak-vscode), report issues privately via `Security` → `Report a vulnerability`. Otherwise, email the maintainer at the address listed on the [GitHub profile](https://github.com/danielxxomg).

Please include:

1. A clear description of the vulnerability
2. Steps to reproduce (minimal proof-of-concept if possible)
3. Affected `bak-vscode` version, editor/version, `bak --version`, and OS
4. Potential impact

### Response Expectations

- **Acknowledgment:** within 48 hours
- **Status update:** within 7 days of acknowledgment
- **Fix timeline:** Critical issues (command injection, credential/secret leakage, workspace-setting code execution) targeted within 24–72 hours; High issues within 7 days; Medium/Low in the next scheduled release.

## Threat Model Summary

`bak-vscode` is a thin UI adapter around the local `bak` CLI with zero bundled runtime dependencies and zero network telemetry. All backup, redaction, encryption, and filesystem containment logic lives in [`bak-cli`](https://github.com/danielxxomg/bak-cli/blob/main/SECURITY.md).

### Shell-Free CLI Execution & Input Validation

- Every CLI call runs through `node:child_process.execFile` with `shell: false`, `windowsHide: true`, a `30_000 ms` timeout, and a `1 MiB` `maxBuffer` limit (`src/cli.ts`).
- Snapshot identifiers, snapshot references, and confirmation tokens are validated against strict regular expressions (`SNAPSHOT_ID_RE`, `SNAPSHOT_REF_RE`, `CONFIRM_TOKEN_RE`) before being added to argv.
- `bak list --limit` is clamped to `1..200`.
- Unit tests (`test/cli-security.test.ts`, `test/format.test.ts`, `test/controller.test.ts`) guard against introducing `exec`, `execSync`, `spawn`, `shell: true`, `--show-secrets`, codicon injection, and unverified `include_credentials` updates.

### Untrusted Workspace Isolation

- `capabilities.untrustedWorkspaces.supported` is `true` in `package.json`.
- `bak.binaryPath` is declared with `"scope": "machine"`.
- `resolveBinaryPath` reads `globalValue` only, ignoring `workspaceValue` and `workspaceFolderValue` so untrusted `.vscode/settings.json` files cannot redirect execution.
- Paths containing NUL bytes or relative path separators (`/` or `\`) are rejected, log a sanitized warning to the `bak` Output channel, and fall back to `"bak"`.

### Zero Credential or Passphrase Storage

- `package.json` declares no credential, token, secret, recipient, or passphrase settings, preventing accidental leaks through Settings Sync.
- Enabling or disabling `include_credentials` is only possible via the user-initiated `bak: Toggle Credential Capture...` modal command, which invokes `bak config set include_credentials true|false --json`.
- When `security.include_credentials` is `true`, the status bar switches to an amber `CREDS ON` warning state without reading or logging secret values.

### Forced Diff Redaction & Two-Phase Mutations

- `bak: Show Masked Diff` opens a read-only `bak-diff:` virtual document in memory (zero temp files written to disk) and never passes `--show-secrets`.
- Runtime `wire/v1` validators (`src/types.ts`) reject unredacted secret hunks, `skipped_credential` entries where `redacted` is `false`, unexpected `schema_version` values, and unknown top-level envelope fields.
- `bak: Restore Snapshot...` and `bak: Undo Last Restore` always run `--dry-run`, require explicit modal confirmation, and pass the minted `confirm_token` back to `bak` (which captures a `pre-restore` safety snapshot).

### Supply Chain & Publishing

- Zero runtime npm dependencies (`--no-dependencies` plus `node_modules/` in `.vscodeignore`).
- `.github/workflows/ci.yml` and `.github/workflows/publish.yml` pin GitHub Actions to full 40-char commit SHAs, set top-level `permissions: contents: read`, and use `persist-credentials: false`.
- Publishing uses OIDC Trusted Publishing (`id-token: write` scoped strictly to publish jobs) with zero stored Marketplace PATs, Azure secrets, or Open VSX tokens.
- Tag pushes verify that `vX.Y.Z` matches `package.json`'s `version` before packaging or publishing.

## Known Limitations

- **Local CAS storage at rest:** `bak` local snapshots use gzip compression and OS filesystem permissions, not encryption at rest; rely on OS full-disk encryption for local confidentiality. Portable exports use `age` encryption via `bak export`.
- **Minimal error diagnostics:** `stderr` is discarded when invoking `bak` to avoid leaking sensitive output, which reduces crash detail if `bak` exits without a JSON envelope.
- **Publish CLI transitive resolution:** `publish.yml` downloads `@vscode/vsce` and `ovsx` as integrity-checked top-level tarballs (SHA-512) rather than maintaining hundreds of transitive packages in `package-lock.json`; transitive dependencies resolve at publish time.
- **Thin VS Code adapter coverage:** `src/cli.ts`, `src/controller.ts`, `src/format.ts`, `src/request-guard.ts`, and `src/types.ts` are covered by Node unit tests; the thin `src/extension.ts` VS Code API wiring shell has no automated Electron extension-host suite yet.
