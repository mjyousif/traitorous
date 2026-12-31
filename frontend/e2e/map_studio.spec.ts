// @scenario map_studio
// @description Map & Nation Creator Studio: crop a region of the world, draw provinces magnetically (clicks and click-and-hold), change coastline detail, auto-fit labels in Cartography, set up nations and a designed flag, save, validate, playtest, reopen, publish, host a match on the map, rules lock and fork, on desktop and phone.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { ScenarioRecorder } from './helpers';

const stamp = Date.now().toString(36);
const DEMO_USER = {
  id: `local_studio_${stamp}`,
  email: `studio.${stamp}@e2e.test`,
  displayName: 'Cartographer',
  isLocalDemo: true,
  needsUsernameSetup: false,
};

const CROP = { minLon: -10, minLat: 30, maxLon: 40, maxLat: 48 };

/**
 * The default crop (the Mediterranean) cut into a grid of cells. Each cell is drawn once as land
 * and once as sea, so every shape is clipped to the coast and the cells share borders.
 */
const GRID_LON = [-10.5, 10, 25, 40.5];
const GRID_LAT = [48.5, 39, 29.5];
const LAND_NAMES = [
  ['GAUL', 'BALKANS', 'PONTUS'],
  ['ATLAS', 'LIBYA', 'LEVANT'],
];

const toUv = (lon: number, lat: number): [number, number] => [
  (lon - CROP.minLon) / (CROP.maxLon - CROP.minLon),
  (CROP.maxLat - lat) / (CROP.maxLat - CROP.minLat),
];

type DrawTool = 'draw-land' | 'draw-sea';

/** Draws one grid cell as a province with the magnetic tool: four clicks, then back to the first. */
async function drawCell(
  page: Page,
  col: number,
  row: number,
  tool: DrawTool,
  landName?: string,
) {
  await page.getByTestId(`studio-tool-${tool}`).click();
  const corners: [number, number][] = [
    [GRID_LON[col], GRID_LAT[row]],
    [GRID_LON[col + 1], GRID_LAT[row]],
    [GRID_LON[col + 1], GRID_LAT[row + 1]],
    [GRID_LON[col], GRID_LAT[row + 1]],
  ];
  const before = await page.locator('[data-studio-prov]').count();
  for (const [lon, lat] of corners) {
    await clickSvgUv(page, 'studio-canvas-svg', ...toUv(lon, lat));
  }
  await clickSvgUv(page, 'studio-canvas-svg', ...toUv(...corners[0]));
  // A cell with no land (or no water) is refused with a toast and nothing is drawn.
  await page.waitForTimeout(150);
  const after = await page.locator('[data-studio-prov]').count();
  if (after === before) {
    await page.getByTestId('studio-magnetic-cancel-btn').click();
    return false;
  }
  if (landName) {
    await page.locator('#studio-prov-name').fill(landName);
    await page.getByTestId('studio-prov-sc-checkbox').check();
  }
  return true;
}

/** Draws the whole Mediterranean grid, the land cells named and marked as supply centers. */
async function drawGrid(page: Page) {
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 3; col++) {
      await drawCell(page, col, row, 'draw-land', LAND_NAMES[row][col]);
      await drawCell(page, col, row, 'draw-sea');
    }
  }
}

const stages = (page: Page) =>
  page.getByRole('tablist', { name: 'Map Studio stages' });
const openStage = (page: Page, name: string) =>
  stages(page).getByRole('tab', { name }).click();

/** Adds a nation, whose ID must be its name, and removes the default nation `placeholder`. */
async function replaceNation(page: Page, placeholder: string, name: string) {
  const nations = page.getByTestId('studio-nations-inspector');
  await nations.getByLabel('New nation name').fill(name);
  await nations.getByRole('button', { name: 'Add Nation' }).click();
  await expect(
    nations.getByText(`Nation Details: ${name}`, { exact: true }),
  ).toBeVisible();
  await nations.getByLabel(`Remove ${placeholder}`).click();
}

/** Empties Min Lon and types a negative longitude, screenshots it, then restores the default. */
async function typeNegativeLongitude(page: Page, record: () => Promise<void>) {
  const minLon = page.getByLabel('Min Lon');
  await minLon.fill('');
  await minLon.pressSequentially('-12');
  await expect(minLon).toHaveValue('-12');
  await expect(page.getByTestId('world-bbox-readout')).toContainText('[-12.0,');
  await record();
  await minLon.fill(String(CROP.minLon));
}

/** Zooms in with the wheel, then swipes sideways, which must leave the zoom alone. */
async function swipeSideways(page: Page, canvasTestId: string) {
  const zoom = page.getByText(/^\d+%$/);
  await page.getByTestId(canvasTestId).hover();
  await page.mouse.wheel(0, -100);
  await expect(zoom).toHaveText('115%');
  await page.mouse.wheel(60, 0);
  // Nothing on screen marks a wheel event as handled, so give a wrong zoom time to show
  await page.waitForTimeout(300);
  await expect(zoom).toHaveText('115%');
}

/** Resolves normalized `(u, v)` coordinates inside an SVG element's current `viewBox`. */
async function resolveSvgUv(
  page: Page,
  svgTestId: string,
  u: number,
  v: number,
): Promise<{ left: number; top: number }> {
  const svg = page.getByTestId(svgTestId);
  return svg.evaluate(
    (el, at) => {
      const { x, y, width, height } = (el as SVGSVGElement).viewBox.baseVal;
      const matrix = (el as SVGSVGElement).getScreenCTM();
      if (!matrix) throw new Error('SVG is not drawn');
      const to = new DOMPoint(x + at.u * width, y + at.v * height);
      const { x: left, y: top } = to.matrixTransform(matrix);
      return { left, top };
    },
    { u, v },
  );
}

/** Clicks normalized `(u, v)` coordinates inside an SVG element's current `viewBox`. */
async function clickSvgUv(page: Page, svgTestId: string, u: number, v: number) {
  const point = await resolveSvgUv(page, svgTestId, u, v);
  await page.mouse.click(point.left, point.top);
}

/** Moves the pointer to normalized `(u, v)` coordinates inside an SVG element's current `viewBox`. */
async function moveSvgUv(page: Page, svgTestId: string, u: number, v: number) {
  const point = await resolveSvgUv(page, svgTestId, u, v);
  await page.mouse.move(point.left, point.top);
}

/** Clicks and holds to drag across normalized `(u, v)` waypoints inside an SVG element. */
async function dragSvgUvTrail(
  page: Page,
  svgTestId: string,
  waypoints: [number, number][],
) {
  if (waypoints.length === 0) return;
  const first = await resolveSvgUv(
    page,
    svgTestId,
    waypoints[0][0],
    waypoints[0][1],
  );
  await page.mouse.move(first.left, first.top);
  await page.mouse.down();
  for (let i = 1; i < waypoints.length; i++) {
    const pt = await resolveSvgUv(
      page,
      svgTestId,
      waypoints[i][0],
      waypoints[i][1],
    );
    await page.mouse.move(pt.left, pt.top, { steps: 10 });
  }
  await page.mouse.up();
}

/** Crops the default region and continues straight into Provinces. */
async function cropAndContinue(page: Page) {
  await expect(page.getByTestId('world-crop-workspace')).toBeVisible();
  const go = page.getByTestId('world-generate-silhouette-btn');
  await expect(go).toBeEnabled({ timeout: 15000 });
  await go.click();
  await expect(page.getByTestId('studio-provinces-inspector')).toBeVisible({
    timeout: 15000,
  });
}

test.describe('Scenario: Interactive Map & Nation Creator Studio', () => {
  test('full desktop authoring -> playtest -> publish -> host custom map + mobile parity', async ({
    browser,
  }) => {
    const recorder = new ScenarioRecorder('map_studio');
    const customMapName = `Mare Nostrum ${stamp}`;
    let customMapId = '';

    const desktopCtx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    await desktopCtx.addInitScript((user) => {
      localStorage.setItem('traitorous_local_auth_user', JSON.stringify(user));
    }, DEMO_USER);

    const page = await desktopCtx.newPage();
    recorder.attachListeners(page);

    try {
      await page.goto('/');
      await expect(page.getByTestId('lobby-tab-studio')).toBeVisible({
        timeout: 15000,
      });
      await recorder.recordStep(page, '01_lobby_with_studio_tab');

      // Open Map Creator Studio from Lobby
      await page.getByTestId('lobby-tab-studio').click();
      await expect(page.getByTestId('map-studio-page')).toBeVisible();

      // Studio opens on the crop, and nothing after it is open yet.
      await expect(page.getByTestId('world-crop-workspace')).toBeVisible();
      await expect(
        stages(page).getByRole('tab', { name: 'Nodes' }),
      ).toBeDisabled();
      await expect(
        page.getByTestId('world-generate-silhouette-btn'),
      ).toBeEnabled({ timeout: 15000 });
      await recorder.recordStep(page, '02_studio_crop_world');
      await typeNegativeLongitude(page, () =>
        recorder.recordStep(page, '02b_studio_negative_longitude'),
      );
      await swipeSideways(page, 'world-selector-svg');
      await recorder.recordStep(page, '02c_studio_sideways_swipe_keeps_zoom');
      await page.getByRole('button', { name: 'Reset view' }).click();

      // 0-node Silhouette handoff opens Borders directly with Magnetic Draw Land active.
      await page.getByTestId('world-generate-silhouette-btn').click();
      const zeroSend = page.getByTestId('silhouette-send-to-studio-btn');
      await expect(zeroSend).toBeEnabled({ timeout: 15000 });
      await zeroSend.click();
      await expect(page.getByTestId('studio-borders-inspector')).toBeVisible();
      await expect(
        page.getByTestId('studio-border-tool-draw-land'),
      ).toHaveAttribute('data-active', 'true');
      // Click-and-hold drag across Iberia to auto-drop a trail of magnetic dots, then hover near start.
      await dragSvgUvTrail(page, 'studio-canvas-svg', [
        [0.02, 0.25],
        [0.24, 0.3],
        [0.18, 0.62],
      ]);
      await moveSvgUv(page, 'studio-canvas-svg', 0.03, 0.6);
      await expect(
        page.getByTestId('studio-magnetic-active-bar'),
      ).toContainText('points placed');
      const droppedDots = await page
        .locator('[data-testid^="studio-magnetic-anchor-"]')
        .count();
      expect(droppedDots).toBeGreaterThanOrEqual(5);
      await recorder.recordStep(page, '02d_studio_magnetic_trace_desktop');
      // Connect back to the first dot to create the clipped Iberia province.
      await clickSvgUv(page, 'studio-canvas-svg', 0.02, 0.25);
      await expect(page.locator('[data-studio-prov="LAA"]')).toHaveCount(1);
      await expect(
        page.getByTestId('studio-border-selected-province-card'),
      ).toContainText('LAA');
      await recorder.recordStep(
        page,
        '02e_studio_magnetic_province_created_desktop',
      );

      // Return to Crop -> place full Mediterranean seed set for full match playtest.
      await page.getByTestId('studio-step-world-crop').click();
      await cropAndPlace(page, PROVINCES);
      await recorder.recordStep(page, '03_studio_provinces_placed');

      // Continue draws the borders and the connections between provinces (confirming replacement of the 1-province sketch).
      const next = page.getByTestId('silhouette-send-to-studio-btn');
      await expect(next).toBeEnabled({ timeout: 15000 });
      await next.click();
      await page.getByTestId('btn-confirm-modal-confirm').click();
      await expect(page.getByTestId('studio-canvas-svg')).toBeVisible();
      await expect(page.locator('[data-studio-prov]')).toHaveCount(
        PROVINCES.length,
      );
      const root = page.getByTestId('map-studio-page');
      customMapId = (await root.getAttribute('data-map-id')) ?? '';
      expect(customMapId).toMatch(/^mediterranean_[a-z0-9]+$/);
      await recorder.recordStep(page, '04_studio_nodes_stage');

      await openStage(page, 'Style');
      await page.getByRole('button', { name: 'Auto-fit labels' }).click();
      await recorder.recordStep(page, '04b_studio_auto_fit_labels');

      // Redraw the borders with another setting.
      await openStage(page, 'Borders');
      const borders = () =>
        page
          .locator('[data-studio-prov]')
          .evaluateAll((els) => els.map((el) => el.getAttribute('d')).join());
      const drawn = await borders();
      await page.getByTestId('studio-border-smoothing-slider').fill('0');
      await page.getByTestId('studio-generate-borders-btn').click();
      await expect.poll(borders).not.toBe(drawn);
      await recorder.recordStep(page, '05_studio_borders_redrawn');

      // Two nations with home centers, units and a designed flag. Nothing takes a file.
      // One is called USA, a name the rules engine allows as it is.
      await openStage(page, 'Nations');
      await page.locator('#studio-map-name').fill(customMapName);
      await replaceNation(page, 'Alpha', 'USA');
      const nations = page.getByTestId('studio-nations-inspector');
      const homes: [string, string[]][] = [
        ['USA', ['IBERIA', 'GAUL', 'NUMIDIA']],
        ['Omega', ['BALKANS', 'ANATOLIA', 'EGYPT']],
      ];
      for (const [nation, provinces] of homes) {
        await nations.getByText(nation, { exact: true }).first().click();
        for (const name of provinces) {
          for (const [select, add] of [
            ['Home supply center province', 'Add Home SC'],
            ['Starting unit province', '+ Unit'],
          ]) {
            const list = nations.getByLabel(select);
            const value = await list
              .locator('option', { hasText: name })
              .getAttribute('value');
            await list.selectOption(value);
            await nations.getByRole('button', { name: add }).click();
          }
        }
      }
      await nations
        .getByRole('button', { name: 'Apply Designed Flag' })
        .click();
      await expect(page.locator('input[type="file"]')).toHaveCount(0);
      await recorder.recordStep(page, '06_studio_nations_stage');

      // Save Draft, Run Full DATC Validation, and Launch Playtest in Live Sandbox
      await openStage(page, 'Publish');
      await expect(page.getByTestId('studio-publish-inspector')).toBeVisible();
      await page.getByTestId('studio-save-btn').click();
      await expect(page.getByTestId('toast-banner')).toContainText(
        customMapName,
        { timeout: 10000 },
      );

      await page.getByTestId('studio-validate-btn').click();
      await expect(page.getByTestId('studio-validation-ok')).toContainText(
        'DATC Engine & 4-Layer Pack Validated!',
        { timeout: 10000 },
      );
      await expect(page).toHaveURL(new RegExp(`/studio/${customMapId}$`));
      await recorder.recordStep(page, '07_studio_publish_validated');

      await page.getByTestId('studio-playtest-btn').click();
      await expect(page.getByTestId('return-to-studio-btn')).toBeVisible({
        timeout: 15000,
      });
      await expect(page.getByTestId('turn-history-select')).toContainText(
        'Spring 1901',
        { timeout: 10000 },
      );
      await expect(page.getByTestId('btn-adjudicate-phase')).toBeVisible({
        timeout: 10000,
      });
      await recorder.recordStep(page, '08_playtest_live_sandbox');

      // Adjudicate a turn in the custom map sandbox
      await page.getByTestId('btn-adjudicate-phase').click();
      await expect(page.getByTestId('turn-history-select')).toContainText(
        'Fall 1901',
        { timeout: 10000 },
      );
      await recorder.recordStep(page, '09_playtest_adjudicated');

      // Return to Studio, Publish to Lobby, and Host Match with This Map
      await page.getByTestId('return-to-studio-btn').click();
      const studioPage = page.getByTestId('map-studio-page');
      await expect(studioPage).toBeVisible({ timeout: 10000 });
      // The Studio reopens on a placeholder draft until the playtested map
      // loads; Publish stays disabled until then and must act on that map.
      await expect(studioPage).toHaveAttribute('data-map-id', customMapId, {
        timeout: 10000,
      });
      await expect(studioPage).toHaveAttribute('data-loading', 'false');
      await expect(studioPage).toHaveAttribute('data-map-id', customMapId);

      // A new browser tab has only the saved map, and can still redraw borders on its coastline.
      const freshPage = await desktopCtx.newPage();
      recorder.attachListeners(freshPage);
      await freshPage.goto(`/studio/${customMapId}`);
      await expect(freshPage.getByTestId('map-studio-page')).toHaveAttribute(
        'data-loading',
        'false',
        { timeout: 15000 },
      );
      await openStage(freshPage, 'Borders');
      await freshPage.getByTestId('studio-generate-borders-btn').click();
      await expect(freshPage.getByTestId('toast-banner')).toContainText(
        'Redrew the borders',
      );
      await recorder.recordStep(freshPage, '10_saved_map_borders_redrawn');
      await freshPage.close();

      await openStage(page, 'Publish');
      await page.getByTestId('studio-publish-btn').click();
      await expect(page.getByTestId('studio-host-custom-btn')).toBeVisible({
        timeout: 10000,
      });
      await recorder.recordStep(page, '11_studio_published');

      await page.getByTestId('studio-host-custom-btn').click();
      const newGame = page.getByTestId('new-game-page');
      await expect(newGame).toBeVisible({ timeout: 10000 });
      await expect(page).toHaveURL(/\/new$/);
      await expect(newGame.getByTestId('new-game-map-select')).toContainText(
        customMapName,
        { timeout: 10000 },
      );
      await page.getByTestId('new-game-category-players').click();
      await expect(newGame.getByTestId('new-game-players')).toContainText(
        'USA',
      );
      await expect(newGame.getByTestId('new-game-players')).toContainText(
        'Omega',
      );
      // At a glance shows the custom map's start; the host picks a country in the waiting room.
      await expect(newGame.getByTestId('new-game-glance')).toContainText(
        '1901',
      );
      await recorder.recordStep(page, '12_new_game_custom_map');

      await page.getByTestId('new-game-category-basics').click();
      await newGame.getByLabel('Game name').fill(`League ${stamp}`);
      await page.getByTestId('new-game-create').click();
      // The match opens in its waiting room, with the custom map's countries as seats.
      const room = page.getByTestId('waiting-room');
      await expect(room).toBeVisible({ timeout: 15000 });
      await expect(room.getByTestId('waiting-room-seats')).toContainText(
        'Omega',
      );
      await expect(room.getByTestId('waiting-room-glance')).toContainText(
        '1901',
      );
      await recorder.recordStep(page, '13_custom_map_waiting_room');

      // Reopen the now-in-use map in Studio: verify rules lock banner, disabled Delete, and Fork as v2
      await page.goto(`/studio/${customMapId}`);
      const lockedStudio = page.getByTestId('map-studio-page');
      await expect(lockedStudio).toHaveAttribute('data-map-id', customMapId, {
        timeout: 15000,
      });
      await expect(lockedStudio).toHaveAttribute('data-loading', 'false');
      await openStage(page, 'Nations');
      const lockBanner = page.getByTestId('studio-rules-lock-banner');
      await expect(lockBanner).toBeVisible();
      await expect(lockBanner).toHaveAttribute('data-dirty', 'false');
      await page.locator('#studio-victory-scs').fill('7');
      await expect(lockBanner).toHaveAttribute('data-dirty', 'true');
      await expect(page.getByTestId('studio-save-btn')).toBeDisabled();
      await recorder.recordStep(page, '14_studio_rules_locked_dirty_desktop');

      // Fork as New Version (v2) unlocks editing & re-enables Save Draft
      await page.getByTestId('studio-fork-version-btn').click();
      await expect(lockedStudio).toHaveAttribute(
        'data-map-id',
        `${customMapId}_v2`,
      );
      await expect(lockBanner).toHaveCount(0);
      await expect(page.getByTestId('studio-save-btn')).toBeEnabled();
      await recorder.recordStep(page, '15_studio_forked_v2_desktop');

      // Verify Mobile (390x844) Studio locked-map parity
      const mobileCtx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      });
      await mobileCtx.addInitScript((user) => {
        localStorage.setItem(
          'traitorous_local_auth_user',
          JSON.stringify(user),
        );
      }, DEMO_USER);
      const mobilePage = await mobileCtx.newPage();
      recorder.attachListeners(mobilePage);
      await mobilePage.goto(`/studio/${customMapId}`);
      await expect(mobilePage.getByTestId('map-studio-page')).toHaveAttribute(
        'data-loading',
        'false',
        { timeout: 15000 },
      );
      await expect(mobilePage.getByTestId('compact-top-bar')).toBeVisible();
      await openStage(mobilePage, 'Publish');
      await expect(
        mobilePage.getByTestId('studio-rules-lock-banner'),
      ).toBeVisible();
      await expect(mobilePage.getByTestId('studio-delete-btn')).toBeDisabled();
      await recorder.recordStep(mobilePage, '16_mobile_studio_locked_390x844');

      // The same flow on a phone, from the crop to redrawn borders
      await mobilePage.goto('/studio');
      await expect(mobilePage.getByTestId('compact-top-bar')).toBeVisible({
        timeout: 15000,
      });
      await expect(
        mobilePage.getByTestId('world-generate-silhouette-btn'),
      ).toBeEnabled({ timeout: 15000 });
      await recorder.recordStep(mobilePage, '17_mobile_crop_390x844');
      await typeNegativeLongitude(mobilePage, () =>
        recorder.recordStep(mobilePage, '17b_mobile_negative_longitude'),
      );

      // Verify 0-node magnetic border drawing on phone (390x844)
      await mobilePage.getByTestId('world-generate-silhouette-btn').click();
      const mobileZeroNext = mobilePage.getByTestId(
        'silhouette-send-to-studio-btn',
      );
      await expect(mobileZeroNext).toBeEnabled({ timeout: 15000 });
      await mobileZeroNext.click();
      await expect(
        mobilePage.getByTestId('studio-borders-inspector'),
      ).toBeVisible();
      await clickSvgUv(mobilePage, 'studio-canvas-svg', 0.03, 0.26);
      await clickSvgUv(mobilePage, 'studio-canvas-svg', 0.24, 0.31);
      await clickSvgUv(mobilePage, 'studio-canvas-svg', 0.22, 0.72);
      await expect(
        mobilePage.getByTestId('studio-magnetic-active-bar'),
      ).toContainText('3 points placed');
      await recorder.recordStep(
        mobilePage,
        '17c_mobile_magnetic_trace_390x844',
      );
      await mobilePage.getByTestId('studio-magnetic-close-btn').click();
      await expect(mobilePage.locator('[data-studio-prov="LAA"]')).toHaveCount(
        1,
      );
      await recorder.recordStep(
        mobilePage,
        '17d_mobile_magnetic_province_390x844',
      );

      await mobilePage.getByTestId('studio-step-world-crop').click();
      await cropAndPlace(mobilePage, PROVINCES.slice(0, 4));
      await recorder.recordStep(mobilePage, '18_mobile_placed_390x844');
      const mobileNext = mobilePage.getByTestId(
        'silhouette-send-to-studio-btn',
      );
      await expect(mobileNext).toBeEnabled({ timeout: 15000 });
      await mobileNext.click();
      await mobilePage.getByTestId('btn-confirm-modal-confirm').click();
      await openStage(mobilePage, 'Style');
      await mobilePage.getByRole('button', { name: 'Auto-fit labels' }).click();
      await recorder.recordStep(
        mobilePage,
        '18b_mobile_auto_fit_labels_390x844',
      );
      await openStage(mobilePage, 'Borders');
      await mobilePage.getByTestId('studio-generate-borders-btn').click();
      await expect(mobilePage.locator('[data-studio-prov]')).toHaveCount(4);
      await recorder.recordStep(mobilePage, '19_mobile_borders_390x844');
      await openStage(mobilePage, 'Nations');
      await replaceNation(mobilePage, 'Alpha', 'USA');
      await recorder.recordStep(mobilePage, '20_mobile_nations_390x844');
      await mobilePage.getByTestId('studio-library-btn').click();
      await expect(
        mobilePage.getByTestId('studio-library-modal'),
      ).toBeVisible();
      await recorder.recordStep(mobilePage, '21_mobile_library_390x844');
      await mobileCtx.close();

      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    } finally {
      await desktopCtx.close();
    }
  });
});
