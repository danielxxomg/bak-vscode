# Changelog

## 0.1.0 — 2026-12-25

- Initial Wave 1 release targeting VS Code, Cursor, Windsurf, VSCodium, and Trae.
- Strict `bak` wire/v1 (`schema_version: 1`) runtime validators and shell-free `execFile` client.
- Status bar health, drift, stale-scheduler, and amber `CREDS ON` warning display.
- Seven commands: `bak.status`, `bak.snap`, `bak.diff` (masked read-only `bak-diff:` virtual tab), `bak.restore`, `bak.undo`, `bak.doctor`, and `bak.toggleCredentials`.
- Golden fixture tests copied from `bak-cli/schemas/v1/fixtures/` and security invariant tests.
