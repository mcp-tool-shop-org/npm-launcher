"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

const SITE_DIR = path.resolve(__dirname, "..", "site");
const HANDBOOK_DIR = path.join(SITE_DIR, "src", "content", "docs", "handbook");

function relativeLuminance(hex) {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  assert.ok(m, `Expected 6-digit hex color, got ${hex}`);
  const channels = [m[1], m[2], m[3]].map((part) => {
    const s = Number.parseInt(part, 16) / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(hexA, hexB) {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

test("handbook ASCII diagrams use aria-hidden pre inside figure with figcaption (WCAG 1.1.1)", () => {
  const gettingStarted = fs.readFileSync(
    path.join(HANDBOOK_DIR, "getting-started.md"),
    "utf8",
  );
  assert.match(gettingStarted, /<figure>\s*<pre aria-hidden="true"><code>/s);
  assert.match(gettingStarted, /<\/code><\/pre>\s*<figcaption>[^<]+/s);

  const mdFiles = fs.readdirSync(HANDBOOK_DIR).filter((f) => f.endsWith(".md"));
  assert.ok(mdFiles.length > 0, "Expected handbook markdown files");

  for (const file of mdFiles) {
    const body = fs.readFileSync(path.join(HANDBOOK_DIR, file), "utf8");
    const fencedBlocks = body.match(/```[\s\S]*?```/g) || [];
    for (const block of fencedBlocks) {
      assert.doesNotMatch(
        block,
        /[┌┐└┘├┤┬┴┼─│═║╔╗╚╝╠╣╦╩╬]|^\s*\+--/m,
        `${file} contains an unlabelled ASCII diagram in a plain fenced code block`,
      );
    }
  }
});

test("Starlight control borders meet 3:1 WCAG 1.4.11 contrast in dark and light themes", () => {
  const css = fs.readFileSync(
    path.join(SITE_DIR, "src", "styles", "starlight-custom.css"),
    "utf8",
  );

  const darkBlock = /:root\[data-theme="dark"\]\s*\{([^}]*)\}/.exec(css);
  assert.ok(darkBlock, "Missing dark theme rule in starlight-custom.css");
  const darkEdge = /--control-edge:\s*(#[0-9a-fA-F]{6})\s*;/.exec(darkBlock[1]);
  assert.ok(darkEdge, "Missing --control-edge in dark theme");
  for (const bg of ["#09090b", "#18181b"]) {
    const ratio = contrastRatio(darkEdge[1], bg);
    assert.ok(
      ratio >= 3.0,
      `Dark --control-edge ${darkEdge[1]} on ${bg} has contrast ${ratio.toFixed(2)}:1 (< 3:1)`,
    );
  }

  const lightBlock = /:root\[data-theme="light"\]\s*\{([^}]*)\}/.exec(css);
  assert.ok(lightBlock, "Missing light theme rule in starlight-custom.css");
  const lightEdge = /--control-edge:\s*(#[0-9a-fA-F]{6})\s*;/.exec(lightBlock[1]);
  assert.ok(lightEdge, "Missing --control-edge in light theme");
  for (const bg of ["#edeef3", "#f6f7f9", "#ffffff"]) {
    const ratio = contrastRatio(lightEdge[1], bg);
    assert.ok(
      ratio >= 3.0,
      `Light --control-edge ${lightEdge[1]} on ${bg} has contrast ${ratio.toFixed(2)}:1 (< 3:1)`,
    );
  }

  assert.match(css, /site-search button\[data-open-modal\][\s\S]*border-color:\s*var\(--control-edge\)/);
  assert.match(css, /mobile-starlight-toc \.toggle[\s\S]*border-color:\s*var\(--control-edge\)/);
  assert.match(css, /\.pagination-links a[\s\S]*border-color:\s*var\(--control-edge\)/);
  assert.match(css, /#starlight__search\s*\{[^}]*--pagefind-ui-border:\s*var\(--control-edge\)/);
});

test("scrollable Starlight handbook tables wire keyboard tabindex and focus outline (WCAG 2.1.1)", () => {
  const astroConfig = fs.readFileSync(path.join(SITE_DIR, "astro.config.mjs"), "utf8");
  const head = fs.readFileSync(path.join(SITE_DIR, "src", "HandbookHead.astro"), "utf8");
  const scrolling = fs.readFileSync(path.join(SITE_DIR, "src", "scrolling.ts"), "utf8");
  const css = fs.readFileSync(
    path.join(SITE_DIR, "src", "styles", "starlight-custom.css"),
    "utf8",
  );

  assert.match(astroConfig, /Head:\s*['"]\.\/src\/HandbookHead\.astro['"]/);
  assert.match(astroConfig, /customCss:\s*\[\s*['"]\.\/src\/styles\/starlight-custom\.css['"]\s*\]/);
  assert.match(head, /import\s*\{\s*enableScrolling\s*\}\s*from\s*['"]\.\/scrolling['"]/);
  assert.match(head, /enableScrolling\(['"]\.sl-markdown-content table['"]\)/);
  assert.match(scrolling, /new ResizeObserver/);
  assert.match(scrolling, /target\.scrollWidth > target\.clientWidth/);
  assert.match(scrolling, /setAttribute\(['"]tabindex['"],\s*['"]0['"]\)/);
  assert.match(scrolling, /removeAttribute\(['"]tabindex['"]\)/);
  assert.match(css, /\.sl-markdown-content table\[tabindex="0"\]:focus-visible\s*\{[^}]*outline:/);
});
