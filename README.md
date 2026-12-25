# bak for VS Code / Open VSX

Thin, zero-business-logic extension for [`bak`](https://github.com/danielxxomg/bak-cli) — local-first snapshots, masked diffs, and two-phase atomic undo for AI coding agent configs.

Works in VS Code, Cursor, Windsurf, VSCodium, and Trae via a single `.vsix` package.

## Security Model

- **Shell-free CLI calls:** Every command runs `bak --json` (`schema_version: 1`) through `execFile` with `shell: false` and strict argument validation. No raw shell concatenation, no business logic in TypeScript.
- **Workspace settings ignored:** `bak.binaryPath` is machine-scoped (`"scope": "machine"`), and the extension reads `globalValue` only — untrusted repository `.vscode/settings.json` files cannot redirect execution.
- **No credential or passphrase settings:** `include_credentials` is **never** declared in or read from VS Code settings, and passphrases are never stored in VS Code settings (avoiding Settings Sync leaks).
- **Explicit modal opt-in:** Flipping `include_credentials` is only possible via the user-initiated `bak: Toggle Credential Capture...` Command Palette modal, which calls `bak config set include_credentials true|false --json`.
- **Always masked diffs:** Diff previews open in a read-only `bak-diff:` virtual tab (zero temp files on disk) and always keep credential-flagged files redacted.
- **Status bar warning:** When `security.include_credentials === true`, the status bar switches to an amber warning state (`CREDS ON`) without ever reading or logging secret values.

## Requirements

- `bak` v2 CLI installed on `PATH` (or configured via user-level `bak.binaryPath`).

## Commands

| Command | Action |
|---|---|
| `bak: Show Status` | Refresh status bar and display summary in Output channel |
| `bak: Take Snapshot (If Changed)` | Run `bak snap --if-changed --json` |
| `bak: Show Masked Diff` | Open masked unified diff in a read-only preview tab |
| `bak: Restore Snapshot...` | Pick from latest 25 snapshots → `--dry-run` preview → modal confirm → `--confirm-token` apply |
| `bak: Undo Last Restore` | Two-phase `undo --dry-run` → modal confirm → `undo --confirm-token` |
| `bak: Run Doctor` | Show read-only health, permission, legacy-v1, Omarchy exclusion, and symlink checks |
| `bak: Toggle Credential Capture...` | Modal confirmation explaining local CAS + encrypted-only export scope before calling `bak config set` |

## Development

```bash
npm install
npm run check
```

## License

MIT — see [LICENSE](LICENSE).
