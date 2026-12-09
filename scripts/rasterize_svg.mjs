#!/usr/bin/env node
/**
 * Rasterize an SVG file to PNG using Playwright's Chrome, sized to its viewBox.
 *
 * Usage:
 *   node scripts/rasterize_svg.mjs --in <input.svg> --out <output.png> [options]
 *
 * Options:
 *   --in <path>        Input SVG file (required).
 *   --out <path>       Output PNG file (required).
 *   --scale <n>        deviceScaleFactor (default: 2).
 *   --width <n>        Override viewport width in CSS px (default: viewBox width).
 *   --height <n>       Override viewport height in CSS px (default: viewBox height).
 *   --css <rules>      Extra CSS rules appended inside <style>.
 *   --css-file <path>  File containing extra CSS rules appended inside <style>.
 */

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);
const { chromium } = require(
  path.join(REPO_ROOT, 'frontend/node_modules/playwright'),
);

function parseArgs(argv) {
  const args = {
    inFile: null,
    outFile: null,
    scale: 2,
    width: null,
    height: null,
    css: '',
  };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (key === '--help') {
      console.log(
        fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0],
      );
      process.exit(0);
    }
    const value = argv[i + 1];
    if (value === undefined) {
      throw new Error(`Missing value for ${key}`);
    }
    if (key === '--in') args.inFile = value;
    else if (key === '--out') args.outFile = value;
    else if (key === '--scale') args.scale = Number(value);
    else if (key === '--width') args.width = Number(value);
    else if (key === '--height') args.height = Number(value);
    else if (key === '--css') args.css += `\n${value}`;
    else if (key === '--css-file')
      args.css += `\n${fs.readFileSync(value, 'utf8')}`;
    else throw new Error(`Unknown option ${key}`);
    i++;
  }
  if (!args.inFile || !args.outFile) {
    throw new Error('--in and --out are required');
  }
  if (!Number.isFinite(args.scale) || args.scale <= 0) {
    throw new Error(`Invalid --scale: ${args.scale}`);
  }
  return args;
}

function parseViewBoxSize(svgText) {
  const openTag = svgText.match(/<svg\b[^>]*>/i);
  if (!openTag) {
    throw new Error('Input file has no <svg> element');
  }
  const vb = openTag[0].match(/\bviewBox\s*=\s*["']([^"']+)["']/i);
  if (!vb) {
    throw new Error('Input <svg> has no viewBox attribute');
  }
  const parts = vb[1].trim().split(/[\s,]+/).map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
    throw new Error(`Invalid viewBox: ${vb[1]}`);
  }
  return {
    width: Math.round(parts[2]),
    height: Math.round(parts[3]),
  };
}

function resolveChannel() {
  const raw = process.env.PLAYWRIGHT_CHANNEL;
  if (raw === undefined) return 'chrome';
  const lower = raw.toLowerCase();
  if (lower === 'none' || lower === 'chromium' || lower === '') {
    return undefined;
  }
  return raw;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const svgText = fs.readFileSync(args.inFile, 'utf8');
  const vbSize = parseViewBoxSize(svgText);
  const width = args.width ?? vbSize.width;
  const height = args.height ?? vbSize.height;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error(`Invalid dimensions: ${width}x${height}`);
  }

  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
  html, body {
    margin: 0;
    padding: 0;
    width: ${width}px;
    height: ${height}px;
    overflow: hidden;
  }
  body > svg {
    display: block;
    width: ${width}px;
    height: ${height}px;
  }
  ${args.css}
</style>
</head>
<body>${svgText}</body>
</html>`;

  const channel = resolveChannel();
  const browser = await chromium.launch({
    ...(channel ? { channel } : {}),
    headless: true,
  });
  try {
    const context = await browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: args.scale,
    });
    const page = await context.newPage();
    await page.setContent(html, { waitUntil: 'load' });
    fs.mkdirSync(path.dirname(path.resolve(args.outFile)), { recursive: true });
    await page.screenshot({ path: args.outFile });
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
