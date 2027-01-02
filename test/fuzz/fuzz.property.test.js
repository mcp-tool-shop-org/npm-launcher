import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import fc from "fast-check";

const require = createRequire(import.meta.url);
const {
  assertSafeSegment,
  validateConfig,
  parseLaunchConfig,
} = require("../../src/config");
const {
  defaultCacheDir,
  toolCacheRoot,
  toolCacheDir,
} = require("../../src/cache");
const {
  parseChecksumsTxt,
  verifySha256,
} = require("../../src/verify");
const {
  get,
  downloadToFile,
  releaseAssetUrl,
  resolveHttpsUrl,
  nextRedirectUrl,
} = require("../../src/github");
const { acquireLock } = require("../../src/lock");
const {
  assetName,
  checksumsAssetName,
  ensureBinary,
  printCachePath,
  clearCache,
} = require("../../src/index");

const CLI_PATH = path.resolve(import.meta.dirname, "..", "..", "bin", "mcptoolshop-launch.js");

const safeIdentArb = fc.stringMatching(/^[A-Za-z0-9][A-Za-z0-9._-]{0,18}$/).filter(
  (s) => !s.includes(".."),
);
const safeVersionArb = fc.stringMatching(/^[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}(?:-[A-Za-z0-9._-]{1,8})?(?:\+[A-Za-z0-9._-]{1,8})?$/).filter(
  (s) => !s.includes(".."),
);
const hex64Arb = fc.stringMatching(/^[0-9a-fA-F]{64}$/);

test("fuzz: parseLaunchConfig handles arbitrary strings without uncaught non-Error throws", () => {
  fc.assert(
    fc.property(fc.string({ maxLength: 300 }), (raw) => {
      try {
        const cfg = parseLaunchConfig(raw);
        assert.equal(typeof cfg.toolName, "string");
        assert.equal(typeof cfg.owner, "string");
        assert.equal(typeof cfg.repo, "string");
        assert.equal(typeof cfg.version, "string");
        assert.equal(typeof cfg.tag, "string");
        assert.equal(typeof cfg.quiet, "boolean");
      } catch (err) {
        assert.ok(err instanceof Error);
      }
    }),
    { numRuns: 300 },
  );
});

test("fuzz: validateConfig rejects non-object JSON values and prototype-only objects", () => {
  const nonObjectArb = fc.oneof(
    fc.constant(null),
    fc.constant(undefined),
    fc.boolean(),
    fc.integer(),
    fc.double(),
    fc.string(),
    fc.array(fc.anything(), { maxLength: 5 }),
  );

  fc.assert(
    fc.property(nonObjectArb, (val) => {
      assert.throws(() => validateConfig(val), /must be a JSON object/);
    }),
    { numRuns: 100 },
  );

  const protoKeys = ["__proto__", "constructor", "toString", "valueOf", "hasOwnProperty"];
  fc.assert(
    fc.property(fc.constantFrom(...protoKeys), (pk) => {
      const raw = `{"${pk}":"poison","owner":"o","repo":"r","version":"1.0.0"}`;
      assert.throws(() => parseLaunchConfig(raw), /Missing required config fields: toolName/);
    }),
    { numRuns: 50 },
  );
});

test("fuzz: path traversal and URL-injection segments are always rejected", () => {
  const maliciousArb = fc.oneof(
    fc.constant("."),
    fc.constant(".."),
    fc.constant("../etc"),
    fc.constant("..\\win"),
    fc.constant("foo/bar"),
    fc.constant("foo\\bar"),
    fc.constant("foo\0bar"),
    fc.constant("foo?bar=1"),
    fc.constant("foo#frag"),
    fc.constant("foo bar"),
    fc.string({ maxLength: 40 }).map((s) => `${s}..${s}`),
  );

  fc.assert(
    fc.property(maliciousArb, (bad) => {
      assert.throws(() => assertSafeSegment(bad, "toolName"));
      assert.throws(() => toolCacheDir(bad, "1.0.0"));
      assert.throws(() => toolCacheDir("ok", bad));
      assert.throws(() => releaseAssetUrl(bad, "repo", "v1.0.0", "asset"));
      assert.throws(() => releaseAssetUrl("owner", bad, "v1.0.0", "asset"));
      assert.throws(() => releaseAssetUrl("owner", "repo", "v1.0.0", bad));
    }),
    { numRuns: 200 },
  );
});

test("fuzz: valid configs confine cache paths inside defaultCacheDir and build safe GitHub URLs", () => {
  fc.assert(
    fc.property(
      safeIdentArb,
      safeIdentArb,
      safeIdentArb,
      safeVersionArb,
      fc.boolean(),
      (toolName, owner, repo, version, quiet) => {
        const cfg = validateConfig({ toolName, owner, repo, version, quiet });
        const cacheBase = path.resolve(defaultCacheDir());
        const dir = path.resolve(toolCacheDir(cfg.toolName, cfg.version));
        const rel = path.relative(cacheBase, dir);
        assert.ok(rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel));

        const asset = assetName(cfg.toolName, cfg.version, {
          os: "linux",
          arch: "x64",
          ext: "",
        });
        const url = releaseAssetUrl(cfg.owner, cfg.repo, cfg.tag, asset);
        const parsed = new URL(url);
        assert.equal(parsed.protocol, "https:");
        assert.equal(parsed.hostname, "github.com");
        assert.equal(parsed.search, "");
        assert.equal(parsed.hash, "");
      },
    ),
    { numRuns: 200 },
  );
});

test("fuzz: parseChecksumsTxt rejects malformed/duplicate entries, filters traversal names, and normalizes hashes", () => {
  fc.assert(
    fc.property(fc.string({ maxLength: 400 }), (text) => {
      let fromBuf = null;
      let bufErr = null;
      try {
        fromBuf = parseChecksumsTxt(Buffer.from(text, "utf8"));
      } catch (err) {
        bufErr = err;
      }

      let fromStr = null;
      let strErr = null;
      try {
        fromStr = parseChecksumsTxt(text);
      } catch (err) {
        strErr = err;
      }

      if (bufErr || strErr) {
        assert.ok(bufErr instanceof Error);
        assert.ok(strErr instanceof Error);
        assert.equal(bufErr.message, strErr.message);
      } else {
        assert.deepEqual([...fromBuf.entries()], [...fromStr.entries()]);
        for (const [name, digest] of fromBuf.entries()) {
          assert.ok(!name.includes("/") && !name.includes("\\") && !name.includes(".."));
          assert.match(digest, /^[0-9a-f]{64}$/);
        }
      }
    }),
    { numRuns: 250 },
  );

  const safeNameArb = fc.stringMatching(/^[A-Za-z0-9._-]{1,32}$/).filter(
    (s) => s !== "." && s !== ".." && !s.includes(".."),
  );

  fc.assert(
    fc.property(
      fc.uniqueArray(fc.tuple(hex64Arb, safeNameArb, fc.boolean()), {
        minLength: 1,
        maxLength: 10,
        selector: ([, name]) => name,
      }),
      (entries) => {
        const lines = entries.map(([h, n, bin]) => `${h} ${bin ? "*" : " "}${n}`);
        const lf = parseChecksumsTxt(Buffer.from(lines.join("\n"), "utf8"));
        const crlf = parseChecksumsTxt(Buffer.from(lines.join("\r\n"), "utf8"));
        assert.deepEqual([...lf.entries()], [...crlf.entries()]);
        const expected = new Map(entries.map(([h, n]) => [n, h.toLowerCase()]));
        for (const [n, h] of expected.entries()) {
          assert.equal(lf.get(n), h);
        }
      },
    ),
    { numRuns: 150 },
  );

  fc.assert(
    fc.property(hex64Arb, hex64Arb, safeNameArb, (h1, h2, name) => {
      const dup = `${h1}  ${name}\n${h2}  ${name}\n`;
      assert.throws(() => parseChecksumsTxt(dup), /Duplicate checksum entry/);
    }),
    { numRuns: 80 },
  );
});

test("fuzz: parseChecksumsTxt isolates prototype-named asset entries and verifySha256 validates digest format", () => {
  const protoNameArb = fc.constantFrom("__proto__", "constructor", "toString", "hasOwnProperty");
  fc.assert(
    fc.property(hex64Arb, protoNameArb, (hash, name) => {
      const map = parseChecksumsTxt(Buffer.from(`${hash}  ${name}\n`, "utf8"));
      assert.equal(map.get(name), hash.toLowerCase());
      assert.equal(({}).polluted, undefined);
    }),
    { numRuns: 60 },
  );

  const badDigestArb = fc.oneof(
    fc.constant(null),
    fc.constant(undefined),
    fc.constant(""),
    fc.constant("z".repeat(64)),
    fc.string({ maxLength: 63 }),
  );
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "launcher-fuzz-"));
  const filePath = path.join(tmpDir, "sample.bin");
  fs.writeFileSync(filePath, "payload");
  try {
    fc.assert(
      fc.property(badDigestArb, (badDigest) => {
        assert.throws(() => verifySha256(filePath, badDigest), /Invalid expected SHA256 digest/);
      }),
      { numRuns: 80 },
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("fuzz: resolveHttpsUrl and network helpers refuse non-HTTPS URLs", async () => {
  const nonHttpsArb = fc.constantFrom(
    "http://github.com/a/b",
    "ftp://github.com/a/b",
    "file:///etc/passwd",
    "javascript:alert(1)",
    "data:text/plain,hi",
  );

  await fc.assert(
    fc.asyncProperty(nonHttpsArb, async (badUrl) => {
      assert.throws(() => resolveHttpsUrl(badUrl), /Refusing non-HTTPS URL/);
      await assert.rejects(() => get(badUrl), /Refusing non-HTTPS URL/);
      await assert.rejects(() => downloadToFile(badUrl, path.join(os.tmpdir(), "unused.bin")), /Refusing non-HTTPS URL/);
    }),
    { numRuns: 20 },
  );

  assert.equal(
    resolveHttpsUrl("/org/repo/releases/download/v1/a", "https://github.com/x"),
    "https://github.com/org/repo/releases/download/v1/a",
  );
  assert.equal(nextRedirectUrl({ statusCode: 200, headers: {} }, "https://github.com/a", 5), null);
  assert.equal(
    nextRedirectUrl({ statusCode: 302, headers: { location: "/rel/path" } }, "https://github.com/a", 2),
    "https://github.com/rel/path",
  );
  assert.throws(
    () => nextRedirectUrl({ statusCode: 302, headers: { location: "https://github.com/b" } }, "https://github.com/a", 0),
    /Too many redirects/,
  );
  assert.throws(
    () => nextRedirectUrl({ statusCode: 302, headers: { location: "http://evil.example/x" } }, "https://github.com/a", 2),
    /Refusing non-HTTPS URL/,
  );
});

test("unit/fuzz: config validation, cache CLI paths, lock traversal, and exit code 2", async () => {
  assert.equal(checksumsAssetName("1.2.3"), "checksums-1.2.3.txt");
  assert.throws(() => validateConfig({ toolName: "t", owner: "o", repo: "r", version: "1.0.0", quiet: "yes" }), /must be a boolean/);
  assert.throws(() => validateConfig({ toolName: "t", owner: "o", repo: "r", version: "1.0.0", tag: "/v1" }), /malformed slash/);
  assert.throws(() => validateConfig({ toolName: "t", owner: "o", repo: "r", version: "1.0.0", tag: "v1/../../x" }), /path traversal/);

  const validWithTag = validateConfig({ toolName: "t", owner: "o", repo: "r", version: "1.0.0", tag: "pkg/v1.0.0" });
  assert.equal(validWithTag.tag, "pkg/v1.0.0");

  await assert.rejects(() => acquireLock(os.tmpdir(), "../escape"), /path traversal/);
  await assert.rejects(() => ensureBinary({ toolName: "t" }), /Missing required config fields/);

  // Exercise printCachePath, clearCache, and CLI exit code 2 in isolated cache root
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "launcher-cli-fuzz-"));
  const env = { ...process.env, LOCALAPPDATA: tmp, XDG_CACHE_HOME: tmp };
  const prevLocal = process.env.LOCALAPPDATA;
  const prevXdg = process.env.XDG_CACHE_HOME;
  process.env.LOCALAPPDATA = tmp;
  process.env.XDG_CACHE_HOME = tmp;
  try {
    const rootDir = toolCacheRoot("demo");
    const verDir = toolCacheDir("demo", "1.0.0");
    fs.mkdirSync(verDir, { recursive: true });
    assert.ok(rootDir.startsWith(tmp));
    printCachePath({ toolName: "demo", version: "1.0.0" });
    printCachePath({ toolName: "demo" });
    printCachePath({});
    clearCache({ toolName: "demo", version: "1.0.0" });
    assert.ok(!fs.existsSync(verDir));
    clearCache({ toolName: "demo", version: "1.0.0" });
    clearCache({ toolName: "demo" });

    // CLI --print-cache-path / --clear-cache and exit code 2 for malformed configs
    const validCfg = JSON.stringify({ toolName: "demo", owner: "o", repo: "r", version: "1.0.0" });
    const printed = execFileSync(process.execPath, [CLI_PATH, "--print-cache-path"], {
      env: { ...env, MCPTOOLSHOP_LAUNCH_CONFIG: validCfg },
      encoding: "utf8",
    });
    assert.ok(printed.includes("demo"));

    execFileSync(process.execPath, [CLI_PATH, "--clear-cache"], {
      env: { ...env, MCPTOOLSHOP_LAUNCH_CONFIG: validCfg },
      encoding: "utf8",
    });

    for (const badRaw of ["null", "123", "{bad", JSON.stringify({ toolName: "../x", owner: "o", repo: "r", version: "1.0.0" })]) {
      let exitCode = 0;
      try {
        execFileSync(process.execPath, [CLI_PATH], {
          env: { ...env, MCPTOOLSHOP_LAUNCH_CONFIG: badRaw },
          stdio: ["ignore", "pipe", "pipe"],
        });
      } catch (err) {
        exitCode = err.status;
      }
      assert.equal(exitCode, 2, `Expected exit code 2 for config ${badRaw}`);
    }

    // Verify parseChecksumsTxt rejects null/undefined cleanly and verifySha256 passes on valid hash
    assert.equal(parseChecksumsTxt(null).size, 0);
    const sample = path.join(tmp, "ok.bin");
    fs.writeFileSync(sample, "abc");
    const digest = crypto.createHash("sha256").update("abc").digest("hex");
    verifySha256(sample, digest.toUpperCase());
  } finally {
    if (prevLocal === undefined) delete process.env.LOCALAPPDATA;
    else process.env.LOCALAPPDATA = prevLocal;
    if (prevXdg === undefined) delete process.env.XDG_CACHE_HOME;
    else process.env.XDG_CACHE_HOME = prevXdg;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
