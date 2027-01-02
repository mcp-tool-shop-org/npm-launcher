---
title: Getting Started
description: Install npm-launcher and understand the basic flow for distributing binaries via npm.
sidebar:
  order: 1
---

npm-launcher is a library for **wrapper packages**. End users install the wrapper (e.g. `npx @mcptoolshop/sovereignty`), not npm-launcher directly.

## Install

Add npm-launcher as a dependency in your wrapper package:

```bash
npm install @mcptoolshop/npm-launcher
```

## How it works

Here is the full lifecycle when a user runs your wrapper:

<figure>
<pre aria-hidden="true"><code>npx @mcptoolshop/sovereignty tutorial
        |
        v
  wrapper sets config JSON
        |
        v
  npm-launcher resolves platform (linux-x64, darwin-arm64, etc.)
        |
        v
  checks local cache (~/.cache/mcptoolshop/&lt;tool&gt;/&lt;version&gt;/)
        |
        +-- cached --&gt; run binary
        |
        +-- not cached:
             fetch checksums-&lt;version&gt;.txt from GitHub Release
             download &lt;tool&gt;-&lt;version&gt;-&lt;os&gt;-&lt;arch&gt;[.exe]
             verify SHA256
             cache + chmod +x
             run binary</code></pre>
<figcaption>Launcher lifecycle: invoking the wrapper sets the config JSON, npm-launcher resolves the current OS and CPU architecture and checks the local cache directory; a cache hit runs the binary directly, while a cache miss fetches <code>checksums-&lt;version&gt;.txt</code> from GitHub Releases, downloads the platform binary, verifies its SHA-256 digest, marks it executable in the cache, and runs it.</figcaption>
</figure>

## Supported platforms

| Platform      | Asset suffix          |
|---------------|-----------------------|
| Linux x64     | `<tool>-<ver>-linux-x64`     |
| macOS ARM64   | `<tool>-<ver>-darwin-arm64`  |
| macOS x64     | `<tool>-<ver>-darwin-x64`    |
| Windows x64   | `<tool>-<ver>-win-x64.exe`  |

## CLI flags

npm-launcher answers these flags itself:

| Flag | Description |
|------|-------------|
| `--launcher-version` | Print the launcher version and exit, with or without a wrapper |
| `--version`, `-V` | Print the launcher version and exit, only when run on its own (no config) |
| `--help`, `-h` | Show the launcher's usage, only when run on its own (no config) |
| `--print-cache-path` | Show where binaries are cached for the configured tool |
| `--clear-cache` | Remove cached binaries for the configured tool |

Through a wrapper, every other argument goes to the tool, `--version` and `--help` included (since 1.2.0), so `npx @mcptoolshop/<tool> --version` prints the tool's version. The tool sees its own name as `argv[0]`, so its help reads `Usage: <tool> ...` rather than the cached file name. The cache management flags require a configured wrapper.

## Quick example

A minimal wrapper package has three files: `package.json`, a bin script, and a dependency on npm-launcher. See the [Wrapper Guide](/npm-launcher/handbook/wrapper-guide/) for the complete walkthrough.
