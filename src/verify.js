"use strict";

const crypto = require("crypto");
const fs = require("fs");

/**
 * Compute SHA256 hex digest of a file.
 */
function sha256File(filePath) {
  const hash = crypto.createHash("sha256");
  const data = fs.readFileSync(filePath);
  hash.update(data);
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
 * Returns Map<filename, sha256hex>.
 */
function parseChecksumsTxt(buf) {
  const text = Buffer.isBuffer(buf)
    ? buf.toString("utf8")
    : typeof buf === "string"
      ? buf
      : "";
  const map = new Map();
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    // two-space (text) or space+* (binary) is the GNU coreutils convention
    const m = trimmed.match(/^([a-fA-F0-9]{64})[ \t]+\*?(.+)$/);
    if (!m) continue;
    const filename = m[2].trim();
    if (!isSafeAssetFileName(filename)) continue;
    map.set(filename, m[1].toLowerCase());
  }
  return map;
}

/**
 * Verify a file's SHA256 matches the expected hex digest.
 * Throws on invalid digest or mismatch.
 */
function verifySha256(filePath, expectedHex) {
  if (typeof expectedHex !== "string" || !/^[a-fA-F0-9]{64}$/.test(expectedHex)) {
    throw new Error(`Invalid expected SHA256 digest for ${filePath}`);
  }
  const actual = sha256File(filePath);
  if (actual !== expectedHex.toLowerCase()) {
    throw new Error(
      `SHA256 mismatch for ${filePath}\n` +
      `  Expected: ${expectedHex}\n` +
      `  Actual:   ${actual}`
    );
  }
}

module.exports = { sha256File, parseChecksumsTxt, verifySha256 };
