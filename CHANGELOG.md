# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/),
and this project adheres to [Semantic Versioning](https://semver.org/).

## [1.2.2] - 2027-01-02

### Security & Reliability
- **Atomic Cache Publishing & Lock Reclaim Hardening (`src/cache.js`, `src/lock.js`, `src/github.js`):** Streamed SHA-256 verification during download, hardened lockfile timeout/reclaim semantics, and promoted verified executables into the launcher cache atomically ([#18](https://github.com/mcp-tool-shop-org/npm-launcher/pull/18), [#22](https://github.com/mcp-tool-shop-org/npm-launcher/pull/22)).
- **Wrapper Dispatch & Bin Parity Enforcement (`.github/verify-wrapper.js`, `examples/*`, `test/wrapper.test.js`):** Validated wrapper metadata and semver inputs before `publish-wrapper.yml` reaches npm, removed error-swallowing `|| true` clauses from example wrapper `verify` scripts, and enforced `bin` entry version/tag parity across example wrappers ([#19](https://github.com/mcp-tool-shop-org/npm-launcher/pull/19), [#24](https://github.com/mcp-tool-shop-org/npm-launcher/pull/24), [#25](https://github.com/mcp-tool-shop-org/npm-launcher/pull/25)).
- **Checksum Parser, Signal Exit & Staged Tarball Parity (`src/verify.js`, `bin/mcptoolshop-launch.js`, `.github/workflows/release.yml`):** Hardened `parseChecksumsTxt` line parsing, propagated POSIX signal termination codes accurately, exposed direct CLI cache-inspection flags, and published the exact staged `.tgz` archive verified during CI ([#21](https://github.com/mcp-tool-shop-org/npm-launcher/pull/21), [#23](https://github.com/mcp-tool-shop-org/npm-launcher/pull/23)).

### Accessibility
- **Docs Light-Mode Contrast & Mobile Navigation (`site/`):** Restored Starlight light-mode contrast tokens, keyboard navigation, and 320px mobile reflow across the documentation site ([#20](https://github.com/mcp-tool-shop-org/npm-launcher/pull/20), [#22](https://github.com/mcp-tool-shop-org/npm-launcher/pull/22), [#24](https://github.com/mcp-tool-shop-org/npm-launcher/pull/24)).

## [1.2.1] - 2026-12-08

### Security

- **Input validation & path/URL hardening** (#15): added `validateConfig` and `assertSafeSegment` (`src/config.js`) and tightened path, lockfile, checksum, and HTTPS redirect handling across `src/cache.js`, `src/github.js`, `src/index.js`, `src/lock.js`, `src/verify.js`, and `bin/mcptoolshop-launch.js`.
- **Supply-chain & CI/CD hardening** (#14, #15, #16): pinned all GitHub Actions to commit SHAs, added Dependabot and `.github/workflows/scorecard.yml`, upgraded `release.yml` to immutable draft-first staging with SLSA build provenance, Cosign `.sigstore.json` bundles, and npm OIDC Trusted Publishing, updated `SECURITY.md`, and added OpenSSF Best Practices badge.
- **Site dependency audit fix** (#12): resolved npm audit vulnerabilities in `site/package-lock.json`.

### Added

- **Property-based fuzzing & lint gate** (#15): added `fast-check` fuzz tests (`test/fuzz/fuzz.property.test.js`), ESLint zero-warning configuration (`eslint.config.mjs`), `npm run verify`, and `CONTRIBUTING.md`.

### Changed

- **Atlas pin** (#11, #13): updated CI Atlas check to `@dogfood-lab/atlas@1.28.0` and refreshed repository map.

## [1.2.0] - 2026-10-22

### Changed

- **Through a wrapper, `--version`, `-V`, `--help` and `-h` reach the tool**
  (#6). 1.1.1 answered them before reading the wrapper's config, so
  `npx @mcptoolshop/<tool> --version` printed `mcptoolshop-launch 1.1.1`
  instead of the tool's version. Run on its own (no
  `MCPTOOLSHOP_LAUNCH_CONFIG`), the launcher still answers them itself.
  Wrappers with a `^1` range pick this up on their next install.

- **The tool sees its own name.** The binary is started with `argv[0]` set to
  the tool's name, so a tool's help reads `Usage: xrpl-lab ...` rather than
  `Usage: xrpl-lab-2.7.9-win-x64.exe ...`, the cached asset's file name. That
  only became visible once `--help` reached the tool.

### Added

- `--launcher-version` prints the launcher's version, with or without a
  wrapper.
- Seven pass-through tests (24 total), and a CI line-coverage floor at the
  measured level (target 90).

## [1.1.1] - 2026-03-25

### Added

- `--version` / `-V` flag — prints version and exits (works without config)
- `--help` / `-h` flag — full CLI usage documentation (works without config)
- CHANGELOG.md included in npm tarball
- 4 new CLI flag tests (17 total)

### Changed

- CI matrix updated from Node 18+22 to Node 20+22 (18 is EOL)
- CI now smoke-tests `--version` and `--help` flags

## [1.1.0] - 2026-03-02

### Added

- `--print-cache-path`: show where binaries are cached for this tool+version
- `--clear-cache`: remove cached binaries (useful for support + fresh re-download)

### Changed

- Example CI workflow: drop macos-13 (deprecated), add `--collect-submodules rich`, pin `pyinstaller>=6.9.0`

## [1.0.0] - 2026-03-02

### Added

- Platform detection for linux-x64, darwin-arm64, darwin-x64, win-x64
- SHA256 checksum verification against `checksums-<version>.txt`
- Local binary caching (`~/.cache/mcptoolshop/` / `%LOCALAPPDATA%`)
- Atomic writes: download to `.tmp`, verify, rename
- 30s timeout on all HTTPS requests
- File locking to prevent concurrent download races
- Quiet mode via `MCPTOOLSHOP_LAUNCHER_QUIET=1` or `config.quiet`
- Helpful error messages with platform hints and release page links
- 13 tests: verify, platform, cache, locking, integration flow
- Wrapper examples for sovereignty and xrpl-camp
- Reference PyInstaller CI workflow (`examples/ci/release-binaries.yml`)
