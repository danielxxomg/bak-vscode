# bak for VS Code / Open VSX

Thin, zero-business-logic extension for [`bak`](https://github.com/danielxxomg/bak-cli) — local-first snapshots, masked diffs, and two-phase atomic undo for AI coding agent configs.

Works in VS Code, Cursor, Windsurf, VSCodium, and Trae via a single `.vsix` package.

> **Compatibility:** Requires **`bak` v2.0.0+** speaking `wire/v1` (`schema_version: 1`). Legacy Go `bak` v1 (`v1.4.1`, `v1.5.0-rc3`) is not supported.

![bak for VS Code illustrative UI mockup showing a masked read-only diff tab, paginated snapshot picker, two-phase restore confirmation modal, and status bar warning tooltip](images/showcase.png)

*Illustrative mockup using 100% synthetic data (no real paths, usernames, or tokens).*

### Feature Walkthrough

1. **Masked virtual diff tab (`bak-diff:latest.diff`):** Opens unified diffs in memory with zero temp files on disk and forces `[REDACTED: credential file]` on credential-flagged entries — `--show-secrets` is never passed.
2. **Paginated snapshot picker (`bak: Show Masked Diff` / `bak: Restore Snapshot...`):** Compare `Latest snapshot -> live` or pick any historical snapshot via `next_cursor` (`Load older snapshots...`). If `bak list` fails before any snapshots have loaded, `bak: Show Masked Diff` falls back to the latest masked diff; later-page failures keep the already-loaded snapshots selectable.
3. **Two-phase restore & undo:** Runs `--dry-run`, displays affected files and skipped credential count in a modal dialog, and applies only with the minted `confirm_token` (capturing a `pre-restore` safety snapshot first). A controller lock prevents overlapping restore/undo operations.
4. **Status bar & tooltip health:** Surfaces drift, stale scheduler, degraded state, and credential capture mode (`excluded (default)` vs amber `CREDS ON` warning). Note: when credentials are off in degraded state, the live status bar reads `bak degraded` (or `bak degraded (stale)` when the scheduler is stale), and the tooltip always displays `Credentials: excluded (default)`.

## Install the Extension

### VS Code Marketplace (Live)

Install [`danielxxomg.bak-vscode`](https://marketplace.visualstudio.com/items?itemName=danielxxomg.bak-vscode) from the Extensions view, or run:

```bash
code --install-extension danielxxomg.bak-vscode
```

### Open VSX (Cursor, Windsurf, VSCodium, Trae)

Pending namespace claim [`EclipseFdn/open-vsx.org#17928`](https://github.com/EclipseFdn/open-vsx.org/issues/17928). Until Open VSX publication is enabled, build and install the `.vsix` manually below.

### Manual `.vsix` Install

```bash
git clone https://github.com/danielxxomg/bak-vscode.git
cd bak-vscode
npm ci
npx --yes @vscode/vsce@4.1.1 package --no-dependencies --out bak-vscode.vsix
code --install-extension ./bak-vscode.vsix
```

(Replace `code` with `cursor`, `windsurf`, or `codium` for other editors.)

## Prerequisites: Install `bak` v2 CLI

Ensure `bak` v2.0.0+ is installed on `PATH` (or configure user-level `bak.binaryPath`):

- **Cargo / crates.io:**
  ```bash
  cargo install bak-cli --locked
  ```
- **Homebrew (macOS / Linux via `bak-cli-tap`):**
  ```bash
  brew tap danielxxomg/bak-cli https://github.com/danielxxomg/bak-cli-tap.git
  brew install --cask danielxxomg/bak-cli/bak
  ```
- **Scoop (Windows):**
  ```powershell
  scoop bucket add bak-cli https://github.com/danielxxomg/bak-cli-tap
  scoop install bak-cli/bak
  ```
- **WinGet (Windows):** Pending review in [`microsoft/winget-pkgs#517600`](https://github.com/microsoft/winget-pkgs/pull/517600).
- **Prebuilt binaries:** Download from [`danielxxomg/bak-cli` Releases](https://github.com/danielxxomg/bak-cli/releases/latest) and verify `checksums.txt` / SLSA provenance (`gh attestation verify bak-<VERSION>-<TARGET>.<ext> --owner danielxxomg`).
- **AUR (Arch Linux):** `bak-cli-bin` is currently unavailable while Arch Linux AUR account registrations remain closed.

Verify the CLI works with `wire/v1`:

```bash
bak --version
bak status --json
```

## Security Model

See [SECURITY.md](SECURITY.md) for the full threat model and vulnerability reporting instructions. Key invariants:

- **Shell-free CLI calls:** Every command runs `bak --json` (`schema_version: 1`) through `execFile` with `shell: false`, `windowsHide: true`, and strict argument validation. No raw shell concatenation, no business logic in TypeScript.
- **Workspace settings ignored:** `bak.binaryPath` is machine-scoped (`"scope": "machine"`), and the extension reads `globalValue` only — untrusted repository `.vscode/settings.json` files cannot redirect execution.
- **No credential or passphrase settings:** `include_credentials` is **never** declared in or read from VS Code settings, and passphrases are never stored in VS Code settings (avoiding Settings Sync leaks).
- **Explicit modal opt-in:** Flipping `include_credentials` is only possible via the user-initiated `bak: Toggle Credential Capture...` Command Palette modal, which calls `bak config set include_credentials true|false --json`.
- **Always masked diffs:** Diff previews open in a read-only `bak-diff:` virtual tab (zero temp files on disk) and always keep credential-flagged files redacted.
- **Status bar warning:** When `security.include_credentials === true`, the status bar switches to an amber warning state (`CREDS ON`) without ever reading or logging secret values.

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

## Configuration

| Setting | Scope | Default | Notes |
|---|---|---|---|
| `bak.binaryPath` | `machine` (user-level only) | `"bak"` | Command name on `PATH` or absolute path to the `bak` binary. Workspace overrides, relative paths with `/` or `\`, and NUL bytes are ignored. |

## Troubleshooting

- **`BINARY_NOT_FOUND` (binary not found):** Confirm `bak --version` works in a terminal launched from the same environment, or set user-level `bak.binaryPath` to the full absolute path (e.g. `~/.local/bin/bak` expanded to `/home/<user>/.local/bin/bak` — `~/` is treated as a relative path and ignored).
- **`INVALID_OUTPUT` / `schema_version` errors:** Verify you are running **`bak` v2.0.0+**, not legacy Go `bak` v1, and that `bak status --json` emits valid JSON with `"schema_version": 1`.
- **`TIMEOUT` or `OUTPUT_TOO_LARGE`:** Calls time out after `30 s` and cap stdout at `1 MiB`. Retry after filesystem/lock activity settles, or run `bak diff` / `bak doctor` directly in a terminal.
- **Workspace `.vscode/settings.json` has no effect:** Intentional — `bak.binaryPath` reads `globalValue` only so untrusted repositories cannot redirect execution.
- **Amber `CREDS ON` status bar item:** `include_credentials` is currently enabled in `bak`'s local v2 config. Run `bak: Toggle Credential Capture...` to review or disable it.
- **`TOKEN_EXPIRED` or `DRIFT_CONFLICT` during restore/undo:** Another change occurred after the `--dry-run` preview; re-run `bak: Restore Snapshot...` or `bak: Undo Last Restore` to mint a fresh `confirm_token`.

## Development

```bash
npm ci
npm run check
```

To inspect unit test coverage after compiling:

```bash
npm run compile
node --test --experimental-test-coverage dist/test/*.test.js
```

Note: `.github/workflows/publish.yml` uses OIDC Trusted Publishing for VS Code Marketplace (no PATs or Azure secrets). The Open VSX publish job stays gated off until `EclipseFdn/open-vsx.org#17928` clears and repository variable `ENABLE_OPEN_VSX_PUBLISH` is set to `true` (or `publish_openvsx` is checked on manual dispatch).

## License

MIT — see [LICENSE](LICENSE).
