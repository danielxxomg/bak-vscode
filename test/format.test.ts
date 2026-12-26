import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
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
} from "../src/format";
import {
  BakCliError,
  parseDiffEnvelope,
  parseDoctorEnvelope,
  parseListEnvelope,
  parseRestoreEnvelope,
  parseSnapEnvelope,
  parseStatusEnvelope,
  type DiffData,
} from "../src/types";

const FIXTURES_DIR = path.resolve(__dirname, "../../test/fixtures");

function loadJson(name: string): unknown {
  return JSON.parse(
    readFileSync(path.join(FIXTURES_DIR, name), "utf8"),
  ) as unknown;
}

describe("format helpers", () => {
  it("renders drifted, clean, stale, and credential-warning status bar items", () => {
    const drifted = parseStatusEnvelope(loadJson("status.json")).data;
    const driftedBar = formatStatusBar(drifted);
    assert.equal(driftedBar.tone, "default");
    assert.match(driftedBar.text, /3 drifted/);
    assert.match(driftedBar.tooltip, /Credentials: excluded/);

    const cleanBar = formatStatusBar({
      ...drifted,
      state: "clean",
      drifted_count: 0,
    });
    assert.equal(cleanBar.tone, "default");
    assert.match(cleanBar.text, /bak clean/);

    const staleBar = formatStatusBar({
      ...drifted,
      scheduler: { ...drifted.scheduler, stale: true },
    });
    assert.equal(staleBar.tone, "warning");
    assert.match(staleBar.text, /stale/);

    const credsOnBar = formatStatusBar({
      ...drifted,
      security: {
        include_credentials: true,
        include_credentials_enabled_at: "2026-12-25T04:00:00Z",
        store_mode: "0700",
      },
    });
    assert.equal(credsOnBar.tone, "warning");
    assert.equal(credsOnBar.icon, "warning");
    assert.match(credsOnBar.text, /^bak CREDS ON/);
    assert.equal(credsOnBar.text.includes("$("), false);
    assert.match(credsOnBar.tooltip, /2026-12-25T04:00:00Z/);

    const missingBar = formatStatusBar(
      null,
      new BakCliError({
        code: "BINARY_NOT_FOUND",
        message: "missing",
        retryable: false,
        hint: null,
        exitCode: null,
      }),
    );
    assert.equal(missingBar.tone, "warning");
    assert.match(missingBar.text, /missing/);
  });

  it("formats status and snap summaries", () => {
    const status = parseStatusEnvelope(loadJson("status.json")).data;
    const summary = formatStatusSummary(status);
    assert.match(summary.notification, /drifted/);
    assert.match(summary.report, /store_mode=0700/);

    const snap = parseSnapEnvelope(loadJson("snap.json")).data;
    assert.match(formatSnapSummary(snap), /snap_20261225T041812Z_a1b2c3d4/);
    assert.match(
      formatSnapSummary({ ...snap, created: false, dedup_bytes: 0 }),
      /no changes/,
    );
  });

  it("formats diff document with mandatory redaction even on forged hunks", () => {
    const diffEnv = parseDiffEnvelope(loadJson("diff.json"));
    const rendered = formatDiffDocument(diffEnv.data, diffEnv.warnings);
    assert.match(rendered, /\[REDACTED: credential file\]/);
    assert.match(rendered, /\.claude\/settings\.json/);

    const forged: DiffData = {
      ...diffEnv.data,
      files: [
        {
          path: ".codex/auth.json",
          agent: "codex",
          status: "skipped_credential",
          binary: false,
          redacted: true,
          size_bytes: null,
          sha256_prefix: null,
          hunk: "LEAKED_RAW_VALUE",
          lines_added: 0,
          lines_removed: 0,
        },
        {
          path: "blob.bin",
          agent: null,
          status: "modified",
          binary: true,
          redacted: false,
          size_bytes: 512,
          sha256_prefix: "deadbeef",
          hunk: null,
          lines_added: 0,
          lines_removed: 0,
        },
      ],
    };
    const safeRendered = formatDiffDocument(forged, []);
    assert.equal(safeRendered.includes("LEAKED_RAW_VALUE"), false);
    assert.match(safeRendered, /\[REDACTED: credential file\]/);
    assert.match(safeRendered, /\[binary file: 512 bytes, sha256:deadbeef\]/);
  });

  it("formats snapshot pick items and two-phase restore/undo modals", () => {
    const list = parseListEnvelope(loadJson("list.json")).data;
    const item = formatSnapshotPickItem({
      ...list.snapshots[1]!,
      contains_credentials: true,
      contains_rotating_auth: true,
    });
    assert.match(item.label, /before-mcp-update/);
    assert.match(item.description, /CREDS/);
    assert.match(item.description, /ROTATING AUTH/);

    const preview = parseRestoreEnvelope(
      loadJson("restore-preview.json"),
      "restore",
    ).data;
    const modal = formatRestoreConfirmModal(preview, "restore");
    assert.match(modal.message, /2 file\(s\)/);
    assert.match(modal.message, /1 credential file\(s\) skipped/);
    assert.match(modal.detail, /- restore: \.claude\/settings\.json/);
    assert.match(modal.detail, /- delete: \.codex\/agents\/reviewer\.toml/);
    assert.equal(modal.detail.includes(".codex/auth.json"), false);
    assert.equal(/rotating oauth/i.test(modal.detail), false);
    assert.match(modal.detail, /safety snapshot/i);

    const manyFilesModal = formatRestoreConfirmModal(
      {
        ...preview,
        files: Array.from({ length: 12 }, (_, idx) => ({
          path: `.claude/file-${idx}.json`,
          action: "restore" as const,
          is_credential: false,
        })),
      },
      "undo",
    );
    assert.match(manyFilesModal.detail, /- restore: \.claude\/file-0\.json/);
    assert.match(manyFilesModal.detail, /- restore: \.claude\/file-9\.json/);
    assert.equal(manyFilesModal.detail.includes(".claude/file-10.json"), false);
    assert.match(manyFilesModal.detail, /\+2 more/);

    const credOverwriteModal = formatRestoreConfirmModal(
      {
        ...preview,
        skipped_credential_count: 0,
        files: [
          {
            path: ".codex/auth.json",
            action: "restore",
            is_credential: true,
          },
          {
            path: ".claude/.credentials.json",
            action: "unchanged",
            is_credential: true,
          },
        ],
      },
      "restore",
    );
    assert.match(credOverwriteModal.detail, /- restore: \.codex\/auth\.json \[CREDENTIAL\]/);
    assert.match(credOverwriteModal.detail, /WARNING: 1 credential-flagged file\(s\)/);
    assert.match(credOverwriteModal.detail, /Rotating OAuth\/auth credentials/i);

    const applied = parseRestoreEnvelope(loadJson("restore.json"), "restore").data;
    assert.match(
      formatRestoreAppliedMessage(applied, "restore"),
      /snap_20261225T042100Z_9f8e7d6c/,
    );

    const undoApplied = parseRestoreEnvelope(loadJson("undo.json"), "undo").data;
    assert.match(formatRestoreAppliedMessage(undoApplied, "undo"), /undo applied/);
  });

  it("formats doctor report, quick pick, and toggle credentials modals", () => {
    const doctorEnv = parseDoctorEnvelope(loadJson("doctor.json"));
    const report = formatDoctorReport(doctorEnv.data, doctorEnv.warnings);
    assert.match(report, /Legacy v1 config detected \(read-only, untouched\): true/);
    assert.match(report, /missing-example/);

    const items = formatDoctorQuickPickItems({
      ...doctorEnv.data,
      include_credentials: true,
      include_credentials_enabled_at: "2026-12-25T04:00:00Z",
    });
    assert.equal(items[0]?.icon, "warning");
    assert.equal(items[0]?.label, "include_credentials");

    const enableModal = formatToggleCredentialsModal(false);
    assert.match(enableModal.detail, /Local scope:/);
    assert.match(enableModal.detail, /age encryption/);
    assert.match(enableModal.detail, /bak\/v2\/config\.toml/);

    const disableModal = formatToggleCredentialsModal(true);
    assert.match(disableModal.confirmLabel, /Disable/);
  });
});
