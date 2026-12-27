# Changelog

## [0.2.0] - 2026-12-26

### Added
- Extracted pure orchestration controller (`src/controller.ts`, zero `vscode` imports) behind `BakControllerHost`, shrinking `src/extension.ts` to a thin VS Code adapter (`Clean Architecture 7/7 = 10/10`) with Node unit tests (`test/controller.test.ts`; `45/45` tests, `93.08%` line / `85.01%` branch / `98.10%` function coverage).
- Baseline/snapshot picker for `bak: Show Masked Diff` (`Latest snapshot -> live` plus paginated history), with page-1 fallback to the latest masked diff when `bak list` fails.
- Paginated `next_cursor` browsing (`Load older snapshots...`) with `seenCursors` loop guard and strict `CURSOR_RE` validation.
- In-flight `mutationInFlight` lock preventing double or overlapping `restore` / `undo` operations.
- `SECURITY.md` threat model summary and vulnerability reporting policy (Private Vulnerability Reporting and Dependabot vulnerability alerts enabled on the repository).
- Synthetic `images/showcase.png` (`1200×675`, `<250 KB`) with `README.md` feature walkthrough, installation/troubleshooting docs, and `galleryBanner` (`#04060c`, `dark`) in `package.json`.
- CI audit job (`actionlint`, `zizmor`, `gitleaks` with scoped `.gitleaks.toml`, `jscpd` `0.00%`) and `85%` line coverage gate (`npm run test:coverage`).

### Changed
- Replaced VS Code `$(codicon)` strings in `src/format.ts` with semantic `SemanticIcon` keys rendered only in `src/extension.ts`.
- Factored shared `wire/v1` record/array/credential/snapshot validation helpers in `src/types.ts`.
- Kept `DEGRADED` visible alongside `CREDS ON` in the status bar (`bak DEGRADED · CREDS ON (...)` and `bak degraded (stale)`).
- Expanded `package.json` `categories` to `["SCM Providers", "Other"]` and added `node_modules/` guard in `.vscodeignore`.
- Hardened `.github/workflows/publish.yml`: job-level `id-token: write`, `concurrency` (`cancel-in-progress: false`), tag-vs-`package.json` check via `env:`, `package-manager-cache: false`, SHA-512-verified `@vscode/vsce` / `ovsx` tarballs, `node` heredocs, and gated Open VSX OIDC publish job.

### Fixed
- Cleared cached `bak-diff:latest.diff` content on `onDidCloseTextDocument`.
- Sanitized CLI-returned strings against newlines, control characters, and `$(...)` codicon injection across UI surfaces.
- Verified echoed `include_credentials` boolean in `BakClient.setIncludeCredentials` and reconciled status bar state after any write attempt whose acknowledgment fails.
- Classified `EACCES`/`EPERM` and external non-timeout signals cleanly in `src/cli.ts`, and logged sanitized rejection reasons when invalid user-level `bak.binaryPath` values fall back to `"bak"`.

## 0.1.0 — 2026-12-25

- Initial Wave 1 release targeting VS Code, Cursor, Windsurf, VSCodium, and Trae.
- Strict `bak` wire/v1 (`schema_version: 1`) runtime validators and shell-free `execFile` client.
- Status bar health, drift, stale-scheduler, and amber `CREDS ON` warning display.
- Seven commands: `bak.status`, `bak.snap`, `bak.diff` (masked read-only `bak-diff:` virtual tab), `bak.restore`, `bak.undo`, `bak.doctor`, and `bak.toggleCredentials`.
- Golden fixture tests copied from `bak-cli/schemas/v1/fixtures/` and security invariant tests.
