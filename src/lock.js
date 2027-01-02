"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { assertSafeSegment } = require("./config");

const LOCK_STALE_MS = 30_000; // consider lock stale after 30s
const LOCK_POLL_MS = 500;
const LOCK_MAX_WAIT_MS = 65_000; // strictly greater than LOCK_STALE_MS so waiters outlive stale locks

/**
 * Parse a leading positive integer PID from lock content (`"<pid>"` or `"<pid>:<token>"`).
 * Returns `null` when content does not begin with a numeric PID.
 */
function parseLockPid(content) {
  const m = String(content).trim().match(/^(\d+)(?::|$)/);
  if (!m) return null;
  const pid = Number.parseInt(m[1], 10);
  return Number.isSafeInteger(pid) && pid > 0 ? pid : null;
}

/**
 * Check whether a numeric PID refers to a live process.
 * Returns `true` when alive or inaccessible (EPERM), `false` only on ESRCH.
 */
function isProcessAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code !== "ESRCH";
  }
}

/**
 * Acquire an exclusive owner-tagged file lock. Returns an ownership-checked
 * release function.
 *
 * Waiters reclaim locks immediately when the owning PID is no longer alive,
 * or once the lock exceeds `staleMs` (default 30s < `maxWaitMs` 65s).
 */
async function acquireLock(cacheDir, assetName, opts = {}) {
  const safeAsset = assertSafeSegment(assetName, "assetName", { allowPlus: true });
  const lockPath = path.join(cacheDir, `.${safeAsset}.lock`);
  const staleMs = typeof opts.staleMs === "number" && opts.staleMs >= 0 ? opts.staleMs : LOCK_STALE_MS;
  const pollMs = typeof opts.pollMs === "number" && opts.pollMs > 0 ? opts.pollMs : LOCK_POLL_MS;
  const maxWaitMs = typeof opts.maxWaitMs === "number" && opts.maxWaitMs >= 0 ? opts.maxWaitMs : LOCK_MAX_WAIT_MS;
  const payload = `${process.pid}:${crypto.randomBytes(6).toString("hex")}`;
  const start = Date.now();

  while (true) {
    try {
      // O_CREAT | O_EXCL — fails if file exists
      const fd = fs.openSync(lockPath, "wx");
      try {
        fs.writeSync(fd, payload);
      } finally {
        fs.closeSync(fd);
      }

      // Return ownership-checked release function so a process whose stale lock
      // was broken never unlinks a newer holder's lock file.
      return () => {
        try {
          if (fs.readFileSync(lockPath, "utf8") === payload) {
            fs.unlinkSync(lockPath);
          }
        } catch {}
      };
    } catch (err) {
      if (err.code !== "EEXIST") throw err;

      // Check for dead owner PID or stale mtime
      let reclaimed = false;
      try {
        const content = fs.readFileSync(lockPath, "utf8");
        const ownerPid = parseLockPid(content);
        if (ownerPid !== null && ownerPid !== process.pid && !isProcessAlive(ownerPid)) {
          try { fs.unlinkSync(lockPath); } catch {}
          reclaimed = true;
        } else {
          const stat = fs.statSync(lockPath);
          if (Date.now() - stat.mtimeMs > staleMs) {
            try { fs.unlinkSync(lockPath); } catch {}
            reclaimed = true;
          }
        }
      } catch {
        // Lock disappeared between check and read/stat — retry immediately
        reclaimed = true;
      }

      if (reclaimed) continue;

      // Check timeout
      if (Date.now() - start > maxWaitMs) {
        throw new Error(
          `Timed out waiting for lock: ${lockPath}\n` +
          `  Hint: Another download may be in progress. Delete the lock file to retry.`,
          { cause: err }
        );
      }

      // Wait and retry
      await new Promise((r) => setTimeout(r, pollMs));
    }
  }
}

module.exports = { acquireLock, parseLockPid, isProcessAlive, LOCK_STALE_MS, LOCK_MAX_WAIT_MS };
