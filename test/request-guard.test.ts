import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LatestRequestGuard } from "../src/request-guard";

describe("LatestRequestGuard", () => {
  it("accepts only the most recently started request when responses arrive out of order", async () => {
    const guard = new LatestRequestGuard();
    const applied: string[] = [];

    let resolveFirst!: (value: string) => void;
    let resolveSecond!: (value: string) => void;

    const first = new Promise<string>((resolve) => {
      resolveFirst = resolve;
    });
    const second = new Promise<string>((resolve) => {
      resolveSecond = resolve;
    });

    const run = async (id: number, promise: Promise<string>): Promise<void> => {
      const value = await promise;
      if (guard.isLatest(id)) {
        applied.push(value);
      }
    };

    const firstId = guard.next();
    const firstTask = run(firstId, first);

    const secondId = guard.next();
    const secondTask = run(secondId, second);

    assert.equal(guard.isLatest(firstId), false);
    assert.equal(guard.isLatest(secondId), true);

    resolveSecond("new-state");
    await secondTask;

    resolveFirst("stale-state");
    await firstTask;

    assert.deepEqual(applied, ["new-state"]);
  });

  it("assigns strictly increasing ids and rejects superseded failures", () => {
    const guard = new LatestRequestGuard();
    const id1 = guard.next();
    const id2 = guard.next();
    const id3 = guard.next();

    assert.ok(id1 < id2 && id2 < id3);
    assert.equal(guard.isLatest(id1), false);
    assert.equal(guard.isLatest(id2), false);
    assert.equal(guard.isLatest(id3), true);
  });
});
