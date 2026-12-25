import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  SchemaValidationError,
  parseBakError,
  parseConfigEnvelope,
  parseDiffEnvelope,
  parseDoctorEnvelope,
  parseEnvelope,
  parseListEnvelope,
  parseRestoreEnvelope,
  parseSnapEnvelope,
  parseStatusEnvelope,
} from "../src/types";

const FIXTURES_DIR = path.resolve(__dirname, "../../test/fixtures");

function loadFixture(name: string): unknown {
  return JSON.parse(
    readFileSync(path.join(FIXTURES_DIR, name), "utf8"),
  ) as unknown;
}

describe("bak wire/v1 golden fixtures", () => {
  it("parses envelope.json error envelope", () => {
    const env = parseEnvelope(loadFixture("envelope.json"));
    assert.equal(env.ok, false);
    assert.equal(env.command, "restore");
    assert.equal(env.data, null);
    assert.equal(env.error.code, "DRIFT_CONFLICT");
    assert.equal(env.error.retryable, true);
  });

  it("parses standalone error.json", () => {
    const err = parseBakError(loadFixture("error.json"));
    assert.equal(err.code, "DRIFT_CONFLICT");
    assert.equal(err.message, "live config changed after restore preview");
    assert.equal(err.retryable, true);
    assert.ok(err.hint !== null);
  });

  it("parses status.json", () => {
    const env = parseStatusEnvelope(loadFixture("status.json"));
    assert.equal(env.data.state, "drifted");
    assert.equal(env.data.drifted_count, 3);
    assert.equal(env.data.scheduler.backend, "systemd-user");
    assert.equal(env.data.scheduler.stale, false);
    assert.equal(env.data.security.include_credentials, false);
    assert.equal(env.data.security.include_credentials_enabled_at, null);
    assert.equal(env.data.security.store_mode, "0700");
  });

  it("parses snap.json", () => {
    const env = parseSnapEnvelope(loadFixture("snap.json"));
    assert.equal(env.data.created, true);
    assert.equal(env.data.reason, "hook");
    assert.equal(env.data.snapshot_id, "snap_20261225T041812Z_a1b2c3d4");
    assert.equal(env.data.skipped_count, 12);
  });

  it("parses list.json", () => {
    const env = parseListEnvelope(loadFixture("list.json"));
    assert.equal(env.data.limit, 20);
    assert.equal(env.data.snapshots.length, 2);
    assert.equal(env.data.snapshots[0]?.label, null);
    assert.equal(env.data.snapshots[1]?.label, "before-mcp-update");
  });

  it("parses diff.json and preserves redaction marker", () => {
    const env = parseDiffEnvelope(loadFixture("diff.json"));
    assert.equal(env.data.to, "live");
    assert.equal(env.data.files.length, 6);
    const credFile = env.data.files.find(
      (f) => f.status === "skipped_credential",
    );
    assert.ok(credFile);
    assert.equal(credFile.redacted, true);
    assert.equal(credFile.hunk, "[REDACTED: credential file]");
  });

  it("parses restore-preview.json", () => {
    const env = parseRestoreEnvelope(
      loadFixture("restore-preview.json"),
      "restore",
    );
    assert.equal(env.data.phase, "preview");
    assert.equal(env.data.confirm_token, "ctok_e5f6a7b8c9d01234");
    assert.equal(env.data.safety_snapshot_id, null);
    assert.equal(env.data.restored_count, 0);
    assert.equal(env.data.skipped_credential_count, 1);
  });

  it("parses restore.json", () => {
    const env = parseRestoreEnvelope(loadFixture("restore.json"), "restore");
    assert.equal(env.data.phase, "applied");
    assert.equal(env.data.confirm_token, null);
    assert.equal(env.data.expires_at, null);
    assert.equal(env.data.safety_snapshot_id, "snap_20261225T042100Z_9f8e7d6c");
    assert.equal(env.data.restored_count, 2);
  });

  it("parses undo.json", () => {
    const env = parseRestoreEnvelope(loadFixture("undo.json"), "undo");
    assert.equal(env.command, "undo");
    assert.equal(env.data.phase, "applied");
    assert.equal(env.data.restored_count, 2);
  });

  it("parses doctor.json", () => {
    const env = parseDoctorEnvelope(loadFixture("doctor.json"));
    assert.equal(env.data.healthy, true);
    assert.equal(env.data.v1_detected_read_only, true);
    assert.equal(env.data.omarchy_exclusions.account_store_excluded, true);
    assert.equal(env.data.broken_symlinks.length, 1);
    assert.equal(env.data.include_credentials, false);
  });

  it("parses valid config envelope with deferred payload", () => {
    const env = parseConfigEnvelope({
      schema_version: 1,
      ok: true,
      command: "config",
      data: { key: "include_credentials", value: true },
      warnings: [],
      error: null,
    });
    assert.equal(env.ok, true);
    assert.equal(env.command, "config");
  });
});

describe("bak wire/v1 validation guards", () => {
  it("rejects wrong schema_version", () => {
    const bad = {
      ...(loadFixture("status.json") as Record<string, unknown>),
      schema_version: 2,
    };
    assert.throws(() => parseStatusEnvelope(bad), SchemaValidationError);
  });

  it("rejects unknown top-level envelope fields", () => {
    const bad = {
      ...(loadFixture("snap.json") as Record<string, unknown>),
      extra: true,
    };
    assert.throws(() => parseSnapEnvelope(bad), SchemaValidationError);
  });

  it("accepts dacl-present-unverified store_mode and rejects invalid modes", () => {
    const winStatus = structuredClone(
      loadFixture("status.json"),
    ) as Record<string, unknown>;
    const security = (winStatus["data"] as Record<string, unknown>)[
      "security"
    ] as Record<string, unknown>;
    security["store_mode"] = "dacl-present-unverified";
    assert.equal(
      parseStatusEnvelope(winStatus).data.security.store_mode,
      "dacl-present-unverified",
    );

    security["store_mode"] = "world-readable";
    assert.throws(() => parseStatusEnvelope(winStatus), SchemaValidationError);
  });

  it("rejects include_credentials=true without enabled timestamp", () => {
    const status = structuredClone(
      loadFixture("status.json"),
    ) as Record<string, unknown>;
    const data = status["data"] as Record<string, unknown>;
    data["security"] = {
      include_credentials: true,
      include_credentials_enabled_at: null,
      store_mode: "0700",
    };
    assert.throws(() => parseStatusEnvelope(status), SchemaValidationError);
  });

  it("rejects snap with created=true and null snapshot_id", () => {
    const snap = structuredClone(
      loadFixture("snap.json"),
    ) as Record<string, unknown>;
    (snap["data"] as Record<string, unknown>)["snapshot_id"] = null;
    assert.throws(() => parseSnapEnvelope(snap), SchemaValidationError);
  });

  it("rejects unredacted secret hunk in diff output", () => {
    const diff = structuredClone(
      loadFixture("diff.json"),
    ) as Record<string, unknown>;
    const files = (diff["data"] as Record<string, unknown>)["files"] as Array<
      Record<string, unknown>
    >;
    const cred = files.find((f) => f["status"] === "skipped_credential");
    assert.ok(cred);
    cred["hunk"] = "+{\"token\":\"sk-fake-unredacted-value\"}";
    assert.throws(() => parseDiffEnvelope(diff), SchemaValidationError);
  });

  it("rejects skipped_credential when redacted is false", () => {
    const diff = structuredClone(
      loadFixture("diff.json"),
    ) as Record<string, unknown>;
    const files = (diff["data"] as Record<string, unknown>)["files"] as Array<
      Record<string, unknown>
    >;
    const cred = files.find((f) => f["status"] === "skipped_credential");
    assert.ok(cred);
    cred["redacted"] = false;
    assert.throws(() => parseDiffEnvelope(diff), SchemaValidationError);
  });

  it("rejects restore preview missing confirm_token or with nonzero restored_count", () => {
    const preview = structuredClone(
      loadFixture("restore-preview.json"),
    ) as Record<string, unknown>;
    (preview["data"] as Record<string, unknown>)["restored_count"] = 1;
    assert.throws(
      () => parseRestoreEnvelope(preview, "restore"),
      SchemaValidationError,
    );
  });

  it("rejects restore applied without safety_snapshot_id", () => {
    const applied = structuredClone(
      loadFixture("restore.json"),
    ) as Record<string, unknown>;
    (applied["data"] as Record<string, unknown>)["safety_snapshot_id"] = null;
    assert.throws(
      () => parseRestoreEnvelope(applied, "restore"),
      SchemaValidationError,
    );
  });

  it("rejects doctor payload with empty checks", () => {
    const doctor = structuredClone(
      loadFixture("doctor.json"),
    ) as Record<string, unknown>;
    (doctor["data"] as Record<string, unknown>)["checks"] = [];
    assert.throws(() => parseDoctorEnvelope(doctor), SchemaValidationError);
  });
});
