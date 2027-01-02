"use strict";

const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");
const { test } = require("node:test");
const assert = require("node:assert/strict");

const { get, downloadToFile } = require("../src/github");
const { ensureBinary, assetName } = require("../src/index");
const { resolveTarget } = require("../src/platform");
const { sha256File, verifySha256, verifySha256Digest } = require("../src/verify");
const {
  acquireLock,
  parseLockPid,
  isProcessAlive,
  LOCK_STALE_MS,
  LOCK_MAX_WAIT_MS,
} = require("../src/lock");

/**
 * Temporarily route `https.get("https://...")` to a local HTTP test server so
 * real `get()`, `downloadToFile()`, and `ensureBinary()` execute end-to-end
 * (including redirects, status handling, streaming SHA256, timeouts, and cache
 * staging) without touching the public internet.
 */
async function withLocalHttpsBridge(handler, fn) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const origHttpsGet = https.get;
  https.get = (url, opts, cb) => {
    const parsed = new URL(url);
    const localUrl = `http://127.0.0.1:${port}${parsed.pathname}${parsed.search}`;
    return http.get(localUrl, opts, cb);
  };
  try {
    return await fn(port);
  } finally {
    https.get = origHttpsGet;
    await new Promise((resolve) => server.close(resolve));
  }
}

test("sha256File hashes multi-chunk (>64 KB) files identically to crypto", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "launcher-chunk-"));
  try {
    const filePath = path.join(tmpDir, "big.bin");
    const payload = crypto.randomBytes(200 * 1024 + 137);
    fs.writeFileSync(filePath, payload);
    const expected = crypto.createHash("sha256").update(payload).digest("hex");
    assert.equal(sha256File(filePath), expected);
    verifySha256(filePath, expected);
    verifySha256Digest(filePath, expected.toUpperCase(), expected);
    assert.throws(() => verifySha256Digest(filePath, "not-a-hex", expected), /SHA256 mismatch/);
    assert.throws(() => verifySha256Digest(filePath, expected, "short"), /Invalid expected SHA256/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("get() and downloadToFile() handle redirects, HTTP errors, timeouts, and inline SHA256", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "launcher-dl-"));
  const payload = crypto.randomBytes(150 * 1024 + 19);
  const expectedSha = crypto.createHash("sha256").update(payload).digest("hex");

  let activeSlowRes = null;
  try {
    await withLocalHttpsBridge(
      (req, res) => {
        if (req.url === "/redirect") {
          res.writeHead(302, { location: "https://github.com/final" });
          res.end();
        } else if (req.url === "/loop") {
          res.writeHead(302, { location: "https://github.com/loop" });
          res.end();
        } else if (req.url === "/http-redirect") {
          res.writeHead(302, { location: "http://example.com/insecure" });
          res.end();
        } else if (req.url === "/final") {
          res.writeHead(200, { "Content-Type": "application/octet-stream" });
          res.end(payload);
        } else if (req.url === "/missing") {
          res.writeHead(404);
          res.end("missing");
        } else if (req.url === "/slow") {
          activeSlowRes = res;
          // Hold connection open past timeout
        } else {
          res.writeHead(500);
          res.end("err");
        }
      },
      async () => {
        // get() follows HTTPS redirect
        const getRes = await get("https://github.com/redirect");
        assert.equal(getRes.status, 200);
        assert.equal(Buffer.compare(getRes.body, payload), 0);

        // get() refuses non-HTTPS and excessive redirects
        await assert.rejects(() => get("http://github.com/final"), /Refusing non-HTTPS/);
        await assert.rejects(() => get("https://github.com/loop"), /Too many redirects/);
        await assert.rejects(() => get("https://github.com/http-redirect"), /Refusing non-HTTPS/);

        // downloadToFile() follows redirect and computes exact inline SHA256
        const outPath = path.join(tmpDir, "bin.out");
        const { sha256 } = await downloadToFile("https://github.com/redirect", outPath);
        assert.equal(sha256, expectedSha);
        assert.equal(sha256File(outPath), expectedSha);

        // downloadToFile() rejects HTTP 404, non-HTTPS, redirect overflow, and timeouts
        await assert.rejects(
          () => downloadToFile("https://github.com/missing", path.join(tmpDir, "missing.out")),
          /Download failed \(HTTP 404\)/,
        );
        await assert.rejects(
          () => downloadToFile("http://github.com/final", path.join(tmpDir, "bad.out")),
          /Refusing non-HTTPS/,
        );
        await assert.rejects(
          () => downloadToFile("https://github.com/http-redirect", path.join(tmpDir, "bad-redir.out")),
          /Refusing non-HTTPS/,
        );
        await assert.rejects(
          () => downloadToFile("https://github.com/slow", path.join(tmpDir, "slow.out"), {}, 5, 120),
          /Download timed out/,
        );
        if (activeSlowRes) activeSlowRes.destroy();
      },
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("ensureBinary covers cache-miss download, checksum mismatch cleanup, missing checksum, and cache hit", async () => {
  const tmpCache = fs.mkdtempSync(path.join(os.tmpdir(), "launcher-cache-"));
  const cacheEnvKey = process.platform === "win32" ? "LOCALAPPDATA" : "XDG_CACHE_HOME";
  const origCacheEnv = process.env[cacheEnvKey];
  process.env[cacheEnvKey] = tmpCache;

  const target = resolveTarget();
  const binaryBody = Buffer.from(
    process.platform === "win32" ? "@echo off\necho ok\n" : "#!/bin/sh\necho ok\n",
  );
  const goodSha = crypto.createHash("sha256").update(binaryBody).digest("hex");
  const badSha = "0".repeat(64);
  const version = "2.3.4";
  const expectedAsset = assetName("demo", version, target);

  let mode = "ok";
  let requestCount = 0;

  try {
    await withLocalHttpsBridge(
      (req, res) => {
        requestCount++;
        if (req.url.endsWith(`/checksums-${version}.txt`)) {
          if (mode === "checksums-404") {
            res.writeHead(404);
            res.end("not found");
            return;
          }
          if (mode === "missing-asset") {
            res.writeHead(200);
            res.end(`${goodSha}  other-platform-asset\n`);
            return;
          }
          const sha = mode === "bad-sha" ? badSha : goodSha;
          res.writeHead(200);
          res.end(`${sha}  ${expectedAsset}\n`);
          return;
        }
        if (req.url.endsWith(`/${expectedAsset}`)) {
          res.writeHead(200);
          res.end(binaryBody);
          return;
        }
        res.writeHead(404);
        res.end();
      },
      async () => {
        const cfg = {
          toolName: "demo",
          owner: "mcp-tool-shop-org",
          repo: "demo",
          version,
          quiet: true,
        };

        // 1. Checksums 404
        mode = "checksums-404";
        await assert.rejects(() => ensureBinary(cfg), /Failed to fetch checksums \(HTTP 404\)/);

        // 2. Asset missing from checksums
        mode = "missing-asset";
        await assert.rejects(() => ensureBinary(cfg), /No checksum found for asset/);

        // 3. SHA256 mismatch leaves cache clean (never installs unverified binary or temp files)
        mode = "bad-sha";
        await assert.rejects(() => ensureBinary(cfg), /SHA256 mismatch/);
        const cacheDir = path.join(tmpCache, "mcptoolshop", "demo", version);
        const expectedBinPath = path.join(cacheDir, expectedAsset);
        assert.equal(fs.existsSync(expectedBinPath), false);
        assert.deepEqual(fs.readdirSync(cacheDir), []);

        // 4. Successful cache-miss download + inline verification
        mode = "ok";
        const binPath = await ensureBinary(cfg);
        assert.equal(binPath, expectedBinPath);
        assert.equal(fs.existsSync(binPath), true);
        assert.equal(sha256File(binPath), goodSha);
        assert.deepEqual(fs.readdirSync(cacheDir), [expectedAsset]);

        // 5. Subsequent call hits cache with zero HTTP requests
        const beforeHit = requestCount;
        const cachedPath = await ensureBinary(cfg);
        assert.equal(cachedPath, binPath);
        assert.equal(requestCount, beforeHit);
      },
    );
  } finally {
    if (origCacheEnv === undefined) delete process.env[cacheEnvKey];
    else process.env[cacheEnvKey] = origCacheEnv;
    fs.rmSync(tmpCache, { recursive: true, force: true });
  }
});

test("acquireLock enforces maxWaitMs > staleMs, dead-PID reclaim, stale break, timeout, and owner-safe release", async () => {
  assert.ok(LOCK_MAX_WAIT_MS > LOCK_STALE_MS, "LOCK_MAX_WAIT_MS must exceed LOCK_STALE_MS");
  assert.equal(parseLockPid("12345:abc"), 12345);
  assert.equal(parseLockPid("fake-pid"), null);
  assert.equal(isProcessAlive(process.pid), true);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "launcher-lock-"));
  try {
    const lockPath = path.join(tmpDir, ".asset.bin.lock");

    // 1. Dead PID lock is reclaimed immediately even with a long staleMs
    // Use an absurdly high PID that cannot exist on the host
    const deadPid = 999_999_991;
    assert.equal(isProcessAlive(deadPid), false);
    fs.writeFileSync(lockPath, `${deadPid}:deadtoken`);
    const rel1 = await acquireLock(tmpDir, "asset.bin", { staleMs: 60_000, maxWaitMs: 2_000, pollMs: 20 });
    const holderContent = fs.readFileSync(lockPath, "utf8");
    assert.ok(holderContent.startsWith(`${process.pid}:`));

    // 2. Active lock held by current PID times out cleanly when staleMs > maxWaitMs
    await assert.rejects(
      () => acquireLock(tmpDir, "asset.bin", { staleMs: 60_000, maxWaitMs: 60, pollMs: 15 }),
      /Timed out waiting for lock/,
    );

    // 3. Stale lock is broken and older holder's release() does NOT delete the new holder's lock
    const past = new Date(Date.now() - 10_000);
    fs.utimesSync(lockPath, past, past);
    const rel2 = await acquireLock(tmpDir, "asset.bin", { staleMs: 100, maxWaitMs: 2_000, pollMs: 20 });
    const newHolderContent = fs.readFileSync(lockPath, "utf8");
    assert.notEqual(newHolderContent, holderContent);

    // Calling old holder's release must leave new holder's lock intact
    rel1();
    assert.equal(fs.existsSync(lockPath), true);
    assert.equal(fs.readFileSync(lockPath, "utf8"), newHolderContent);

    // New holder's release removes the lock cleanly
    rel2();
    assert.equal(fs.existsSync(lockPath), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("ensureBinary handles concurrent downloads atomically, rejects malformed/duplicate checksums, and logs when non-quiet", async () => {
  const tmpCache = fs.mkdtempSync(path.join(os.tmpdir(), "launcher-concurrent-"));
  const cacheEnvKey = process.platform === "win32" ? "LOCALAPPDATA" : "XDG_CACHE_HOME";
  const origCacheEnv = process.env[cacheEnvKey];
  const prevQuietEnv = process.env.MCPTOOLSHOP_LAUNCHER_QUIET;
  process.env[cacheEnvKey] = tmpCache;
  delete process.env.MCPTOOLSHOP_LAUNCHER_QUIET;

  const target = resolveTarget();
  const binaryBody = Buffer.from(
    process.platform === "win32" ? "@echo off\necho concurrent\n" : "#!/bin/sh\necho concurrent\n",
  );
  const goodSha = crypto.createHash("sha256").update(binaryBody).digest("hex");
  const version = "3.4.5";
  const expectedAsset = assetName("conc", version, target);

  let mode = "ok";
  let binaryDownloads = 0;

  try {
    await withLocalHttpsBridge(
      (req, res) => {
        if (req.url.endsWith(`/checksums-${version}.txt`)) {
          res.writeHead(200);
          if (mode === "malformed") {
            res.end(`not-a-valid-line\n${goodSha}  ${expectedAsset}\n`);
          } else if (mode === "duplicate") {
            res.end(`${goodSha}  ${expectedAsset}\n${"f".repeat(64)}  ${expectedAsset}\n`);
          } else {
            res.end(`${goodSha}  ${expectedAsset}\n`);
          }
          return;
        }
        if (req.url.endsWith(`/${expectedAsset}`)) {
          binaryDownloads++;
          setTimeout(() => {
            res.writeHead(200);
            res.end(binaryBody);
          }, 80);
          return;
        }
        res.writeHead(404);
        res.end();
      },
      async () => {
        const cfg = {
          toolName: "conc",
          owner: "mcp-tool-shop-org",
          repo: "conc",
          version,
          quiet: false,
        };
        const cacheDir = path.join(tmpCache, "mcptoolshop", "conc", version);

        // 1. Malformed checksums.txt fails before downloading binary
        mode = "malformed";
        await assert.rejects(() => ensureBinary({ ...cfg, quiet: true }), /Malformed checksum line/);
        assert.equal(binaryDownloads, 0);
        assert.deepEqual(fs.readdirSync(cacheDir), []);

        // 2. Duplicate filename in checksums.txt fails before downloading binary
        mode = "duplicate";
        await assert.rejects(() => ensureBinary({ ...cfg, quiet: true }), /Duplicate checksum entry/);
        assert.equal(binaryDownloads, 0);
        assert.deepEqual(fs.readdirSync(cacheDir), []);

        // 3. Concurrent non-quiet ensureBinary calls share a single download via lock + atomic staging
        mode = "ok";
        const stderrLines = [];
        const origWrite = process.stderr.write;
        process.stderr.write = (chunk) => {
          stderrLines.push(String(chunk));
          return true;
        };
        let paths;
        try {
          paths = await Promise.all([ensureBinary(cfg), ensureBinary(cfg)]);
        } finally {
          process.stderr.write = origWrite;
        }

        assert.equal(paths[0], paths[1]);
        assert.equal(binaryDownloads, 1);
        assert.equal(sha256File(paths[0]), goodSha);
        assert.deepEqual(fs.readdirSync(cacheDir), [expectedAsset]);

        const combinedLog = stderrLines.join("");
        assert.match(combinedLog, /Fetching checksums/);
        assert.match(combinedLog, /Downloading/);
        assert.match(combinedLog, /Verifying SHA256/);
        assert.match(combinedLog, /Ready\./);
      },
    );
  } finally {
    if (origCacheEnv === undefined) delete process.env[cacheEnvKey];
    else process.env[cacheEnvKey] = origCacheEnv;
    if (prevQuietEnv === undefined) delete process.env.MCPTOOLSHOP_LAUNCHER_QUIET;
    else process.env.MCPTOOLSHOP_LAUNCHER_QUIET = prevQuietEnv;
    fs.rmSync(tmpCache, { recursive: true, force: true });
  }
});
