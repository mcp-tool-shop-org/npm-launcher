"use strict";

const SUPPORTED = {
  "linux-x64":    { os: "linux",  arch: "x64",   ext: "" },
  "darwin-arm64": { os: "darwin", arch: "arm64", ext: "" },
  "darwin-x64":   { os: "darwin", arch: "x64",   ext: "" },
  "win32-x64":    { os: "win",   arch: "x64",   ext: ".exe" },
};

function resolveTarget(platform = process.platform, arch = process.arch) {
  const key = `${platform}-${arch}`;
  const target = SUPPORTED[key];
  if (!target) {
    const supported = Object.keys(SUPPORTED)
      .map((k) => k.replace("win32", "windows"))
      .join(", ");
    let hint = "";
    if (platform === "linux" && arch === "arm64") {
      hint = "\n  Hint: linux-arm64 is not yet supported. x64 binaries may work under QEMU/box64.";
    } else if (platform === "win32" && arch === "arm64") {
      hint = "\n  Hint: win32-arm64 is not yet supported. Try running under x64 emulation.";
    }
    throw new Error(
      `Unsupported platform: ${platform}/${arch}\n` +
      `  Supported: ${supported}${hint}`
    );
  }
  return target;
}

module.exports = { resolveTarget, SUPPORTED };
