"use strict";

const os = require("os");
const { spawnSync } = require("child_process");

/**
 * Derive a POSIX-conventional exit code from a spawnSync result.
 * Preserves numeric exit status, maps terminating signals to 128 + signalNumber,
 * and falls back to 1 when neither status nor a known signal is present.
 */
function exitCodeFromResult(result) {
  if (typeof result.status === "number") {
    return result.status;
  }
  if (result.signal) {
    const sigNum = os.constants.signals[result.signal];
    if (typeof sigNum === "number") {
      return 128 + sigNum;
    }
  }
  return 1;
}

/**
 * Execute a binary with inherited stdio.
 * Returns the exit code (preserving POSIX 128 + signalNumber on signal exit).
 *
 * `argv0` is the name the tool sees as its own. Without it the tool sees the
 * cached asset's file name, so a click or argparse tool's help reads
 * "Usage: xrpl-lab-2.7.9-win-x64.exe" (1.2.0).
 */
function runBinary(binPath, args, { argv0, spawn = spawnSync } = {}) {
  const options = { stdio: "inherit" };
  if (argv0) options.argv0 = argv0;
  const result = spawn(binPath, args, options);
  if (result.error) throw result.error;
  return exitCodeFromResult(result);
}

module.exports = { runBinary, exitCodeFromResult };
