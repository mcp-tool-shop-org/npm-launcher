"use strict";

const fs = require("node:fs");
const path = require("node:path");

function validVersion(version) {
  if (!version || /[^0-9A-Za-z.+-]/.test(version)) return false;
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/.exec(version);
  if (!match) return false;
  const [, major, minor, patch, pre, build] = match;
  const identifiers = [major, minor, patch, ...(pre ? pre.split(".") : [])];
  return identifiers.every((id) => id && !/^0\d+$/.test(id)) &&
    (!build || build.split(".").every(Boolean));
}

function verifyWrapper(root, tool, version) {
  // Use complete matches. Reject separators and control characters before filesystem access.
  if (!tool || tool.match(/^[a-z0-9][a-z0-9-]*/)?.[0] !== tool) {
    throw new Error("Expected a wrapper name");
  }
  if (!validVersion(version)) {
    throw new Error("Expected a wrapper version");
  }
  const dir = path.join(root, "examples", tool);
  if (fs.realpathSync(dir) !== dir) throw new Error("Expected a real wrapper directory");
  function file(name) {
    const target = path.join(dir, name);
    if (fs.realpathSync(target) !== target || !fs.statSync(target).isFile()) {
      throw new Error("Expected a regular wrapper file: " + name);
    }
    return target;
  }
  const pkg = JSON.parse(fs.readFileSync(file("package.json"), "utf8"));
  if (pkg.name !== "@mcptoolshop/" + tool || pkg.version !== version) {
    throw new Error("Wrapper package name or version mismatch");
  }
  const bin = "bin/" + tool + ".js";
  if (pkg.bin?.[tool] !== bin) throw new Error("Unexpected wrapper entry point");
  const binPath = file(bin);
  const binSrc = fs.readFileSync(binPath, "utf8");
  const configVersionMatches = [...binSrc.matchAll(/\bversion\s*:\s*["']([^"']+)["']/g)];
  const constVersionMatches = [...binSrc.matchAll(/\bconst\s+VERSION\s*=\s*["']([^"']+)["']/g)];
  const declaredVersions = [
    ...configVersionMatches.map((m) => m[1]),
    ...constVersionMatches.map((m) => m[1]),
  ];
  if (declaredVersions.length === 0) {
    throw new Error("Wrapper entry script does not declare a version");
  }
  for (const declared of declaredVersions) {
    if (declared !== version) {
      throw new Error(
        `Wrapper entry script version mismatch: ${bin} declares ${declared}, expected ${version}`,
      );
    }
  }
  for (const tagMatch of binSrc.matchAll(/\btag\s*:\s*["']v([^"']+)["']/g)) {
    if (tagMatch[1] !== version) {
      throw new Error(
        `Wrapper entry script tag mismatch: ${bin} declares v${tagMatch[1]}, expected v${version}`,
      );
    }
  }
  if (!pkg.dependencies?.["@mcptoolshop/npm-launcher"]) {
    throw new Error("Wrapper package.json must depend on @mcptoolshop/npm-launcher");
  }
  file("LICENSE");
  if (fs.statSync(file("README.md")).size < 200) throw new Error("Wrapper README is a stub");
  return "examples/" + tool;
}

if (require.main === module) {
  const { TOOL, VERSION, GITHUB_OUTPUT } = process.env;
  const dir = verifyWrapper(fs.realpathSync(process.cwd()), TOOL, VERSION);
  fs.appendFileSync(GITHUB_OUTPUT, "directory=" + dir + "\n");
}

module.exports = { verifyWrapper };
