"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { assertSafeSegment } = require("./config");

function defaultCacheDir() {
  if (process.platform === "win32") {
    return process.env.LOCALAPPDATA
      ? path.join(process.env.LOCALAPPDATA, "mcptoolshop")
      : path.join(os.homedir(), ".cache", "mcptoolshop");
  }
  return path.join(
    process.env.XDG_CACHE_HOME || path.join(os.homedir(), ".cache"),
    "mcptoolshop"
  );
}

function assertWithinBase(baseDir, candidate) {
  const resolvedBase = path.resolve(baseDir);
  const resolvedCandidate = path.resolve(candidate);
  const rel = path.relative(resolvedBase, resolvedCandidate);
  if (rel === "" || rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error(`Resolved cache path escapes cache directory: ${resolvedCandidate}`);
  }
  return candidate;
}

function toolCacheRoot(toolName) {
  const safeTool = assertSafeSegment(toolName, "toolName");
  const base = defaultCacheDir();
  return assertWithinBase(base, path.join(base, safeTool));
}

function toolCacheDir(toolName, version) {
  const safeVersion = assertSafeSegment(version, "version", { allowPlus: true });
  const root = toolCacheRoot(toolName);
  return assertWithinBase(root, path.join(root, safeVersion));
}

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

module.exports = { defaultCacheDir, toolCacheRoot, toolCacheDir, ensureDir };
