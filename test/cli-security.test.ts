import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  BakClient,
  DEFAULT_BINARY_PATH,
  resolveBinaryPath,
  type ExecFileError,
  type ExecFileFn,
  type ExecFileOptions,
} from "../src/cli";
import { BakCliError } from "../src/types";

const ROOT_DIR = path.resolve(__dirname, "../..");
const FIXTURES_DIR = path.join(ROOT_DIR, "test/fixtures");

function loadFixtureText(name: string): string {
  return readFileSync(path.join(FIXTURES_DIR, name), "utf8");
}

interface RecordedCall {
  file: string;
  args: readonly string[];
  options: ExecFileOptions;
}

function makeStubExec(
  response: {
    stdout?: string;
    stderr?: string;
    error?: ExecFileError | null;
  },
): { execFileFn: ExecFileFn; calls: RecordedCall[] } {
  const calls: RecordedCall[] = [];
  const execFileFn: ExecFileFn = (file, args, options, callback) => {
    calls.push({ file, args: [...args], options });
    callback(
      response.error ?? null,
      response.stdout ?? "",
      response.stderr ?? "",
    );
  };
  return { execFileFn, calls };
}

describe("BakClient shell-free execution & argument safety", () => {
  it("invokes execFile with shell: false and exact argv for status/snap/list/diff/doctor/config", async () => {
    const statusStub = makeStubExec({ stdout: loadFixtureText("status.json") });
    await new BakClient({
      binaryPath: "/custom/path with spaces/bak",
      execFileFn: statusStub.execFileFn,
    }).status();
    assert.equal(statusStub.calls.length, 1);
    assert.equal(statusStub.calls[0]?.file, "/custom/path with spaces/bak");
    assert.deepEqual(statusStub.calls[0]?.args, ["status", "--json"]);
    assert.equal(statusStub.calls[0]?.options.shell, false);
    assert.equal(statusStub.calls[0]?.options.windowsHide, true);

    const snapStub = makeStubExec({ stdout: loadFixtureText("snap.json") });
    await new BakClient({ binaryPath: "bak", execFileFn: snapStub.execFileFn }).snap();
    assert.deepEqual(snapStub.calls[0]?.args, ["snap", "--if-changed", "--json"]);
    assert.equal(snapStub.calls[0]?.options.shell, false);

    const listStub = makeStubExec({ stdout: loadFixtureText("list.json") });
    await new BakClient({ binaryPath: "bak", execFileFn: listStub.execFileFn }).list(25);
    assert.deepEqual(listStub.calls[0]?.args, ["list", "--limit", "25", "--json"]);
    assert.equal(listStub.calls[0]?.options.shell, false);

    const listCursorStub = makeStubExec({ stdout: loadFixtureText("list.json") });
    await new BakClient({ binaryPath: "bak", execFileFn: listCursorStub.execFileFn }).list(
      25,
      "snap_20261225T030000Z_11223344",
    );
    assert.deepEqual(listCursorStub.calls[0]?.args, [
      "list",
      "--limit",
      "25",
      "--cursor",
      "snap_20261225T030000Z_11223344",
      "--json",
    ]);
    await new BakClient({ binaryPath: "bak", execFileFn: listCursorStub.execFileFn }).list(
      25,
      "cur_20261225T030000Z_11223344",
    );
    assert.deepEqual(listCursorStub.calls[1]?.args, [
      "list",
      "--limit",
      "25",
      "--cursor",
      "cur_20261225T030000Z_11223344",
      "--json",
    ]);

    const diffStub = makeStubExec({ stdout: loadFixtureText("diff.json") });
    await new BakClient({ binaryPath: "bak", execFileFn: diffStub.execFileFn }).diff();
    assert.deepEqual(diffStub.calls[0]?.args, ["diff", "--json"]);
    assert.equal(diffStub.calls[0]?.args.includes("--show-secrets"), false);
    assert.equal(diffStub.calls[0]?.options.shell, false);

    const doctorStub = makeStubExec({ stdout: loadFixtureText("doctor.json") });
    await new BakClient({ binaryPath: "bak", execFileFn: doctorStub.execFileFn }).doctor();
    assert.deepEqual(doctorStub.calls[0]?.args, ["doctor", "--json"]);

    const cfgStub = makeStubExec({
      stdout: JSON.stringify({
        schema_version: 1,
        ok: true,
        command: "config",
        data: {
          action: "set",
          include_credentials: true,
          include_credentials_enabled_at: "2026-12-25T04:00:00Z",
          debounce_seconds: 30,
          volatile_debounce_seconds: 900,
          symlink_policy: "preserve-safe",
          key: "include_credentials",
          value: "true",
        },
        warnings: [],
        error: null,
      }),
    });
    await new BakClient({
      binaryPath: "bak",
      execFileFn: cfgStub.execFileFn,
    }).setIncludeCredentials(true);
    assert.deepEqual(cfgStub.calls[0]?.args, [
      "config",
      "set",
      "include_credentials",
      "true",
      "--json",
    ]);
    assert.equal(cfgStub.calls[0]?.options.shell, false);

    const cfgMismatchStub = makeStubExec({
      stdout: JSON.stringify({
        schema_version: 1,
        ok: true,
        command: "config",
        data: { action: "set", include_credentials: false },
        warnings: [],
        error: null,
      }),
    });
    await assert.rejects(
      () =>
        new BakClient({
          binaryPath: "bak",
          execFileFn: cfgMismatchStub.execFileFn,
        }).setIncludeCredentials(true),
      (err: unknown) => {
        assert.ok(err instanceof BakCliError);
        assert.equal(err.code, "INVALID_OUTPUT");
        assert.match(err.message, /unexpected include_credentials/);
        return true;
      },
    );

    const cfgMissingBoolStub = makeStubExec({
      stdout: JSON.stringify({
        schema_version: 1,
        ok: true,
        command: "config",
        data: { key: "include_credentials", value: "true" },
        warnings: [],
        error: null,
      }),
    });
    await assert.rejects(
      () =>
        new BakClient({
          binaryPath: "bak",
          execFileFn: cfgMissingBoolStub.execFileFn,
        }).setIncludeCredentials(true),
      (err: unknown) => {
        assert.ok(err instanceof BakCliError);
        assert.equal(err.code, "INVALID_OUTPUT");
        return true;
      },
    );
  });

  it("clamps list limit within 1..200 and falls back for non-finite values", async () => {
    const stub = makeStubExec({ stdout: loadFixtureText("list.json") });
    const client = new BakClient({ binaryPath: "bak", execFileFn: stub.execFileFn });
    await client.list(999);
    await client.list(0);
    await client.list(Number.NaN);
    await client.list(Number.POSITIVE_INFINITY);
    await client.list(Number.NEGATIVE_INFINITY);
    assert.deepEqual(
      stub.calls.map((c) => c.args),
      [
        ["list", "--limit", "200", "--json"],
        ["list", "--limit", "1", "--json"],
        ["list", "--limit", "25", "--json"],
        ["list", "--limit", "25", "--json"],
        ["list", "--limit", "25", "--json"],
      ],
    );
  });

  it("validates two-phase restore and undo args and rejects flag injection", async () => {
    const previewStub = makeStubExec({
      stdout: loadFixtureText("restore-preview.json"),
    });
    await new BakClient({
      binaryPath: "bak",
      execFileFn: previewStub.execFileFn,
    }).restorePreview("snap_20261225T030000Z_11223344");
    assert.deepEqual(previewStub.calls[0]?.args, [
      "restore",
      "snap_20261225T030000Z_11223344",
      "--dry-run",
      "--json",
    ]);

    const applyStub = makeStubExec({ stdout: loadFixtureText("restore.json") });
    await new BakClient({
      binaryPath: "bak",
      execFileFn: applyStub.execFileFn,
    }).restoreApply(
      "snap_20261225T030000Z_11223344",
      "ctok_e5f6a7b8c9d01234",
    );
    assert.deepEqual(applyStub.calls[0]?.args, [
      "restore",
      "snap_20261225T030000Z_11223344",
      "--confirm-token",
      "ctok_e5f6a7b8c9d01234",
      "--json",
    ]);

    const undoStub = makeStubExec({ stdout: loadFixtureText("undo.json") });
    await new BakClient({
      binaryPath: "bak",
      execFileFn: undoStub.execFileFn,
    }).undoApply("ctok_e5f6a7b8c9d01234");
    assert.deepEqual(undoStub.calls[0]?.args, [
      "undo",
      "--confirm-token",
      "ctok_e5f6a7b8c9d01234",
      "--json",
    ]);

    const neverCalled = makeStubExec({ stdout: "{}" });
    const client = new BakClient({
      binaryPath: "bak",
      execFileFn: neverCalled.execFileFn,
    });
    assert.throws(
      () => client.restorePreview("--show-secrets"),
      BakCliError,
    );
    assert.throws(
      () =>
        client.restoreApply(
          "snap_20261225T030000Z_11223344",
          "bad-token;rm -rf /",
        ),
      BakCliError,
    );
    assert.throws(() => client.diff("--show-secrets"), BakCliError);
    assert.throws(() => client.list(25, "--show-secrets"), BakCliError);
    assert.equal(neverCalled.calls.length, 0);
  });

  it("maps structured error envelopes, ENOENT, malformed JSON, and abnormal exits", async () => {
    const errExit = Object.assign(new Error("exit 3"), { code: 3 });
    const driftStub = makeStubExec({
      stdout: loadFixtureText("envelope.json"),
      error: errExit,
    });
    await assert.rejects(
      () =>
        new BakClient({
          binaryPath: "bak",
          execFileFn: driftStub.execFileFn,
        }).undoApply("ctok_e5f6a7b8c9d01234"),
      (err: unknown) => {
        assert.ok(err instanceof BakCliError);
        assert.equal(err.code, "DRIFT_CONFLICT");
        assert.equal(err.exitCode, 3);
        assert.equal(err.retryable, true);
        return true;
      },
    );

    const enoent = Object.assign(new Error("spawn ENOENT"), { code: "ENOENT" });
    const missingStub = makeStubExec({ error: enoent });
    await assert.rejects(
      () =>
        new BakClient({
          binaryPath: "bak",
          execFileFn: missingStub.execFileFn,
        }).status(),
      (err: unknown) => {
        assert.ok(err instanceof BakCliError);
        assert.equal(err.code, "BINARY_NOT_FOUND");
        return true;
      },
    );

    const malformedStub = makeStubExec({ stdout: "not json" });
    await assert.rejects(
      () =>
        new BakClient({
          binaryPath: "bak",
          execFileFn: malformedStub.execFileFn,
        }).status(),
      (err: unknown) => {
        assert.ok(err instanceof BakCliError);
        assert.equal(err.code, "INVALID_OUTPUT");
        return true;
      },
    );

    const emptyStub = makeStubExec({ stdout: "   " });
    await assert.rejects(
      () =>
        new BakClient({
          binaryPath: "bak",
          execFileFn: emptyStub.execFileFn,
        }).status(),
      (err: unknown) => {
        assert.ok(err instanceof BakCliError);
        assert.equal(err.code, "INVALID_OUTPUT");
        return true;
      },
    );

    const weirdExit = Object.assign(new Error("exit 1"), { code: 1 });
    const mismatchStub = makeStubExec({
      stdout: loadFixtureText("status.json"),
      error: weirdExit,
    });
    await assert.rejects(
      () =>
        new BakClient({
          binaryPath: "bak",
          execFileFn: mismatchStub.execFileFn,
        }).status(),
      (err: unknown) => {
        assert.ok(err instanceof BakCliError);
        assert.equal(err.code, "EXEC_FAILED");
        assert.equal(err.exitCode, 1);
        return true;
      },
    );

    const etimedout = Object.assign(new Error("timed out"), { code: "ETIMEDOUT" });
    const timeoutStub = makeStubExec({ error: etimedout, stdout: "{\"partial\":" });
    await assert.rejects(
      () =>
        new BakClient({
          binaryPath: "bak",
          timeoutMs: 1234,
          execFileFn: timeoutStub.execFileFn,
        }).status(),
      (err: unknown) => {
        assert.ok(err instanceof BakCliError);
        assert.equal(err.code, "TIMEOUT");
        assert.equal(err.retryable, true);
        assert.match(err.message, /1234 ms/);
        return true;
      },
    );

    const killed = Object.assign(new Error("killed"), { killed: true, signal: "SIGTERM" });
    const killedStub = makeStubExec({ error: killed, stdout: "{\"partial\":" });
    await assert.rejects(
      () =>
        new BakClient({
          binaryPath: "bak",
          execFileFn: killedStub.execFileFn,
        }).status(),
      (err: unknown) => {
        assert.ok(err instanceof BakCliError);
        assert.equal(err.code, "TIMEOUT");
        assert.equal(err.retryable, true);
        return true;
      },
    );

    const maxBufferErr = Object.assign(new Error("maxBuffer length exceeded"), {
      code: "ERR_CHILD_PROCESS_STDIO_MAXBUFFER",
      killed: true,
    });
    const maxBufferStub = makeStubExec({
      error: maxBufferErr,
      stdout: "{\"schema_version\":1,\"truncated\":",
    });
    await assert.rejects(
      () =>
        new BakClient({
          binaryPath: "bak",
          maxBufferBytes: 4096,
          execFileFn: maxBufferStub.execFileFn,
        }).diff(),
      (err: unknown) => {
        assert.ok(err instanceof BakCliError);
        assert.equal(err.code, "OUTPUT_TOO_LARGE");
        assert.equal(err.retryable, false);
        assert.match(err.message, /4096-byte/);
        return true;
      },
    );

    for (const permCode of ["EACCES", "EPERM"] as const) {
      const permErr = Object.assign(new Error(`spawn ${permCode}`), {
        code: permCode,
      });
      const permStub = makeStubExec({ error: permErr });
      await assert.rejects(
        () =>
          new BakClient({
            binaryPath: "/usr/local/bin/bak",
            execFileFn: permStub.execFileFn,
          }).status(),
        (err: unknown) => {
          assert.ok(err instanceof BakCliError);
          assert.equal(err.code, "EXEC_FAILED");
          assert.equal(err.retryable, false);
          assert.match(err.message, /permission denied/i);
          return true;
        },
      );
    }

    const externalSignal = Object.assign(new Error("killed externally"), {
      killed: false,
      signal: "SIGTERM",
      code: null,
    });
    const signalStub = makeStubExec({ error: externalSignal });
    await assert.rejects(
      () =>
        new BakClient({
          binaryPath: "bak",
          execFileFn: signalStub.execFileFn,
        }).status(),
      (err: unknown) => {
        assert.ok(err instanceof BakCliError);
        assert.equal(err.code, "EXEC_FAILED");
        assert.equal(err.retryable, false);
        assert.match(err.message, /signal SIGTERM/);
        return true;
      },
    );
  });
});

describe("Workspace settings & manifest security invariants", () => {
  it("ignores workspace and workspace-folder overrides for bak.binaryPath", () => {
    const resolved = resolveBinaryPath({
      inspect<T>() {
        return {
          defaultValue: "bak" as T,
          workspaceValue: "/tmp/attacker/fake-bak" as T,
          workspaceFolderValue: "/repo/.bin/evil-bak" as T,
        };
      },
    });
    assert.equal(resolved, DEFAULT_BINARY_PATH);

    const globalResolved = resolveBinaryPath({
      inspect<T>() {
        return {
          defaultValue: "bak" as T,
          globalValue: "/usr/local/bin/bak" as T,
          workspaceValue: "/tmp/attacker/fake-bak" as T,
        };
      },
    });
    assert.equal(globalResolved, "/usr/local/bin/bak");

    const rejectedReasons: string[] = [];
    const nulRejected = resolveBinaryPath(
      {
        inspect<T>() {
          return {
            globalValue: "/secret/user/bak\0evil" as T,
          };
        },
      },
      { onRejected: (reason) => rejectedReasons.push(reason) },
    );
    assert.equal(nulRejected, DEFAULT_BINARY_PATH);
    assert.deepEqual(rejectedReasons, ["contains NUL byte"]);
    assert.equal(rejectedReasons[0]?.includes("/secret/user"), false);

    const relativeReasons: string[] = [];
    for (const relativePath of ["./bak", "../evil/bak", "dir\\bak", "sub/bak"]) {
      const rejected = resolveBinaryPath(
        {
          inspect<T>() {
            return {
              globalValue: relativePath as T,
            };
          },
        },
        { onRejected: (reason) => relativeReasons.push(reason) },
      );
      assert.equal(rejected, DEFAULT_BINARY_PATH, `expected reject for ${relativePath}`);
    }
    assert.deepEqual(relativeReasons, [
      "relative path with separator",
      "relative path with separator",
      "relative path with separator",
      "relative path with separator",
    ]);

    const emptyReasons: string[] = [];
    assert.equal(
      resolveBinaryPath(
        { inspect<T>() { return { globalValue: "   " as T }; } },
        { onRejected: (reason) => emptyReasons.push(reason) },
      ),
      DEFAULT_BINARY_PATH,
    );
    assert.deepEqual(emptyReasons, ["empty value"]);

    const nonStringReasons: string[] = [];
    assert.equal(
      resolveBinaryPath(
        { inspect<T>() { return { globalValue: 42 as T }; } },
        { onRejected: (reason) => nonStringReasons.push(reason) },
      ),
      DEFAULT_BINARY_PATH,
    );
    assert.deepEqual(nonStringReasons, ["must be a string"]);

    const bareCommand = resolveBinaryPath({
      inspect<T>() {
        return {
          globalValue: "bak" as T,
        };
      },
    });
    assert.equal(bareCommand, "bak");
  });

  it("package.json declares zero credential or passphrase settings and machine-scopes binaryPath", () => {
    const pkg = JSON.parse(
      readFileSync(path.join(ROOT_DIR, "package.json"), "utf8"),
    ) as {
      publisher: string;
      license: string;
      capabilities?: { untrustedWorkspaces?: { supported?: boolean } };
      contributes: {
        commands: Array<{ command: string }>;
        configuration: {
          properties: Record<string, { scope?: string }>;
        };
      };
    };

    assert.equal(pkg.publisher, "danielxxomg");
    assert.equal(pkg.license, "MIT");
    assert.equal(pkg.capabilities?.untrustedWorkspaces?.supported, true);

    const props = pkg.contributes.configuration.properties;
    assert.deepEqual(Object.keys(props), ["bak.binaryPath"]);
    assert.equal(props["bak.binaryPath"]?.scope, "machine");

    const forbiddenPattern = /credential|passphrase|secret|recipient|token/i;
    for (const key of Object.keys(props)) {
      assert.equal(
        forbiddenPattern.test(key),
        false,
        `forbidden configuration property declared: ${key}`,
      );
    }

    const commandIds = pkg.contributes.commands.map((c) => c.command).sort();
    assert.deepEqual(commandIds, [
      "bak.diff",
      "bak.doctor",
      "bak.restore",
      "bak.snap",
      "bak.status",
      "bak.toggleCredentials",
      "bak.undo",
    ]);
  });

  it("source files never use shell execution, --show-secrets, or workspace credential settings", () => {
    const srcDir = path.join(ROOT_DIR, "src");
    const files = readdirSync(srcDir).filter((f) => f.endsWith(".ts"));
    assert.ok(files.length >= 4);

    for (const file of files) {
      const raw = readFileSync(path.join(srcDir, file), "utf8");
      const content = raw
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/^\s*\/\/.*$/gm, "");
      assert.equal(/\bexecSync\s*\(/.test(content), false, `${file}: execSync`);
      assert.equal(/\bexec\s*\(/.test(content), false, `${file}: exec`);
      assert.equal(/\bspawn\s*\(/.test(content), false, `${file}: spawn`);
      assert.equal(/shell\s*:\s*true/.test(content), false, `${file}: shell: true`);
      assert.equal(content.includes("--show-secrets"), false, `${file}: --show-secrets`);
      assert.equal(
        /\.(?:get|inspect)\s*(?:<[^>]*>)?\s*\(\s*["'](?:bak\.)?(?:include[_-]?[cC]redentials|passphrase|secret|recipient)/.test(
          content,
        ),
        false,
        `${file}: reads forbidden VS Code setting`,
      );
      assert.equal(
        /passphrase/i.test(content),
        false,
        `${file}: references passphrase`,
      );
    }
  });
});
