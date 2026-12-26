import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  BakController,
  type BakClientLike,
  type BakControllerHost,
  type SnapshotPickChoice,
} from "../src/controller";
import type { DoctorPickView, ModalSpec, StatusBarPresentation } from "../src/format";
import {
  BakCliError,
  parseDiffEnvelope,
  parseDoctorEnvelope,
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
} from "../src/types";

const FIXTURES_DIR = path.resolve(__dirname, "../../test/fixtures");

function loadJson(name: string): unknown {
  return JSON.parse(readFileSync(path.join(FIXTURES_DIR, name), "utf8")) as unknown;
}

function deferred<T>(): {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
} {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

interface Harness {
  controller: BakController;
  client: BakClientLike;
  statusBars: StatusBarPresentation[];
  output: string[];
  outputShows: number;
  infos: string[];
  warnings: string[];
  errors: string[];
  modals: ModalSpec[];
  diffs: string[];
  clearedDiffs: number;
  diffCalls: Array<[string | undefined, string | undefined]>;
  listCalls: Array<[number | undefined, string | undefined]>;
  restoreApplyCalls: Array<[string, string]>;
  undoApplyCalls: string[];
  setCredsCalls: boolean[];
}

function makeHarness(overrides?: {
  client?: Partial<BakClientLike>;
  confirmModal?: (modal: ModalSpec) => Promise<boolean>;
  pickSnapshot?: (
    items: readonly SnapshotPickChoice[],
    options: { title: string; placeHolder: string },
  ) => Promise<SnapshotPickChoice | undefined>;
  pickDoctorItem?: (
    items: readonly DoctorPickView[],
    options: { title: string; placeHolder: string },
  ) => Promise<DoctorPickView | undefined>;
  showDiffDocument?: (content: string) => Promise<void>;
}): Harness {
  const statusEnv = parseStatusEnvelope(loadJson("status.json"));
  const snapEnv = parseSnapEnvelope(loadJson("snap.json"));
  const listEnv = parseListEnvelope(loadJson("list.json"));
  const diffEnv = parseDiffEnvelope(loadJson("diff.json"));
  const restorePreviewEnv = parseRestoreEnvelope(
    loadJson("restore-preview.json"),
    "restore",
  );
  const restoreAppliedEnv = parseRestoreEnvelope(
    loadJson("restore.json"),
    "restore",
  );
  const undoAppliedEnv = parseRestoreEnvelope(loadJson("undo.json"), "undo");
  const doctorEnv = parseDoctorEnvelope(loadJson("doctor.json"));

  const diffCalls: Array<[string | undefined, string | undefined]> = [];
  const listCalls: Array<[number | undefined, string | undefined]> = [];
  const restoreApplyCalls: Array<[string, string]> = [];
  const undoApplyCalls: string[] = [];
  const setCredsCalls: boolean[] = [];

  const client: BakClientLike = {
    status: async (): Promise<BakSuccessEnvelope<"status", StatusData>> =>
      structuredClone(statusEnv),
    snap: async (): Promise<BakSuccessEnvelope<"snap", SnapData>> =>
      structuredClone(snapEnv),
    list: async (limit, cursor): Promise<BakSuccessEnvelope<"list", ListData>> => {
      listCalls.push([limit, cursor]);
      return structuredClone({
        ...listEnv,
        data: { ...listEnv.data, next_cursor: null },
      });
    },
    diff: async (from, to): Promise<BakSuccessEnvelope<"diff", DiffData>> => {
      diffCalls.push([from, to]);
      return structuredClone(diffEnv);
    },
    restorePreview: async (): Promise<
      BakSuccessEnvelope<"restore" | "undo", RestoreData>
    > => structuredClone(restorePreviewEnv),
    restoreApply: async (
      snapshotId,
      confirmToken,
    ): Promise<BakSuccessEnvelope<"restore" | "undo", RestoreData>> => {
      restoreApplyCalls.push([snapshotId, confirmToken]);
      return structuredClone(restoreAppliedEnv);
    },
    undoPreview: async (): Promise<
      BakSuccessEnvelope<"restore" | "undo", RestoreData>
    > =>
      structuredClone({
        ...restorePreviewEnv,
        command: "undo",
      }),
    undoApply: async (
      confirmToken,
    ): Promise<BakSuccessEnvelope<"restore" | "undo", RestoreData>> => {
      undoApplyCalls.push(confirmToken);
      return structuredClone(undoAppliedEnv);
    },
    doctor: async (): Promise<BakSuccessEnvelope<"doctor", DoctorData>> =>
      structuredClone(doctorEnv),
    setIncludeCredentials: async (
      enabled,
    ): Promise<BakSuccessEnvelope<"config", ConfigData>> => {
      setCredsCalls.push(enabled);
      return {
        schema_version: 1,
        ok: true,
        command: "config",
        data: { include_credentials: enabled },
        warnings: [],
        error: null,
      };
    },
    ...overrides?.client,
  };

  const statusBars: StatusBarPresentation[] = [];
  const output: string[] = [];
  const infos: string[] = [];
  const warnings: string[] = [];
  const errors: string[] = [];
  const modals: ModalSpec[] = [];
  const diffs: string[] = [];

  const harness: Harness = {
    controller: null as unknown as BakController,
    client,
    statusBars,
    output,
    outputShows: 0,
    infos,
    warnings,
    errors,
    modals,
    diffs,
    clearedDiffs: 0,
    diffCalls,
    listCalls,
    restoreApplyCalls,
    undoApplyCalls,
    setCredsCalls,
  };

  const host: BakControllerHost = {
    createClient: () => client,
    setStatusBar: (view) => {
      statusBars.push(view);
    },
    appendOutput: (line) => {
      output.push(line);
    },
    showOutput: () => {
      harness.outputShows += 1;
    },
    showInfo: (message) => {
      infos.push(message);
    },
    showWarning: (message) => {
      warnings.push(message);
    },
    showError: (message) => {
      errors.push(message);
    },
    confirmModal: async (modal) => {
      modals.push(modal);
      return overrides?.confirmModal ? overrides.confirmModal(modal) : true;
    },
    pickSnapshot: async (items, options) =>
      overrides?.pickSnapshot
        ? overrides.pickSnapshot(items, options)
        : items.find((i) => i.kind === "snapshot"),
    pickDoctorItem: async (items, options) =>
      overrides?.pickDoctorItem ? overrides.pickDoctorItem(items, options) : items[0],
    showDiffDocument: async (content) => {
      diffs.push(content);
      if (overrides?.showDiffDocument) {
        await overrides.showDiffDocument(content);
      }
    },
    clearDiffDocument: () => {
      harness.clearedDiffs += 1;
    },
    nowIso: () => "2026-12-26T00:00:00.000Z",
  };

  harness.controller = new BakController(host);
  return harness;
}

describe("BakController", () => {
  it("suppresses stale status responses and warns when credentials are enabled", async () => {
    const first = deferred<BakSuccessEnvelope<"status", StatusData>>();
    const second = deferred<BakSuccessEnvelope<"status", StatusData>>();
    const base = parseStatusEnvelope(loadJson("status.json"));
    let call = 0;

    const h = makeHarness({
      client: {
        status: () => {
          call += 1;
          return call === 1 ? first.promise : second.promise;
        },
      },
    });

    const p1 = h.controller.refreshStatus(true);
    const p2 = h.controller.refreshStatus(true);

    second.resolve({
      ...base,
      warnings: ["scheduler check warning"],
      data: {
        ...base.data,
        state: "degraded",
        security: {
          include_credentials: true,
          include_credentials_enabled_at: "2026-12-25T04:00:00Z",
          store_mode: "0700",
        },
      },
    });
    await p2;

    first.reject(new Error("superseded boom"));
    await p1;

    assert.equal(h.statusBars.length, 1);
    assert.equal(h.statusBars[0]?.text, "bak DEGRADED · CREDS ON (3 drifted)");
    assert.equal(h.warnings.length, 1);
    assert.equal(h.errors.length, 0);
    assert.equal(h.outputShows, 1);
    assert.ok(h.output.some((l) => l.includes("[warning] scheduler check warning")));
  });

  it("handles interactive status errors cleanly", async () => {
    const h = makeHarness({
      client: {
        status: async () => {
          throw new BakCliError({
            code: "BINARY_NOT_FOUND",
            message: "missing",
            retryable: false,
            hint: "install bak",
            exitCode: null,
          });
        },
      },
    });
    await h.controller.refreshStatus(true);
    assert.equal(h.statusBars[0]?.text, "bak missing");
    assert.equal(h.errors.length, 1);

    const hNonBak = makeHarness({
      client: {
        status: async () => {
          throw new Error("boom");
        },
      },
    });
    await hNonBak.controller.refreshStatus(false);
    assert.equal(hNonBak.statusBars[0]?.text, "bak error");
    assert.equal(hNonBak.errors.length, 0);
    assert.ok(hNonBak.output.some((l) => l.includes("unexpected extension error")));
  });

  it("runs snap flow and surfaces errors", async () => {
    const h = makeHarness();
    await h.controller.runSnapFlow();
    assert.equal(h.infos.length, 1);
    assert.match(h.infos[0]!, /created snapshot/);
    assert.equal(h.statusBars.length, 1);

    const hFail = makeHarness({
      client: {
        snap: async () => {
          throw new Error("fail");
        },
      },
    });
    await hFail.controller.runSnapFlow();
    assert.equal(hFail.errors.length, 1);
  });

  it("supports diff baseline picker, pagination, cancel, and clearDiff", async () => {
    const listEnv = parseListEnvelope(loadJson("list.json"));
    const page1 = structuredClone({
      ...listEnv,
      data: {
        limit: 25,
        next_cursor: "snap_20261225T030000Z_11223344",
        snapshots: [listEnv.data.snapshots[0]!],
      },
    });
    const page2 = structuredClone({
      ...listEnv,
      data: {
        limit: 25,
        next_cursor: null,
        snapshots: [listEnv.data.snapshots[1]!],
      },
    });

    let pickStep = 0;
    const h = makeHarness({
      client: {
        list: async (limit, cursor) => {
          h.listCalls.push([limit, cursor]);
          return cursor ? page2 : page1;
        },
      },
      pickSnapshot: async (items) => {
        pickStep += 1;
        assert.equal(items[0]?.kind, "latest");
        if (pickStep === 1) {
          const more = items.find((i) => i.kind === "load_more");
          assert.ok(more);
          return more;
        }
        return items.find(
          (i) =>
            i.kind === "snapshot" &&
            i.snapshotId === "snap_20261225T030000Z_11223344",
        );
      },
    });

    await h.controller.runDiffFlow();
    assert.deepEqual(h.listCalls, [
      [25, undefined],
      [25, "snap_20261225T030000Z_11223344"],
    ]);
    assert.deepEqual(h.diffCalls, [["snap_20261225T030000Z_11223344", "live"]]);
    assert.equal(h.diffs.length, 1);

    h.controller.clearDiff();
    assert.equal(h.clearedDiffs, 1);

    const hLatest = makeHarness({
      pickSnapshot: async (items) => items.find((i) => i.kind === "latest"),
    });
    await hLatest.controller.runDiffFlow();
    assert.deepEqual(hLatest.diffCalls, [[undefined, undefined]]);

    const hCancel = makeHarness({
      pickSnapshot: async () => undefined,
    });
    await hCancel.controller.runDiffFlow();
    assert.equal(hCancel.diffCalls.length, 0);
  });

  it("paginates restore picker, stops repeated cursors, and handles empty/cancel/missing token", async () => {
    const listEnv = parseListEnvelope(loadJson("list.json"));
    let pickStep = 0;
    const h = makeHarness({
      client: {
        list: async (limit, cursor) => {
          h.listCalls.push([limit, cursor]);
          return {
            ...listEnv,
            data: {
              limit: 25,
              // Repeat same cursor on page 2 to verify seenCursors loop guard.
              next_cursor: "snap_20261225T030000Z_11223344",
              snapshots: [listEnv.data.snapshots[cursor ? 1 : 0]!],
            },
          };
        },
      },
      pickSnapshot: async (items) => {
        pickStep += 1;
        if (pickStep === 1) {
          const more = items.find((i) => i.kind === "load_more");
          assert.ok(more);
          return more;
        }
        // Repeated cursor must NOT produce a load_more entry on page 2.
        assert.equal(items.some((i) => i.kind === "load_more"), false);
        return items.find(
          (i) =>
            i.kind === "snapshot" &&
            i.snapshotId === "snap_20261225T030000Z_11223344",
        );
      },
    });
    await h.controller.runRestoreFlow();
    assert.deepEqual(h.restoreApplyCalls, [
      ["snap_20261225T030000Z_11223344", "ctok_e5f6a7b8c9d01234"],
    ]);
    assert.equal(h.infos.length, 1);

    const hEmpty = makeHarness({
      client: {
        list: async () => ({
          ...listEnv,
          data: { limit: 25, next_cursor: null, snapshots: [] },
        }),
      },
    });
    await hEmpty.controller.runRestoreFlow();
    assert.deepEqual(hEmpty.infos, ["bak: no snapshots found."]);

    const hCancelled = makeHarness({
      confirmModal: async () => false,
    });
    await hCancelled.controller.runRestoreFlow();
    assert.equal(hCancelled.restoreApplyCalls.length, 0);
    assert.ok(hCancelled.output.some((l) => l.includes("cancelled by user")));

    const restorePreview = parseRestoreEnvelope(
      loadJson("restore-preview.json"),
      "restore",
    );
    const hMissingToken = makeHarness({
      client: {
        restorePreview: async () => ({
          ...restorePreview,
          data: { ...restorePreview.data, confirm_token: null },
        }),
      },
    });
    await hMissingToken.controller.runRestoreFlow();
    assert.equal(hMissingToken.errors.length, 1);
    assert.match(hMissingToken.errors[0]!, /INVALID_OUTPUT/);
  });

  it("blocks overlapping restore and undo via in-flight mutation lock and releases after error", async () => {
    const gate = deferred<boolean>();
    let firstModal = true;
    const h = makeHarness({
      confirmModal: async () => {
        if (firstModal) {
          firstModal = false;
          return gate.promise;
        }
        return true;
      },
    });

    const pRestore = h.controller.runRestoreFlow();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    await h.controller.runUndoFlow();
    await h.controller.runRestoreFlow();
    assert.equal(h.warnings.length, 2);
    assert.match(h.warnings[0]!, /already in progress/);

    gate.resolve(true);
    await pRestore;
    assert.equal(h.restoreApplyCalls.length, 1);

    // Lock must be released after completion.
    await h.controller.runUndoFlow();
    assert.equal(h.undoApplyCalls.length, 1);

    // Lock must also be released after failure.
    const hFail = makeHarness({
      client: {
        undoPreview: async () => {
          throw new Error("boom");
        },
      },
    });
    await hFail.controller.runUndoFlow();
    assert.equal(hFail.errors.length, 1);
    await hFail.controller.runUndoFlow();
    assert.equal(hFail.errors.length, 2);
  });

  it("runs doctor and toggleCredentials flows cleanly", async () => {
    const h = makeHarness();
    await h.controller.runDoctorFlow();
    assert.equal(h.outputShows, 2);
    assert.ok(h.output.some((l) => l.includes("Doctor healthy: true")));

    await h.controller.runToggleCredentialsFlow();
    assert.deepEqual(h.setCredsCalls, [true]);
    assert.equal(h.warnings.length, 1);

    const statusEnv = parseStatusEnvelope(loadJson("status.json"));
    const hDisable = makeHarness({
      client: {
        status: async () => ({
          ...statusEnv,
          data: {
            ...statusEnv.data,
            security: {
              include_credentials: true,
              include_credentials_enabled_at: "2026-12-25T04:00:00Z",
              store_mode: "0700",
            },
          },
        }),
      },
    });
    await hDisable.controller.runToggleCredentialsFlow();
    assert.deepEqual(hDisable.setCredsCalls, [false]);
    assert.equal(hDisable.infos.length, 1);

    const hCancel = makeHarness({
      confirmModal: async () => false,
    });
    await hCancel.controller.runToggleCredentialsFlow();
    assert.deepEqual(hCancel.setCredsCalls, []);
    assert.ok(hCancel.output.some((l) => l.includes("cancelled by user")));
  });

  it("reconciles status bar when setIncludeCredentials fails after write attempt", async () => {
    const statusEnv = parseStatusEnvelope(loadJson("status.json"));
    let statusCalls = 0;
    const h = makeHarness({
      client: {
        status: async () => {
          statusCalls += 1;
          if (statusCalls === 1) {
            return structuredClone(statusEnv);
          }
          // Simulate bak having enabled credentials despite unverified ack.
          return {
            ...structuredClone(statusEnv),
            data: {
              ...statusEnv.data,
              security: {
                include_credentials: true,
                include_credentials_enabled_at: "2026-12-26T00:00:00Z",
                store_mode: "0700",
              },
            },
          };
        },
        setIncludeCredentials: async () => {
          throw new BakCliError({
            code: "INVALID_OUTPUT",
            message: "bak config set echoed unexpected include_credentials value",
            retryable: false,
            hint: "verify state",
            exitCode: 0,
          });
        },
      },
    });
    await h.controller.runToggleCredentialsFlow();
    assert.equal(h.errors.length, 1);
    assert.equal(statusCalls, 2);
    assert.equal(h.statusBars.length, 1);
    assert.match(h.statusBars[0]!.text, /CREDS ON/);

    // When reconciliation status() also fails, status bar must become error/unknown.
    let failStatusCalls = 0;
    const hStatusFail = makeHarness({
      client: {
        status: async () => {
          failStatusCalls += 1;
          if (failStatusCalls === 1) {
            return structuredClone(statusEnv);
          }
          throw new BakCliError({
            code: "TIMEOUT",
            message: "timed out",
            retryable: true,
            hint: null,
            exitCode: null,
          });
        },
        setIncludeCredentials: async () => {
          throw new BakCliError({
            code: "INVALID_OUTPUT",
            message: "bad echo",
            retryable: false,
            hint: null,
            exitCode: 0,
          });
        },
      },
    });
    await hStatusFail.controller.runToggleCredentialsFlow();
    assert.equal(failStatusCalls, 2);
    assert.equal(hStatusFail.statusBars[0]?.text, "bak error");

    // Pre-write failure (initial status() fails) must not double-refresh.
    let preWriteCalls = 0;
    const hPreWrite = makeHarness({
      client: {
        status: async () => {
          preWriteCalls += 1;
          throw new BakCliError({
            code: "TIMEOUT",
            message: "timed out",
            retryable: true,
            hint: null,
            exitCode: null,
          });
        },
      },
    });
    await hPreWrite.controller.runToggleCredentialsFlow();
    assert.equal(preWriteCalls, 1);
    assert.equal(hPreWrite.statusBars.length, 0);
  });

  it("falls back to latest masked diff when snapshot list fails, while restore still fails", async () => {
    const listEnv = parseListEnvelope(loadJson("list.json"));
    const hDiffFallback = makeHarness({
      client: {
        list: async () => {
          throw new BakCliError({
            code: "TIMEOUT",
            message: "list timed out",
            retryable: true,
            hint: null,
            exitCode: null,
          });
        },
      },
    });
    await hDiffFallback.controller.runDiffFlow();
    assert.deepEqual(hDiffFallback.diffCalls, [[undefined, undefined]]);
    assert.equal(hDiffFallback.diffs.length, 1);
    assert.equal(hDiffFallback.errors.length, 0);
    assert.ok(hDiffFallback.warnings.some((w) => w.includes("snapshot list unavailable")));

    // Second-page failure keeps already-loaded snapshots selectable without load_more.
    let pickStep = 0;
    const hPage2Fail = makeHarness({
      client: {
        list: async (_limit, cursor) => {
          if (!cursor) {
            return {
              ...listEnv,
              data: {
                limit: 25,
                next_cursor: "snap_20261225T030000Z_11223344",
                snapshots: [listEnv.data.snapshots[0]!],
              },
            };
          }
          throw new BakCliError({
            code: "INVALID_OUTPUT",
            message: "bad page 2",
            retryable: false,
            hint: null,
            exitCode: 0,
          });
        },
      },
      pickSnapshot: async (items) => {
        pickStep += 1;
        if (pickStep === 1) {
          const more = items.find((i) => i.kind === "load_more");
          assert.ok(more);
          return more;
        }
        assert.equal(items.some((i) => i.kind === "load_more"), false);
        return items.find((i) => i.kind === "snapshot");
      },
    });
    await hPage2Fail.controller.runDiffFlow();
    assert.deepEqual(hPage2Fail.diffCalls, [["snap_20261225T041812Z_a1b2c3d4", "live"]]);
    assert.ok(hPage2Fail.warnings.some((w) => w.includes("could not load older snapshots")));

    // Restore flow must still surface list errors instead of silently guessing a snapshot.
    const hRestoreFail = makeHarness({
      client: {
        list: async () => {
          throw new BakCliError({
            code: "TIMEOUT",
            message: "list timed out",
            retryable: true,
            hint: null,
            exitCode: null,
          });
        },
      },
    });
    await hRestoreFail.controller.runRestoreFlow();
    assert.equal(hRestoreFail.errors.length, 1);
    assert.match(hRestoreFail.errors[0]!, /TIMEOUT/);
  });
});
