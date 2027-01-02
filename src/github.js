"use strict";

const https = require("https");
const crypto = require("crypto");
const fs = require("fs");
const { pipeline, Transform } = require("stream");
const { promisify } = require("util");
const { assertSafeSegment } = require("./config");

const streamPipeline = promisify(pipeline);

const UA = "mcptoolshop-launcher";
const MAX_REDIRECTS = 5;
const TIMEOUT_MS = 30_000; // 30s per request

function resolveHttpsUrl(rawUrl, baseUrl) {
  const parsed = baseUrl ? new URL(rawUrl, baseUrl) : new URL(rawUrl);
  if (parsed.protocol !== "https:") {
    throw new Error(`Refusing non-HTTPS URL: ${parsed.toString()}`);
  }
  return parsed.toString();
}

function nextRedirectUrl(res, currentUrl, redirectsLeft) {
  if (
    res.statusCode >= 300 &&
    res.statusCode < 400 &&
    res.headers &&
    res.headers.location
  ) {
    if (redirectsLeft <= 0) {
      throw new Error(`Too many redirects for ${currentUrl}`);
    }
    return resolveHttpsUrl(res.headers.location, currentUrl);
  }
  return null;
}

/**
 * GET a URL, following HTTPS redirects. Returns { status, body }.
 */
function get(url, headers = {}, redirectsLeft = MAX_REDIRECTS) {
  let safeUrl;
  try {
    safeUrl = resolveHttpsUrl(url);
  } catch (err) {
    return Promise.reject(err);
  }

  return new Promise((resolve, reject) => {
    const opts = {
      headers: { "User-Agent": UA, ...headers },
      timeout: TIMEOUT_MS,
    };
    const req = https.get(safeUrl, opts, (res) => {
      let nextUrl;
      try {
        nextUrl = nextRedirectUrl(res, safeUrl, redirectsLeft);
      } catch (err) {
        res.resume();
        reject(err);
        return;
      }
      if (nextUrl) {
        res.resume();
        resolve(get(nextUrl, headers, redirectsLeft - 1));
        return;
      }

      const chunks = [];
      res.on("data", (d) => chunks.push(d));
      res.on("end", () =>
        resolve({ status: res.statusCode || 0, body: Buffer.concat(chunks) })
      );
      res.on("error", reject);
    });
    req.on("timeout", () => {
      req.destroy();
      reject(new Error(`Request timed out after ${TIMEOUT_MS / 1000}s: ${safeUrl}`));
    });
    req.on("error", reject);
  });
}

/**
 * Download a URL to a local file, following HTTPS redirects.
 * Streams through a SHA256 hasher into a unique temp file and atomically
 * renames on success, returning `{ sha256 }` without re-reading the file.
 */
function downloadToFile(url, outPath, headers = {}, redirectsLeft = MAX_REDIRECTS, timeoutMs = TIMEOUT_MS) {
  let safeUrl;
  try {
    safeUrl = resolveHttpsUrl(url);
  } catch (err) {
    return Promise.reject(err);
  }

  const tmpPath = `${outPath}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  return new Promise((resolve, reject) => {
    const opts = {
      headers: { "User-Agent": UA, ...headers },
      timeout: timeoutMs,
    };
    const req = https.get(safeUrl, opts, (res) => {
      let nextUrl;
      try {
        nextUrl = nextRedirectUrl(res, safeUrl, redirectsLeft);
      } catch (err) {
        res.resume();
        reject(err);
        return;
      }
      if (nextUrl) {
        res.resume();
        downloadToFile(nextUrl, outPath, headers, redirectsLeft - 1, timeoutMs)
          .then(resolve)
          .catch(reject);
        return;
      }

      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`Download failed (HTTP ${res.statusCode}): ${safeUrl}`));
        return;
      }

      const hash = crypto.createHash("sha256");
      const hasher = new Transform({
        transform(chunk, _encoding, cb) {
          hash.update(chunk);
          cb(null, chunk);
        },
      });
      const file = fs.createWriteStream(tmpPath);
      streamPipeline(res, hasher, file)
        .then(() => {
          // Atomic: rename .tmp to final path only after full write
          fs.renameSync(tmpPath, outPath);
          resolve({ sha256: hash.digest("hex") });
        })
        .catch((err) => {
          // Clean up partial download
          try { fs.unlinkSync(tmpPath); } catch {}
          reject(err);
        });
    });
    req.on("timeout", () => {
      req.destroy();
      try { fs.unlinkSync(tmpPath); } catch {}
      reject(new Error(`Download timed out after ${timeoutMs / 1000}s: ${safeUrl}`));
    });
    req.on("error", (err) => {
      try { fs.unlinkSync(tmpPath); } catch {}
      reject(err);
    });
  });
}

/**
 * Build a GitHub Release asset download URL.
 */
function releaseAssetUrl(owner, repo, tag, assetName) {
  const safeOwner = assertSafeSegment(owner, "owner");
  const safeRepo = assertSafeSegment(repo, "repo");
  const safeTag = assertSafeSegment(tag, "tag", { allowPlus: true, allowSlash: true });
  const safeAsset = assertSafeSegment(assetName, "assetName", { allowPlus: true });
  return `https://github.com/${safeOwner}/${safeRepo}/releases/download/${safeTag}/${safeAsset}`;
}

module.exports = { get, downloadToFile, releaseAssetUrl, resolveHttpsUrl, nextRedirectUrl };
