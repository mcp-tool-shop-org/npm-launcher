"use strict";

/**
 * Validate a single identifier / path / URL segment used in cache paths and
 * GitHub Release URLs. Rejects traversal (`..`), backslashes, null bytes,
 * query/fragment characters, and whitespace.
 */
function assertSafeSegment(value, label, { allowPlus = false, allowSlash = false } = {}) {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`Invalid config field '${label}': must be a non-empty string`);
  }
  if (value === "." || value === ".." || value.includes("..")) {
    throw new Error(`Invalid config field '${label}': path traversal is not allowed`);
  }
  if (/[\x00-\x1f\x7f\s\\?#]/.test(value)) {
    throw new Error(`Invalid config field '${label}': contains forbidden characters`);
  }
  if (!allowSlash) {
    if (value.includes("/")) {
      throw new Error(`Invalid config field '${label}': '/' is not allowed`);
    }
  } else if (value.startsWith("/") || value.endsWith("/") || value.includes("//")) {
    throw new Error(`Invalid config field '${label}': malformed slash placement`);
  }

  const re = allowPlus
    ? allowSlash
      ? /^[A-Za-z0-9][A-Za-z0-9._+/~-]*$/
      : /^[A-Za-z0-9][A-Za-z0-9._+-]*$/
    : /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

  if (!re.test(value)) {
    throw new Error(`Invalid config field '${label}': unsupported characters`);
  }
  return value;
}

/**
 * Validate and normalize a launcher config object using own-property checks.
 */
function validateConfig(config) {
  if (config === null || typeof config !== "object" || Array.isArray(config)) {
    throw new Error("MCPTOOLSHOP_LAUNCH_CONFIG must be a JSON object.");
  }

  const required = ["toolName", "owner", "repo", "version"];
  const missing = required.filter(
    (k) => !Object.hasOwn(config, k) || config[k] === undefined || config[k] === null || config[k] === ""
  );
  if (missing.length > 0) {
    throw new Error(`Missing required config fields: ${missing.join(", ")}`);
  }

  const toolName = assertSafeSegment(config.toolName, "toolName");
  const owner = assertSafeSegment(config.owner, "owner");
  const repo = assertSafeSegment(config.repo, "repo");
  const version = assertSafeSegment(config.version, "version", { allowPlus: true });

  let tag = `v${version}`;
  if (Object.hasOwn(config, "tag") && config.tag !== undefined && config.tag !== "") {
    tag = assertSafeSegment(config.tag, "tag", { allowPlus: true, allowSlash: true });
  }

  let quiet = false;
  if (Object.hasOwn(config, "quiet") && config.quiet !== undefined) {
    if (typeof config.quiet !== "boolean") {
      throw new Error("Invalid config field 'quiet': must be a boolean");
    }
    quiet = config.quiet;
  }

  return { toolName, owner, repo, version, tag, quiet };
}

/**
 * Parse and validate MCPTOOLSHOP_LAUNCH_CONFIG JSON string.
 */
function parseLaunchConfig(raw) {
  if (typeof raw !== "string" || raw.length === 0) {
    throw new Error("MCPTOOLSHOP_LAUNCH_CONFIG is not set.");
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("MCPTOOLSHOP_LAUNCH_CONFIG is not valid JSON.");
  }
  return validateConfig(parsed);
}

module.exports = { assertSafeSegment, validateConfig, parseLaunchConfig };
