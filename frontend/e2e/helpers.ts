import { expect, type Locator, type Page } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';

export interface ScenarioTelemetry {
  scenario: string;
  timestamp: string;
  steps: { step: number; name: string; screenshot: string }[];
  consoleErrors: string[];
  pageErrors: string[];
  status: 'PASSED' | 'FAILED';
}

export class ScenarioRecorder {
  private scenarioName: string;
  private artifactDir: string;
  private stepCount: number = 0;
  private telemetry: ScenarioTelemetry;

  constructor(scenarioName: string) {
    this.scenarioName = scenarioName;
    this.artifactDir = path.resolve(
      process.cwd(),
      '../artifacts/e2e',
      scenarioName,
    );
    if (!fs.existsSync(this.artifactDir)) {
      fs.mkdirSync(this.artifactDir, { recursive: true });
    }
    this.telemetry = {
      scenario: scenarioName,
      timestamp: new Date().toISOString(),
      steps: [],
      consoleErrors: [],
      pageErrors: [],
      status: 'PASSED',
    };
  }

  attachListeners(page: Page) {
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        // Ignore expected favicon or harmless warning noise
        if (!text.includes('favicon.ico') && !text.includes('[vite]')) {
          this.telemetry.consoleErrors.push(text);
        }
      }
    });

    page.on('pageerror', (err) => {
      this.telemetry.pageErrors.push(err.message);
      this.telemetry.status = 'FAILED';
    });
  }

  /**
   * Saves a screenshot of the step. `E2E_SCREENSHOTS=0` (the runner's `--no-screenshots`, used on
   * CI) skips the picture and its settle time, since Playwright captures one on failure anyway.
   */
  async recordStep(
    page: Page,
    stepName: string,
    { settleMs = 300 }: { settleMs?: number } = {},
  ): Promise<string> {
    this.stepCount += 1;
    const sanitizedName = stepName.toLowerCase().replace(/[^a-z0-9_-]/g, '_');
    const filename = `step_${String(this.stepCount).padStart(2, '0')}_${sanitizedName}.png`;
    const fullPath = path.join(this.artifactDir, filename);
    if (process.env.E2E_SCREENSHOTS === '0') return fullPath;

    // Let the last paint (and any transition the app does not drop under reduced motion) settle.
    await page.waitForTimeout(settleMs);
    await page.screenshot({ path: fullPath, fullPage: false });

    this.telemetry.steps.push({
      step: this.stepCount,
      name: stepName,
      screenshot: fullPath,
    });

    return fullPath;
  }

  finalize(status: 'PASSED' | 'FAILED') {
    const hasPageErrors = this.telemetry.pageErrors.length > 0;
    const finalStatus: 'PASSED' | 'FAILED' =
      status === 'FAILED' || this.telemetry.status === 'FAILED' || hasPageErrors
        ? 'FAILED'
        : 'PASSED';
    this.telemetry.status = finalStatus;
    const summaryPath = path.join(this.artifactDir, 'summary.json');
    fs.writeFileSync(
      summaryPath,
      JSON.stringify(this.telemetry, null, 2),
      'utf-8',
    );
    if (status === 'PASSED' && hasPageErrors) {
      throw new Error(
        `Scenario ${this.scenarioName} encountered uncaught pageerror(s): ${this.telemetry.pageErrors.join('; ')}`,
      );
    }
  }
}

/**
 * Waits until an element stops moving: its box is the same on two animation frames in a row.
 * Use it after a slide or resize instead of a fixed sleep, before clicking by position.
 */
export async function waitForSettled(locator: Locator) {
  await locator.waitFor({ state: 'visible' });
  await expect
    .poll(() =>
      locator.evaluate(
        (el) =>
          new Promise<boolean>((resolve) => {
            const box = () => JSON.stringify(el.getBoundingClientRect());
            const before = box();
            requestAnimationFrame(() =>
              requestAnimationFrame(() => resolve(box() === before)),
            );
          }),
      ),
    )
    .toBe(true);
}

/** The page fits its viewport: nothing scrolls sideways. */
export async function expectNoSidewaysScroll(page: Page) {
  const widths = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    inner: window.innerWidth,
  }));
  expect(widths.scroll).toBe(widths.inner);
}

/**
 * Sets the page's text size to `scale` of normal, as Android's font-size setting does
 * (1.5 for 150%; 1 restores it), and waits for the layout to settle.
 */
export async function setTextScale(page: Page, scale: number) {
  await page.evaluate(async (scale) => {
    document.documentElement.style.fontSize =
      scale === 1 ? '' : `${scale * 100}%`;
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    );
  }, scale);
}

/**
 * Nothing inside `testId` runs past the viewport's left or right edge. Reads element boxes
 * rather than `scrollWidth`, which a clipping ancestor can keep at the viewport width while
 * a phone's visual viewport still pans sideways (#712).
 */
export async function expectNothingPastSideEdges(page: Page, testId: string) {
  const overflowing = await page.evaluate((testId) => {
    const width = document.documentElement.clientWidth;
    const scope = document.querySelector(`[data-testid="${testId}"]`);
    return [...(scope?.querySelectorAll('*') ?? [])]
      .map((el) => ({ el, box: el.getBoundingClientRect() }))
      .filter(({ box }) => box.right > width + 0.5 || box.left < -0.5)
      .map(({ el, box }) => {
        const id = el.getAttribute('data-testid');
        return `${el.tagName.toLowerCase()}${id ? `[${id}]` : ''} ${Math.round(box.left)}–${Math.round(box.right)}px`;
      });
  }, testId);
  expect(overflowing).toEqual([]);
}

/** Where the phone's order sheet stands: `peek`, `half` or `full`. */
export async function sheetSnap(page: Page): Promise<string | null> {
  return page
    .locator('[data-testid="macro-sidebar"]')
    .getAttribute('data-snap');
}

/** A phone browser context (390×844, touch), as every phone step uses. */
export const PHONE = {
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
};

export const DEFAULT_E2E_API_URL =
  process.env.E2E_API_URL || 'http://localhost:8000';

export async function seedScenario(
  scenarioId: string,
  gameId: string,
  activePower?: string,
  apiBase: string = DEFAULT_E2E_API_URL,
) {
  const payload: Record<string, string> = {
    scenario_id: scenarioId,
    game_id: gameId,
  };
  if (activePower) {
    payload.active_power = activePower;
  }
  const res = await fetch(`${apiBase}/api/test/seed`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(
      `Failed to seed scenario '${scenarioId}' (${res.status}): ${errText}`,
    );
  }
  return await res.json();
}

/**
 * Places one unit through the Direct-Edit commit (POST /api/admin/board-edit), the only admin
 * route that adds units. Whatever stood in the province is replaced.
 */
export async function spawnUnit(
  power: string,
  unitType: 'A' | 'F',
  province: string,
  gameId: string,
  apiBase: string = DEFAULT_E2E_API_URL,
) {
  const stateRes = await fetch(`${apiBase}/api/game?game_id=${gameId}`);
  if (!stateRes.ok) {
    throw new Error(
      `Board read failed (${stateRes.status}): ${await stateRes.text()}`,
    );
  }
  const { state } = await stateRes.json();
  const prov = province.toUpperCase();
  const units = (state.units as Array<Record<string, unknown>>).filter(
    (u) => u.province !== prov,
  );
  units.push({
    id: `${power.slice(0, 3)}_${unitType}_${prov}`,
    power,
    unit_type: unitType,
    province: prov,
    coast: null,
    is_dislodged: false,
  });
  const res = await fetch(`${apiBase}/api/admin/board-edit?game_id=${gameId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      expected_revision: state.board_revision ?? state.state_revision,
      expected_season: state.season,
      expected_year: state.year,
      expected_phase: state.phase,
      units,
      ownership: state.ownership,
      // The guest acts as the admin, so the warning it logs is acknowledged for this viewer.
      user_id: 'guest',
    }),
  });
  if (!res.ok) {
    throw new Error(`Spawn failed (${res.status}): ${await res.text()}`);
  }
  return await res.json();
}

/** Sets one unit's order through the API, as if its player had made it. */
export async function postOrder(
  order: Record<string, unknown>,
  gameId: string,
  apiBase: string = DEFAULT_E2E_API_URL,
) {
  const res = await fetch(`${apiBase}/api/order?game_id=${gameId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ order: { is_explicit: true, ...order } }),
  });
  if (!res.ok)
    throw new Error(`Order failed (${res.status}): ${await res.text()}`);
}

/** Resolves the current phase through the API. */
export async function resolvePhase(
  gameId: string,
  apiBase: string = DEFAULT_E2E_API_URL,
) {
  const res = await fetch(`${apiBase}/api/adjudicate?game_id=${gameId}`, {
    method: 'POST',
  });
  if (!res.ok)
    throw new Error(`Adjudication failed (${res.status}): ${await res.text()}`);
}

/**
 * Spring 1901 resolved: France and Germany both moved to Burgundy and bounced, and England
 * sailed into the North Sea. The game is left on Fall 1901 Movement.
 */
export async function playBurgundyBounce(gameId: string) {
  await seedScenario('standard_1901', gameId, 'FRANCE');
  const army = { unit_type: 'A', order_type: 'MOVE', target: 'BUR' };
  await postOrder(
    { ...army, unit_id: 'FRA_A_PAR', power: 'FRANCE', origin: 'PAR' },
    gameId,
  );
  await postOrder(
    { ...army, unit_id: 'GER_A_MUN', power: 'GERMANY', origin: 'MUN' },
    gameId,
  );
  await postOrder(
    {
      unit_id: 'ENG_F_LON',
      power: 'ENGLAND',
      unit_type: 'F',
      origin: 'LON',
      order_type: 'MOVE',
      target: 'NTH',
    },
    gameId,
  );
  await resolvePhase(gameId);
}

/**
 * Clicks (or, with `tap`, taps) a province on the map the way a player would: at a point
 * inside its own shape that nothing else (a unit, a star, a name) covers. The middle of a
 * province's box can fall in a neighbour, so a plain `click()` on its path is not safe.
 */
export async function clickProvince(
  page: Page,
  provinceId: string,
  { tap = false }: { tap?: boolean } = {},
) {
  const shape = page.locator(
    `[data-testid="province-path"][data-province-id="${provinceId}"]`,
  );
  await shape.waitFor({ state: 'visible' });
  const point = await shape.evaluate((el) => {
    const path = el as SVGPathElement;
    const ctm = path.getScreenCTM();
    if (!ctm) return null;
    const toUser = ctm.inverse();
    const box = path.getBoundingClientRect();
    const midX = box.x + box.width / 2;
    const midY = box.y + box.height / 2;
    const steps = 24;
    const candidates: [number, number][] = [];
    for (let i = 1; i < steps; i++) {
      for (let j = 1; j < steps; j++) {
        candidates.push([
          box.x + (box.width * i) / steps,
          box.y + (box.height * j) / steps,
        ]);
      }
    }
    candidates.sort(
      ([ax, ay], [bx, by]) =>
        Math.hypot(ax - midX, ay - midY) - Math.hypot(bx - midX, by - midY),
    );
    for (const [x, y] of candidates) {
      const user = new DOMPoint(x, y).matrixTransform(toUser);
      if (!path.isPointInFill(user)) continue;
      if (document.elementFromPoint(x, y) !== path) continue;
      return { x, y };
    }
    return null;
  });
  if (!point) {
    throw new Error(`No uncovered point inside ${provinceId} to click`);
  }
  if (tap) await page.touchscreen.tap(point.x, point.y);
  else await page.mouse.click(point.x, point.y);
}

/** Heights of the visible Diplomatic Standing rows, rounded to whole pixels. */
export async function standingRowHeights(page: Page): Promise<number[]> {
  return page
    .locator('[data-testid="power-standing-card"]:visible')
    .evaluateAll((cards) => cards.map((c) => Math.round(c.getBoundingClientRect().height)));
}
