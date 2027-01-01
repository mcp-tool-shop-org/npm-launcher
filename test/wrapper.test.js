"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { verifyWrapper } = require("../.github/verify-wrapper");

test("the workflow emits a checked wrapper directory for the next steps", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wrapper-check-"));
  t.after(() => fs.rmSync(dir, { force: true, recursive: true }));
  const output = path.join(dir, "outputs");
  const pkg = require("../examples/sovereignty/package.json");
  execFileSync(process.execPath, [require.resolve("../.github/verify-wrapper")], {
    env: { ...process.env, TOOL: "sovereignty", VERSION: pkg.version, GITHUB_OUTPUT: output },
  });
  assert.equal(fs.readFileSync(output, "utf8"), "directory=examples/sovereignty\n");
});

test("invalid dispatch values and stale versions fail before packing", () => {
  const root = fs.realpathSync(process.cwd());
  for (const tool of [undefined, "", "two words", "nested/tool", "tool\n"]) {
    assert.throws(() => verifyWrapper(root, tool, "1.0.0"), /wrapper name/);
  }
  for (const version of [undefined, "latest", "01.2.3", "1.2.3-alpha..2", "1.2.3-01", "1.0.0+a..b", "1.0.0\n"]) {
    assert.throws(() => verifyWrapper(root, "sovereignty", version), /wrapper version/);
  }
  assert.throws(() => verifyWrapper(root, "sovereignty", "0.0.0"), /mismatch/);
});
