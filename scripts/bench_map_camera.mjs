#!/usr/bin/env node
/**
 * Measure how smoothly the board pans and zooms, in Chrome and Firefox, with and without GPU
 * compositing (#621).
 *
 * Usage:
 *   node scripts/bench_map_camera.mjs --url http://localhost:4173 [options]
 *
 * Options:
 *   --url <base>        The app to measure (a `vite preview` of a production build is best).
 *   --browsers <list>   Comma-separated configs (default: all): chrome-gpu, chrome-cpu,
 *                       firefox-gpu, firefox-cpu.
 *   --themes <list>     Comma-separated themes (default: default,1901). The default theme draws the
 *                       Classic map look, the 1901 theme the Lamplit look.
 *   --runs <n>          Runs of each motion; the median run is reported (default: 3).
 *   --ms <n>            Length of each run in milliseconds (default: 1500).
 *   --out <file>        Also write the results as JSON.
 *   --shots <dir>       Save screenshots of each browser and theme at rest and zoomed in.
 *   --css <rules>       Extra CSS added to the page before measuring, to try a change quickly.
 *   --js-file <file>    A script run in the page (as an async function body) before measuring.
 *   --firefox <exe>     Firefox to drive (default: C:/Program Files/Mozilla Firefox/firefox.exe,
 *                       or the FIREFOX_BIN environment variable).
 *
 * Every config runs in a visible window (a headless browser has no display to pace frames
 * against), with a 1440x900 viewport at a device pixel ratio of 1.25. Each motion rewrites the
 * camera group's `transform` on every animation frame, as `useMapCamera.syncCameraDOM` does, and
 * times the frames:
 *
 * - pan:       the board slides in a circle at the home zoom.
 * - zoom:      the scale swings 20% either way about the home zoom.
 * - deep-pan:  the board slides at 3x zoom, where any raster art is magnified most.
 *
 * Chrome is the installed Google Chrome, through Playwright. `chrome-cpu` passes `--disable-gpu`
 * and `--disable-gpu-compositing`, and the script prints what chrome://gpu then says about
 * compositing, so a "gpu" run that fell back to software is caught.
 *
 * Firefox is the installed Firefox with a fresh profile, driven over WebDriver BiDi
 * (`--remote-debugging-port`). Playwright's own Firefox build does not pace `requestAnimationFrame`
 * by its software renderer, so its frame times don't show the lag players see. `firefox-cpu`
 * sets `layers.acceleration.disabled`, which is what turning off "Use hardware acceleration when
 * available" does, and gives software WebRender.
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);
const { chromium } = require(path.join(REPO_ROOT, 'frontend/node_modules/playwright'));

const VIEWPORT = { width: 1440, height: 900 };
const DPR = 1.25;
const CAMERA = '[data-testid="map-viewport-container"] svg > g[transform]';

function parseArgs(argv) {
  const args = {
    url: 'http://localhost:4173',
    browsers: ['chrome-gpu', 'chrome-cpu', 'firefox-gpu', 'firefox-cpu'],
    themes: ['default', '1901'],
    runs: 3,
    ms: 1500,
    out: null,
    shots: null,
    css: null,
    js: null,
    firefox: process.env.FIREFOX_BIN || 'C:/Program Files/Mozilla Firefox/firefox.exe',
  };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    const value = argv[i + 1];
    if (key === '--help') {
      console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0]);
      process.exit(0);
    }
    if (key === '--url') args.url = value;
    else if (key === '--browsers') args.browsers = value.split(',');
    else if (key === '--themes') args.themes = value.split(',');
    else if (key === '--runs') args.runs = Number(value);
    else if (key === '--ms') args.ms = Number(value);
    else if (key === '--out') args.out = value;
    else if (key === '--shots') args.shots = value;
    else if (key === '--css') args.css = value;
    else if (key === '--js-file') args.js = fs.readFileSync(value, 'utf8');
    else if (key === '--firefox') args.firefox = value;
    else throw new Error(`Unknown option ${key}`);
    i++;
  }
  return args;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// --- In-page functions (serialized into the page, so they use nothing from this module) -------

function setThemeInPage(theme) {
  const key = 'traitorous_display_prefs';
  let prefs = {};
  try {
    prefs = JSON.parse(localStorage.getItem(key) || '{}') || {};
  } catch {
    prefs = {};
  }
  localStorage.setItem(key, JSON.stringify({ ...prefs, theme }));
  return true;
}

function addCssInPage(css) {
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);
  return true;
}

function runScriptInPage(source) {
  // The bench's own --js-file, run as an async function body.
  return new Function(`return (async () => { ${source}\n })()`)().then(() => true);
}

function cameraReadyInPage(selector) {
  return Boolean(document.querySelector(selector));
}

function setCameraInPage({ selector, dx, dy, scale }) {
  const group = document.querySelector(selector);
  if (!group.dataset.benchHome) group.dataset.benchHome = group.getAttribute('transform');
  if (scale === null) {
    group.setAttribute('transform', group.dataset.benchHome);
    return true;
  }
  const m = group.dataset.benchHome.match(
    /translate\(([-\d.e]+),\s*([-\d.e]+)\)\s*scale\(([-\d.e]+)\)/,
  );
  const [x0, y0, z0] = [Number(m[1]), Number(m[2]), Number(m[3])];
  group.setAttribute('transform', `translate(${x0 + dx}, ${y0 + dy}) scale(${z0 * scale})`);
  return true;
}

/** Runs one motion and returns its frame intervals in milliseconds. */
function runMotionInPage({ selector, motion, ms }) {
  return new Promise((resolve) => {
    const group = document.querySelector(selector);
    const home = group.getAttribute('transform');
    const m = home.match(/translate\(([-\d.e]+),\s*([-\d.e]+)\)\s*scale\(([-\d.e]+)\)/);
    const [x0, y0, z0] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const intervals = [];
    let start = null;
    let last = null;
    const step = (now) => {
      if (start === null) start = now;
      if (last !== null) intervals.push(now - last);
      last = now;
      const t = (now - start) / 1000;
      let x = x0;
      let y = y0;
      let z = z0;
      if (motion === 'pan') {
        x = x0 + 120 * Math.cos(t * 4);
        y = y0 + 80 * Math.sin(t * 4);
      } else if (motion === 'zoom') {
        z = z0 * (1 + 0.2 * Math.sin(t * 4));
      } else if (motion === 'deep-pan') {
        z = z0 * 3;
        x = x0 - 600 + 60 * Math.cos(t * 4);
        y = y0 - 500 + 40 * Math.sin(t * 4);
      }
      group.setAttribute('transform', `translate(${x}, ${y}) scale(${z})`);
      if (now - start < ms) requestAnimationFrame(step);
      else {
        group.setAttribute('transform', home);
        resolve(intervals);
      }
    };
    requestAnimationFrame(step);
  });
}

// --- Drivers: each opens a page and offers goto / evaluate / screenshot / close --------------

async function chromeDriver(cpu) {
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: false,
    args: cpu ? ['--disable-gpu', '--disable-gpu-compositing'] : [],
  });
  const probe = await browser.newPage();
  let compositor = 'unknown';
  try {
    await probe.goto('chrome://gpu');
    await probe.waitForTimeout(1500);
    const text = await probe.evaluate(() => {
      // chrome://gpu draws into shadow roots; read every text node.
      const parts = [];
      const walk = (node) => {
        if (node.shadowRoot) walk(node.shadowRoot);
        for (const child of node.childNodes) {
          if (child.nodeType === Node.TEXT_NODE) parts.push(child.textContent);
          else walk(child);
        }
      };
      walk(document);
      return parts.join('|');
    });
    const match = text.match(/Compositing:\s*\|([^|]+)/);
    if (match) compositor = match[1].trim();
  } finally {
    await probe.close();
  }
  let context = null;
  let page = null;
  return {
    compositor,
    async open() {
      if (context) await context.close();
      context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: DPR });
      page = await context.newPage();
    },
    goto: (url) => page.goto(url, { waitUntil: 'load' }),
    evaluate: (fn, arg) => page.evaluate(fn, arg),
    screenshot: (file) => page.screenshot({ path: file }),
    close: () => browser.close(),
  };
}

/** A minimal WebDriver BiDi client over Node's built-in WebSocket. */
async function bidiConnect(url) {
  let socket = null;
  for (let attempt = 0; attempt < 60 && !socket; attempt++) {
    try {
      socket = await new Promise((resolve, reject) => {
        const ws = new WebSocket(url);
        ws.onopen = () => resolve(ws);
        ws.onerror = () => reject(new Error('not up yet'));
      });
    } catch {
      await sleep(500);
    }
  }
  if (!socket) throw new Error(`Could not reach Firefox at ${url}`);
  let nextId = 1;
  const pending = new Map();
  socket.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.type === 'error') reject(new Error(`${msg.error}: ${msg.message}`));
      else resolve(msg.result);
    }
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  return { send, close: () => socket.close() };
}

async function firefoxDriver(cpu, exe) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-ff-'));
  const prefs = {
    'layers.acceleration.disabled': cpu,
    'browser.shell.checkDefaultBrowser': false,
    'browser.aboutwelcome.enabled': false,
    'browser.startup.homepage_override.mstone': 'ignore',
    'datareporting.policy.dataSubmissionEnabled': false,
    'toolkit.telemetry.reportingpolicy.firstRun': false,
    'browser.tabs.warnOnClose': false,
  };
  fs.writeFileSync(
    path.join(profile, 'user.js'),
    Object.entries(prefs)
      .map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});`)
      .join('\n'),
  );
  const port = 9300 + Math.floor(Math.random() * 600);
  const proc = spawn(
    exe,
    ['-profile', profile, '-no-remote', '-new-instance', '--remote-debugging-port', String(port)],
    { stdio: 'ignore' },
  );
  const bidi = await bidiConnect(`ws://127.0.0.1:${port}/session`);
  await bidi.send('session.new', { capabilities: {} });
  const { context } = await bidi.send('browsingContext.create', { type: 'tab' });
  await bidi.send('browsingContext.setViewport', {
    context,
    viewport: VIEWPORT,
    devicePixelRatio: DPR,
  });
  const evaluate = async (fn, arg) => {
    const expression = `Promise.resolve((${fn.toString()})(${JSON.stringify(arg)})).then((r) => JSON.stringify(r))`;
    const result = await bidi.send('script.evaluate', {
      expression,
      target: { context },
      awaitPromise: true,
    });
    if (result.type === 'exception') {
      throw new Error(result.exceptionDetails?.text ?? 'script threw');
    }
    return JSON.parse(result.result.value);
  };
  return {
    compositor: cpu ? 'layers.acceleration.disabled = true' : 'default prefs',
    async open() {},
    goto: (url) => bidi.send('browsingContext.navigate', { context, url, wait: 'complete' }),
    evaluate,
    async screenshot(file) {
      const shot = await bidi.send('browsingContext.captureScreenshot', { context });
      fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
    },
    async close() {
      try {
        await bidi.send('browser.close', {});
      } catch {
        // Firefox may drop the socket while closing.
      }
      bidi.close();
      await sleep(1000);
      if (proc.exitCode === null) proc.kill();
      fs.rmSync(profile, { recursive: true, force: true });
    },
  };
}

// --- Measuring --------------------------------------------------------------------------------

async function openBoard(driver, base, theme, css, js) {
  await driver.open();
  await driver.goto(`${base}/`);
  await driver.evaluate(setThemeInPage, theme);
  await driver.goto(`${base}/?view=sandbox`);
  for (let i = 0; i < 60; i++) {
    if (await driver.evaluate(cameraReadyInPage, CAMERA)) break;
    await sleep(500);
  }
  if (css) await driver.evaluate(addCssInPage, css);
  if (js) await driver.evaluate(runScriptInPage, js);
  // Let the art, labels and pieces finish loading and the first paints settle.
  await sleep(4000);
}

function summarize(intervals) {
  // The first frames pay for layer setup; drop them.
  const kept = intervals.slice(5);
  const sorted = [...kept].sort((a, b) => a - b);
  const total = kept.reduce((s, v) => s + v, 0);
  const pick = (q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  return {
    fps: Math.round((kept.length / total) * 1000),
    median: Number(pick(0.5).toFixed(1)),
    p95: Number(pick(0.95).toFixed(1)),
  };
}

async function saveShots(driver, dir, label) {
  fs.mkdirSync(dir, { recursive: true });
  await driver.screenshot(path.join(dir, `${label}-rest.png`));
  await driver.evaluate(setCameraInPage, { selector: CAMERA, dx: -1500, dy: -900, scale: 4 });
  await sleep(1000);
  await driver.screenshot(path.join(dir, `${label}-zoom4x.png`));
  await driver.evaluate(setCameraInPage, { selector: CAMERA, dx: 0, dy: 0, scale: null });
  await sleep(500);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const results = [];
  for (const config of args.browsers) {
    const cpu = config.endsWith('-cpu');
    let driver;
    if (config.startsWith('chrome')) driver = await chromeDriver(cpu);
    else if (config.startsWith('firefox')) driver = await firefoxDriver(cpu, args.firefox);
    else throw new Error(`Unknown browser config ${config}`);
    try {
      console.log(`\n${config}: compositing = ${driver.compositor}`);
      for (const theme of args.themes) {
        await openBoard(driver, args.url, theme, args.css, args.js);
        if (args.shots) await saveShots(driver, args.shots, `${config}-${theme}`);
        for (const motion of ['pan', 'zoom', 'deep-pan']) {
          const runs = [];
          for (let r = 0; r < args.runs; r++) {
            const intervals = await driver.evaluate(runMotionInPage, {
              selector: CAMERA,
              motion,
              ms: args.ms,
            });
            runs.push(summarize(intervals));
            await sleep(300);
          }
          runs.sort((a, b) => a.fps - b.fps);
          const median = runs[Math.floor(runs.length / 2)];
          results.push({ config, compositor: driver.compositor, theme, motion, ...median });
          console.log(
            `  ${theme.padEnd(8)} ${motion.padEnd(9)} ${String(median.fps).padStart(4)} fps` +
              `  median ${median.median} ms  p95 ${median.p95} ms`,
          );
        }
      }
    } finally {
      await driver.close();
    }
  }
  if (args.out) {
    fs.mkdirSync(path.dirname(path.resolve(args.out)), { recursive: true });
    fs.writeFileSync(args.out, `${JSON.stringify(results, null, 2)}\n`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
