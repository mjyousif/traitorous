import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const argv = process.argv.slice(2);
const inputPath = argv[0];
if (!inputPath) {
  console.error('Usage: node scripts/map_border_bridge.mjs <input.json|dir> [--mode A|B|C] [--silhouette <svg|png>] [--seed 42] [--out <out.json>]');
  process.exit(1);
}

function getArg(flag, fallback = null) {
  const idx = argv.indexOf(flag);
  return idx >= 0 && idx + 1 < argv.length ? argv[idx + 1] : fallback;
}

const modeFlag = (getArg('--mode', 'A') || 'A').toUpperCase();
const silPath = getArg('--silhouette');
const seed = Number(getArg('--seed', '42')) || 42;
const outPath = getArg('--out');

const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')), '..');
const require = createRequire(path.join(repoRoot, 'frontend/package.json'));
const { createServer } = require('vite');

function loadInputBundle(target) {
  const resolved = path.resolve(target);
  if (fs.statSync(resolved).isDirectory()) {
    return {
      manifest: JSON.parse(fs.readFileSync(path.join(resolved, 'manifest.json'), 'utf8')),
      nodes: JSON.parse(fs.readFileSync(path.join(resolved, 'nodes.json'), 'utf8')),
      geometry: JSON.parse(fs.readFileSync(path.join(resolved, 'geometry.json'), 'utf8')),
      style: JSON.parse(fs.readFileSync(path.join(resolved, 'style.json'), 'utf8')),
    };
  }
  return JSON.parse(fs.readFileSync(resolved, 'utf8'));
}

async function rasterizeSilhouette(file, vb, terrainMod) {
  const grid = terrainMod.createTerrainMask(vb, 0, 240);
  try {
    const { chromium } = require('playwright');
    let browser;
    try {
      browser = await chromium.launch({ headless: true });
    } catch {
      browser = await chromium.launch({ channel: 'chrome', headless: true });
    }
    const page = await browser.newPage({ viewport: { width: grid.width, height: grid.height } });
    const ext = path.extname(file).toLowerCase();
    const dataUrl =
      ext === '.svg'
        ? `data:image/svg+xml;base64,${fs.readFileSync(file).toString('base64')}`
        : `data:image/${ext === '.png' ? 'png' : 'jpeg'};base64,${fs.readFileSync(file).toString('base64')}`;
    const rgba = await page.evaluate(async ({ url, w, h }) => {
      const img = new Image();
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0, w, h);
      return Array.from(ctx.getImageData(0, 0, w, h).data);
    }, { url: dataUrl, w: grid.width, h: grid.height });
    await browser.close();
    return terrainMod.classifyRgbaBuffer(new Uint8ClampedArray(rgba), grid);
  } catch {
    if (!file.toLowerCase().endsWith('.svg')) {
      throw new Error('Playwright Chromium is required to rasterize raster PNG/JPG silhouettes.');
    }
    const svgText = fs.readFileSync(file, 'utf8');
    const rects = [...svgText.matchAll(/<rect[^>]*x="([^"]+)"[^>]*y="([^"]+)"[^>]*width="([^"]+)"[^>]*height="([^"]+)"[^>]*fill="([^"]+)"/gi)];
    for (let gy = 0; gy < grid.height; gy++) {
      const py = vb.y + ((gy + 0.5) / grid.height) * vb.height;
      for (let gx = 0; gx < grid.width; gx++) {
        const px = vb.x + ((gx + 0.5) / grid.width) * vb.width;
        for (const m of rects) {
          const [rx, ry, rw, rh, fill] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), m[5].toLowerCase()];
          if (px >= rx && px <= rx + rw && py >= ry && py <= ry + rh) {
            grid.data[gy * grid.width + gx] = fill.includes('ff0000') ? 2 : fill.includes('00ff00') ? 1 : 0;
          }
        }
      }
    }
    return grid;
  }
}

const server = await createServer({
  root: path.join(repoRoot, 'frontend'),
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'silent',
});

try {
  const { synthesizeBordersForDraft } = await server.ssrLoadModule('/src/utils/studio/borderPipeline.ts');
  const { edgesFromNodeLayer } = await server.ssrLoadModule('/src/utils/studio/planarGraph.ts');
  const terrainMod = await server.ssrLoadModule('/src/utils/studio/terrainMask.ts');

  const raw = loadInputBundle(inputPath);
  const nodePositions = { ...(raw.nodePositions ?? {}) };
  for (const pid of Object.keys(raw.nodes.provinces)) {
    if (!nodePositions[pid] && raw.style?.provinces?.[pid]?.unit) {
      const [x, y] = raw.style.provinces[pid].unit;
      nodePositions[pid] = { x, y };
    }
  }
  const draft = {
    manifest: raw.manifest,
    nodes: raw.nodes,
    geometry: raw.geometry ?? { provinces: {}, impassableShapes: [] },
    style: raw.style,
    openings: raw.openings ?? { openings: [] },
    nodePositions,
    edges: edgesFromNodeLayer(raw.nodes),
    meta: { authorId: null, isPublic: false, isBundled: false, updatedAt: null },
    isNewUnsaved: true,
  };

  const maskGrid = silPath ? await rasterizeSilhouette(path.resolve(silPath), draft.manifest.viewBox, terrainMod) : null;
  const workflowMode = modeFlag === 'B' ? 'mask-auto-graph' : modeFlag === 'C' ? 'mask-edge-locked' : 'graph-organic';
  const result = synthesizeBordersForDraft(
    draft,
    { workflowMode, style: 'organic', smoothing: 2, organicJitter: 0.15, coastRoughness: 0.6, inlandMeander: 0.35, curveSmoothing: 1, straightSeaLanes: true, seed, autoPlaceAnchors: true },
    maskGrid,
  );

  const output = {
    manifest: draft.manifest,
    nodes: result.nodes ?? draft.nodes,
    geometry: result.geometry,
    style: { ...draft.style, provinces: result.provinceStyles },
    openings: draft.openings,
  };
  const serialized = JSON.stringify(output, null, 2);
  if (outPath) {
    fs.writeFileSync(path.resolve(outPath), serialized, 'utf8');
    console.log(result.summary);
  } else {
    console.log(serialized);
  }
} finally {
  await server.close();
}
