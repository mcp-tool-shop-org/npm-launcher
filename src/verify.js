"use strict";

const crypto = require("crypto");
const fs = require("fs");

const HASH_CHUNK_BYTES = 64 * 1024;

/**
 * Compute SHA256 hex digest of a file using bounded 64 KB reads so large
 * release binaries never buffer the entire file in memory.
 */
function sha256File(filePath) {
  const hash = crypto.createHash("sha256");
  const fd = fs.openSync(filePath, "r");
  try {
    const buf = Buffer.allocUnsafe(HASH_CHUNK_BYTES);
    let bytesRead;
    while ((bytesRead = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(bytesRead === buf.length ? buf : buf.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest("hex");
}

function isSafeAssetFileName(name) {
  if (!name || name === "." || name === ".." || name.includes("..")) return false;
  if (/[\\/\x00-\x1f\x7f]/.test(name)) return false;
  return true;
}

/**
 * Parse a checksums.txt file (GNU coreutils format).
 * Each line: "<sha256>  <filename>" (or "<sha256> *<filename>" binary mode).
 * Blank lines and `#` comments are ignored; malformed lines, unsafe filenames,
 * and duplicate filenames are rejected.
 * Returns Map<filename, sha256hex>.
 */
function parseChecksumsTxt(buf) {
  const text = Buffer.isBuffer(buf)
    ? buf.toString("utf8")
    : typeof buf === "string"
      ? buf
      : "";
  const map = new Map();
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    // two-space (text) or space+* (binary) is the GNU coreutils convention
    const m = trimmed.match(/^([a-fA-F0-9]{64})[ \t]+\*?(.+)$/);
    if (!m) {
      throw new Error(`Malformed checksum line ${i + 1}: ${trimmed}`);
    }
    const filename = m[2].trim();
    if (!isSafeAssetFileName(filename)) {
      throw new Error(`Unsafe asset filename on checksum line ${i + 1}: ${filename}`);
    }
    if (map.has(filename)) {
      throw new Error(`Duplicate checksum entry for asset: ${filename}`);
    }
    map.set(filename, m[1].toLowerCase());
  }
  return map;
}

/**
 * Verify a precomputed SHA256 hex digest matches the expected hex digest.
 * Throws on invalid digest or mismatch without re-reading the file from disk.
 */
function verifySha256Digest(filePath, actualHex, expectedHex) {
  if (typeof expectedHex !== "string" || !/^[a-fA-F0-9]{64}$/.test(expectedHex)) {
    throw new Error(`Invalid expected SHA256 digest for ${filePath}`);
  }
  const actual = typeof actualHex === "string" ? actualHex.toLowerCase() : "";
  if (actual !== expectedHex.toLowerCase()) {
    throw new Error(
      `SHA256 mismatch for ${filePath}\n` +
      `  Expected: ${expectedHex}\n` +
      `  Actual:   ${actual}`
    );
  }
}

/**
 * Verify a file's SHA256 matches the expected hex digest.
 * Throws on invalid digest or mismatch.
 */
function verifySha256(filePath, expectedHex) {
  if (typeof expectedHex !== "string" || !/^[a-fA-F0-9]{64}$/.test(expectedHex)) {
    throw new Error(`Invalid expected SHA256 digest for ${filePath}`);
  }
  verifySha256Digest(filePath, sha256File(filePath), expectedHex);
}

module.exports = { sha256File, parseChecksumsTxt, verifySha256, verifySha256Digest };
