"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");
const { verifyWrapper } = require("../.github/verify-wrapper");

const REPO_ROOT = path.resolve(__dirname, "..");
const CLI_PATH = path.join(REPO_ROOT, "bin", "mcptoolshop-launch.js");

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

test("example wrapper verify scripts do not swallow errors and validate config offline", (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "wrapper-verify-"));
  t.after(() => fs.rmSync(tmp, { force: true, recursive: true }));

  const fakeNodeModules = path.join(tmp, "node_modules");
  const shimBinDir = path.join(fakeNodeModules, "@mcptoolshop", "npm-launcher", "bin");
  fs.mkdirSync(shimBinDir, { recursive: true });
  fs.writeFileSync(
    path.join(shimBinDir, "mcptoolshop-launch.js"),
    `require(${JSON.stringify(CLI_PATH)});\n`,
  );

  const emptyNodeModules = path.join(tmp, "empty_modules");
  fs.mkdirSync(emptyNodeModules, { recursive: true });

  const tmpCache = path.join(tmp, "cache");
  fs.mkdirSync(tmpCache, { recursive: true });

  for (const tool of ["sovereignty", "xrpl-camp", "xrpl-lab"]) {
    const wrapperDir = path.join(REPO_ROOT, "examples", tool);
    const pkg = JSON.parse(fs.readFileSync(path.join(wrapperDir, "package.json"), "utf8"));
    const verifyCmd = pkg.scripts?.verify;

    assert.equal(typeof verifyCmd, "string", `${tool} must define scripts.verify`);
    assert.doesNotMatch(verifyCmd, /\|\|\s*true\b|\|\|\s*exit\s+0\b|;\s*true\b/);
    assert.equal(verifyCmd, `node ./bin/${tool}.js --print-cache-path`);

    const parts = verifyCmd.split(/\s+/);
    const ok = spawnSync(process.execPath, parts.slice(1), {
      cwd: wrapperDir,
      env: {
        ...process.env,
        NODE_PATH: fakeNodeModules,
        LOCALAPPDATA: tmpCache,
        XDG_CACHE_HOME: tmpCache,
      },
      encoding: "utf8",
    });
    assert.equal(ok.status, 0, `${tool} verify failed: ${ok.stdout}${ok.stderr}`);
    assert.ok(
      ok.stdout.includes(path.join(tmpCache, "mcptoolshop", tool)),
      `${tool} verify output did not include cache path: ${ok.stdout}`,
    );

    const missingDep = spawnSync(process.execPath, parts.slice(1), {
      cwd: wrapperDir,
      env: {
        ...process.env,
        NODE_PATH: emptyNodeModules,
        LOCALAPPDATA: tmpCache,
        XDG_CACHE_HOME: tmpCache,
      },
      encoding: "utf8",
    });
    assert.notEqual(
      missingDep.status,
      0,
      `${tool} verify must exit non-zero when launcher dependency is missing`,
    );
  }
});
