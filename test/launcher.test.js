"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");
const { execFileSync } = require("child_process");
const { test } = require("node:test");
const assert = require("node:assert/strict");

const { parseChecksumsTxt, verifySha256, sha256File } = require("../src/verify");
const { resolveTarget, SUPPORTED } = require("../src/platform");
const { toolCacheDir, ensureDir, defaultCacheDir } = require("../src/cache");
const { acquireLock } = require("../src/lock");

const CLI_PATH = path.join(__dirname, "..", "bin", "mcptoolshop-launch.js");
const pkg = require("../package.json");

// -- CLI flag tests --

test("--version prints version and exits 0", () => {
  const out = execFileSync(process.execPath, [CLI_PATH, "--version"], {
    encoding: "utf8",
  });
  assert.match(out.trim(), new RegExp(`^mcptoolshop-launch ${pkg.version.replace(/\./g, "\\.")}$`));
});

test("-V prints version and exits 0", () => {
  const out = execFileSync(process.execPath, [CLI_PATH, "-V"], {
    encoding: "utf8",
  });
  assert.match(out.trim(), /^mcptoolshop-launch \d+\.\d+\.\d+$/);
});

test("--help prints usage and exits 0", () => {
  const out = execFileSync(process.execPath, [CLI_PATH, "--help"], {
    encoding: "utf8",
  });
  assert.ok(out.includes("USAGE"));
  assert.ok(out.includes("--version"));
  assert.ok(out.includes("--print-cache-path"));
  assert.ok(out.includes("MCPTOOLSHOP_LAUNCH_CONFIG"));
});

test("-h prints usage and exits 0", () => {
  const out = execFileSync(process.execPath, [CLI_PATH, "-h"], {
    encoding: "utf8",
  });
  assert.ok(out.includes("USAGE"));
});

// -- Unit tests for verify.js --

test("parseChecksumsTxt parses GNU coreutils format", () => {
  const hash1 = "a".repeat(64);
  const hash2 = "b".repeat(64);
  const input = Buffer.from(
    `${hash1}  myfile-1.0-linux-x64\n` +
    `${hash2}  other-file.exe\n`
  );
  const map = parseChecksumsTxt(input);
  assert.equal(map.size, 2);
  assert.equal(map.get("myfile-1.0-linux-x64"), hash1);
  assert.equal(map.get("other-file.exe"), hash2);
});

test("parseChecksumsTxt ignores blank lines and non-matching lines", () => {
  const input = Buffer.from("\n\n# comment\nnotahash  file\n\n");
  const map = parseChecksumsTxt(input);
  assert.equal(map.size, 0);
});

test("verifySha256 passes on matching hash", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "launcher-test-"));
  const filePath = path.join(tmpDir, "testfile");
  fs.writeFileSync(filePath, "hello world");
  const hash = crypto.createHash("sha256").update("hello world").digest("hex");
  verifySha256(filePath, hash); // should not throw
  fs.rmSync(tmpDir, { recursive: true });
});

test("verifySha256 throws on mismatched hash", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "launcher-test-"));
  const filePath = path.join(tmpDir, "testfile");
  fs.writeFileSync(filePath, "hello world");
  assert.throws(
    () => verifySha256(filePath, "0".repeat(64)),
    /SHA256 mismatch/
  );
  fs.rmSync(tmpDir, { recursive: true });
});

test("sha256File computes correct digest", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "launcher-test-"));
  const filePath = path.join(tmpDir, "testfile");
  fs.writeFileSync(filePath, "test content");
  const expected = crypto.createHash("sha256").update("test content").digest("hex");
  assert.equal(sha256File(filePath), expected);
  fs.rmSync(tmpDir, { recursive: true });
});

// -- Unit tests for platform.js --

test("resolveTarget returns a valid target for current platform", () => {
  const key = `${process.platform}-${process.arch}`;
  if (SUPPORTED[key]) {
    const target = resolveTarget();
    assert.ok(target.os);
    assert.ok(target.arch);
    assert.ok(typeof target.ext === "string");
  }
});

test("SUPPORTED contains exactly 4 platform entries", () => {
  assert.equal(Object.keys(SUPPORTED).length, 4);
});

// -- Unit tests for cache.js --

test("toolCacheDir returns nested path", () => {
  const dir = toolCacheDir("mytool", "1.0.0");
  assert.ok(dir.includes("mcptoolshop"));
  assert.ok(dir.includes("mytool"));
  assert.ok(dir.includes("1.0.0"));
});

test("ensureDir creates nested directories", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "launcher-test-"));
  const deep = path.join(tmpDir, "a", "b", "c");
  ensureDir(deep);
  assert.ok(fs.existsSync(deep));
  fs.rmSync(tmpDir, { recursive: true });
});

test("defaultCacheDir returns a string", () => {
  assert.ok(typeof defaultCacheDir() === "string");
});

// -- Unit tests for lock.js --

test("acquireLock creates and releases lock file", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "launcher-test-"));
  const release = await acquireLock(tmpDir, "test-asset");
  const lockPath = path.join(tmpDir, ".test-asset.lock");
  assert.ok(fs.existsSync(lockPath));
  release();
  assert.ok(!fs.existsSync(lockPath));
  fs.rmSync(tmpDir, { recursive: true });
});

test("acquireLock waits for existing lock then acquires", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "launcher-test-"));
  const lockPath = path.join(tmpDir, ".test-asset.lock");

  // Create a lock that will be released after 600ms
  fs.writeFileSync(lockPath, "fake-pid");

  const start = Date.now();
  // Release the lock after 600ms
  setTimeout(() => { try { fs.unlinkSync(lockPath); } catch {} }, 600);

  const release = await acquireLock(tmpDir, "test-asset");
  const elapsed = Date.now() - start;
  assert.ok(elapsed >= 500, `Should have waited at least 500ms, waited ${elapsed}ms`);
  release();
  fs.rmSync(tmpDir, { recursive: true });
});

// -- Integration test: full download → verify → run flow with local HTTP server --

test("full launcher flow with local HTTP server", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "launcher-integration-"));
  const cacheDir = path.join(tmpDir, "cache");
  fs.mkdirSync(cacheDir, { recursive: true });

  // Create a fake "binary" — a small script
  const fakeBinary = process.platform === "win32"
    ? "@echo off\necho launcher-test-ok"
    : "#!/bin/sh\necho launcher-test-ok";
  const fakeBinaryBuf = Buffer.from(fakeBinary);
  const fakeSha = crypto.createHash("sha256").update(fakeBinaryBuf).digest("hex");

  const assetFileName = "testcli-1.0.0-win-x64.exe";
  const checksumsContent = `${fakeSha}  ${assetFileName}\n`;

  // Start local HTTP server
  const server = http.createServer((req, res) => {
    if (req.url?.includes("checksums-1.0.0.txt")) {
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end(checksumsContent);
    } else if (req.url?.includes(assetFileName)) {
      res.writeHead(200, { "Content-Type": "application/octet-stream" });
      res.end(fakeBinaryBuf);
    } else {
      res.writeHead(404);
      res.end("Not found");
    }
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;

  try {
    // Test checksums download + parse
    const checksumsUrl = `http://127.0.0.1:${port}/checksums-1.0.0.txt`;
    // get() uses https — fetch via http directly for local integration test
    const httpGet = (url) => new Promise((resolve, reject) => {
      http.get(url, (res) => {
        const chunks = [];
        res.on("data", (d) => chunks.push(d));
        res.on("end", () => resolve({ status: res.statusCode, body: Buffer.concat(chunks) }));
        res.on("error", reject);
      }).on("error", reject);
    });

    const checksumsRes = await httpGet(checksumsUrl);
    assert.equal(checksumsRes.status, 200);

    const checksums = parseChecksumsTxt(checksumsRes.body);
    assert.equal(checksums.get(assetFileName), fakeSha);

    // Download binary via HTTP
    const binaryUrl = `http://127.0.0.1:${port}/${assetFileName}`;
    const binaryRes = await httpGet(binaryUrl);
    assert.equal(binaryRes.status, 200);

    const binPath = path.join(cacheDir, assetFileName);
    fs.writeFileSync(binPath, binaryRes.body);

    // Verify checksum
    verifySha256(binPath, fakeSha);

    // Verify file content
    assert.ok(fs.existsSync(binPath));
    assert.equal(fs.readFileSync(binPath).toString(), fakeBinary);
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true });
  }
});

// -- #6: through a wrapper, --version and --help reach the tool --

// A cached "tool" that is node itself: whatever node prints for a flag is
// proof the flag reached the tool rather than the launcher. Seeded once for
// the whole suite, as a hardlink where the filesystem allows one (Argon F2).
let seeded = null;
function seedCachedTool() {
  if (seeded) return seeded;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "launcher-passthrough-"));
  // Not after(): called inside a test, that would scope the cleanup to the
  // first test that seeds, and the rest would find the tool gone.
  process.on("exit", () => fs.rmSync(tmp, { recursive: true, force: true }));
  const target = resolveTarget();
  const dir = path.join(tmp, "mcptoolshop", "passthru", "9.9.9");
  fs.mkdirSync(dir, { recursive: true });
  const bin = path.join(dir, `passthru-9.9.9-${target.os}-${target.arch}${target.ext}`);
  try {
    fs.linkSync(process.execPath, bin);
  } catch {
    fs.copyFileSync(process.execPath, bin);
    if (process.platform !== "win32") fs.chmodSync(bin, 0o755);
  }
  seeded = {
    ...process.env,
    LOCALAPPDATA: tmp,
    XDG_CACHE_HOME: tmp,
    MCPTOOLSHOP_LAUNCH_CONFIG: JSON.stringify({
      toolName: "passthru", owner: "o", repo: "r", version: "9.9.9", quiet: true,
    }),
  };
  return seeded;
}

function runVia(env, args) {
  try {
    const out = execFileSync(process.execPath, [CLI_PATH, ...args], {
      env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
    });
    return { code: 0, out };
  } catch (err) {
    return { code: err.status, out: `${err.stdout || ""}${err.stderr || ""}` };
  }
}

test("--version via a wrapper reaches the tool", () => {
  const { code, out } = runVia(seedCachedTool(), ["--version"]);
  assert.equal(code, 0, out);
  assert.equal(out.trim(), process.version);
});

test("-V via a wrapper reaches the tool", () => {
  // node rejects -V, which proves node received it (Argon F1).
  const { code, out } = runVia(seedCachedTool(), ["-V"]);
  assert.notEqual(code, 0);
  assert.match(out, /bad option: -V/);
  assert.ok(!out.includes("mcptoolshop-launch"), out);
});

for (const flag of ["--help", "-h"]) {
  test(`${flag} via a wrapper reaches the tool`, () => {
    const { code, out } = runVia(seedCachedTool(), [flag]);
    assert.equal(code, 0, out);
    assert.match(out, /Usage: node/);
    assert.ok(!out.includes("Generic GitHub-release binary launcher"));
  });
}

test("--launcher-version answers with or without a wrapper", () => {
  const expected = `mcptoolshop-launch ${pkg.version}`;
  // It exits before reading the config, so no cached tool is needed.
  const config = JSON.stringify({ toolName: "t", owner: "o", repo: "r", version: "1.0.0" });
  const viaWrapper = runVia({ ...process.env, MCPTOOLSHOP_LAUNCH_CONFIG: config }, ["--launcher-version"]);
  assert.equal(viaWrapper.out.trim(), expected);
  const alone = runVia({ ...process.env, MCPTOOLSHOP_LAUNCH_CONFIG: "" }, ["--launcher-version"]);
  assert.equal(alone.out.trim(), expected);
});

test("tool arguments after a flag still pass through in order", () => {
  const { out } = runVia(seedCachedTool(), [
    "-e", "console.log(process.argv.slice(1).join('|'))", "--", "--help", "x",
  ]);
  assert.equal(out.trim(), "--help|x");
});

test("the tool sees its own name as argv[0], not the asset's file name", () => {
  const { out } = runVia(seedCachedTool(), ["-e", "console.log(process.argv0)"]);
  assert.equal(out.trim(), "passthru");
});

// Run the actual CLI with only the upstream HTTPS responses replaced. Record
// every publication so even a transient rename followed by deletion fails.
function serveFixture() {
  const fs = require("node:fs");
  const path = require("node:path");
  const { Readable } = require("node:stream");
  const { EventEmitter } = require("node:events");
  const { ASSET, SCENARIO, DESTINATION, RECEIPT } = process.env;
  const bytes = process.platform === "win32" ? fs.readFileSync(process.execPath)
    : Buffer.from("#!/bin/sh\necho " + process.version + "\n");
  const digest = require("node:crypto").createHash("sha256").update(bytes).digest("hex");
  const manifest = Buffer.from(digest + "  " + ASSET + "\n");
  require("node:https").get = (url, _opts, callback) => {
    const sums = String(url).endsWith(".txt");
    const res = Readable.from([sums ? manifest : SCENARIO === "bad" ? Buffer.from("invalid") : bytes]);
    res.statusCode = !sums && SCENARIO === "offline" ? 503 : 200;
    res.headers = {};
    process.nextTick(callback, res);
    return new EventEmitter();
  };
  const rename = fs.renameSync;
  fs.renameSync = (from, to) => {
    if (path.resolve(to) === DESTINATION) {
      fs.appendFileSync(RECEIPT, String(fs.statSync(from).mode & 0o111) + "\n");
    }
    return rename(from, to);
  };
}

test("CLI publishes only verified, executable cache entries and cleans up failures", (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "launcher-stage-"));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const target = resolveTarget();
  const asset = 'probe-1.0.0-' + target.os + '-' + target.arch + target.ext;
  const dir = path.join(tmp, "mcptoolshop", "probe", "1.0.0");
  const receipt = path.join(tmp, "published");
  const preload = path.join(tmp, "fixture.cjs");
  fs.writeFileSync(preload, "(" + serveFixture.toString() + ")()");
  function run(scenario) {
    return execFileSync(process.execPath, ["--require", preload, CLI_PATH, "--version"], {
      encoding: "utf8", stdio: "pipe",
      env: {
        ...process.env, LOCALAPPDATA: tmp, XDG_CACHE_HOME: tmp, SCENARIO: scenario,
        ASSET: asset, DESTINATION: path.join(dir, asset), RECEIPT: receipt,
        MCPTOOLSHOP_LAUNCH_CONFIG: JSON.stringify({
          toolName: "probe", owner: "o", repo: "r", version: "1.0.0", quiet: true,
        }),
      },
    });
  }
  assert.throws(() => run("bad"), /SHA256 mismatch/);
  assert.deepEqual(fs.readdirSync(dir), []);
  assert.throws(() => run("offline"), /HTTP 503/);
  assert.deepEqual(fs.readdirSync(dir), []);
  assert.equal(fs.existsSync(receipt), false);
  assert.equal(run("ok").trim(), process.version);
  assert.equal(run("offline").trim(), process.version);
  assert.deepEqual(fs.readdirSync(dir), [asset]);
  const records = fs.readFileSync(receipt, "utf8").trim().split("\n");
  assert.equal(records.length, 1);
  if (process.platform !== "win32") assert.equal(Number(records[0]), 0o111);
});
