/**
 * Generates Traitorous brand icon assets in frontend/public/:
 *   - favicon.ico (16x16 + 32x32 PNG-in-ICO)
 *   - apple-touch-icon.png (180x180)
 *   - og-image.png (1200x630)
 *
 * Usage (from frontend/):
 *   node scripts/generate-brand-assets.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(__dirname, '../public');

const MARK_PATHS = `
  <circle cx="27" cy="41" r="14" fill="none" stroke="currentColor" stroke-width="4" />
  <circle cx="27" cy="41" r="3.5" fill="currentColor" />
  <path
    d="M27 27v28M13 41h28M17.1 31.1l19.8 19.8M36.9 31.1L17.1 50.9"
    stroke="currentColor"
    stroke-width="2.1"
    stroke-linecap="round"
  />
  <path d="M18 41L5 52.5V55h6l11-9.5z" fill="currentColor" />
  <path d="M31.5 16.5l5 1-2.5 22h-4.5z" fill="currentColor" />
  <path d="M20.5 29.5L57 15.5l2 5.2L22.5 34.5z" fill="currentColor" />
  <path d="M34 30.5l17-6.5 1.2 3-17 6.5z" fill="currentColor" />
`;

/** Pack PNG buffers into a multi-size .ico file (PNG-encoded entries). */
function buildIco(entries) {
  const headerSize = 6;
  const dirEntrySize = 16;
  const dirSize = headerSize + dirEntrySize * entries.length;

  const header = Buffer.alloc(headerSize);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // ICO type
  header.writeUInt16LE(entries.length, 4);

  let offset = dirSize;
  const dirs = [];
  const images = [];

  for (const { size, png } of entries) {
    const dir = Buffer.alloc(dirEntrySize);
    dir.writeUInt8(size >= 256 ? 0 : size, 0);
    dir.writeUInt8(size >= 256 ? 0 : size, 1);
    dir.writeUInt8(0, 2); // palette
    dir.writeUInt8(0, 3); // reserved
    dir.writeUInt16LE(1, 4); // color planes
    dir.writeUInt16LE(32, 6); // bpp
    dir.writeUInt32LE(png.length, 8);
    dir.writeUInt32LE(offset, 12);
    offset += png.length;
    dirs.push(dir);
    images.push(png);
  }

  return Buffer.concat([header, ...dirs, ...images]);
}

async function launchBrowser() {
  const channel = process.env.PLAYWRIGHT_CHANNEL;
  if (channel === 'none' || channel === 'chromium') {
    return chromium.launch();
  }
  return chromium.launch({ channel: channel || 'chrome' });
}

async function renderPng(page, width, height, html, { omitBackground = false } = {}) {
  await page.setViewportSize({ width, height });
  await page.setContent(html, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  return page.screenshot({ type: 'png', omitBackground });
}

async function main() {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ deviceScaleFactor: 1 });

    const faviconHtml = (size) => `<!doctype html>
      <html><body style="margin:0;background:transparent;display:flex;align-items:center;justify-content:center;width:${size}px;height:${size}px;">
        <svg viewBox="0 0 64 64" width="${size}" height="${size}" style="color:#d4a349;">
          ${MARK_PATHS}
        </svg>
      </body></html>`;

    const png16 = await renderPng(page, 16, 16, faviconHtml(16), {
      omitBackground: true,
    });
    const png32 = await renderPng(page, 32, 32, faviconHtml(32), {
      omitBackground: true,
    });
    fs.writeFileSync(
      path.join(publicDir, 'favicon.ico'),
      buildIco([
        { size: 16, png: png16 },
        { size: 32, png: png32 },
      ]),
    );

    const appleTouchHtml = `<!doctype html>
      <html><body style="margin:0;width:180px;height:180px;background:#14171c;display:flex;align-items:center;justify-content:center;">
        <div style="width:124px;height:124px;border-radius:28px;background:linear-gradient(135deg,#c8963e 0%,#8f6319 100%);display:flex;align-items:center;justify-content:center;box-shadow:0 8px 24px rgba(200,150,62,0.32);">
          <svg viewBox="0 0 64 64" width="84" height="84" style="color:#14171c;">
            ${MARK_PATHS}
          </svg>
        </div>
      </body></html>`;
    const applePng = await renderPng(page, 180, 180, appleTouchHtml);
    fs.writeFileSync(path.join(publicDir, 'apple-touch-icon.png'), applePng);

    const ogHtml = `<!doctype html>
      <html>
        <head>
          <link rel="preconnect" href="https://fonts.googleapis.com" />
          <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
          <link href="https://fonts.googleapis.com/css2?family=Cinzel:wght@700;800&family=Inter:wght@400;500;600&display=swap" rel="stylesheet" />
        </head>
        <body style="margin:0;width:1200px;height:630px;background:radial-gradient(circle at 30% 42%,rgba(200,150,62,0.16) 0%,rgba(20,23,28,0) 58%),#14171c;color:#f1ede4;display:flex;align-items:center;justify-content:center;font-family:'Inter',sans-serif;position:relative;overflow:hidden;">
          <div style="position:absolute;inset:24px;border:1px solid rgba(200,150,62,0.28);border-radius:16px;pointer-events:none;"></div>
          <div style="display:flex;align-items:center;gap:48px;padding:0 72px;">
            <div style="width:184px;height:184px;border-radius:36px;background:linear-gradient(135deg,#c8963e 0%,#8f6319 100%);display:flex;align-items:center;justify-content:center;box-shadow:0 14px 40px rgba(200,150,62,0.35);flex-shrink:0;">
              <svg viewBox="0 0 64 64" width="124" height="124" style="color:#14171c;">
                ${MARK_PATHS}
              </svg>
            </div>
            <div style="display:flex;flex-direction:column;gap:14px;">
              <div style="font-size:18px;letter-spacing:0.22em;text-transform:uppercase;color:#d4a349;font-weight:600;">
                Standard 1901 Europe
              </div>
              <div style="font-family:'Cinzel',serif;font-size:82px;font-weight:800;letter-spacing:0.08em;line-height:1;color:#f5e6c8;">
                TRAITOROUS
              </div>
              <div style="font-size:26px;color:#94a3b8;font-weight:400;max-width:620px;line-height:1.35;">
                Tactical Diplomacy war room for multiplayer campaigns and solo sandboxing.
              </div>
            </div>
          </div>
        </body>
      </html>`;
    const ogPng = await renderPng(page, 1200, 630, ogHtml);
    fs.writeFileSync(path.join(publicDir, 'og-image.png'), ogPng);

    console.log('Generated brand assets in', publicDir);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
