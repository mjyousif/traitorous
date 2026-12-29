// @scenario display_settings
// @description Display Settings, every section once on desktop and phone: the map options button under Fit Map with smooth zoom easing the zoom buttons (#678) and the choice kept after a reload, Spacing, the Notifications tab's sound switches (#552), the army and fleet mark tiles beside the piece preview (#521), territory names as abbreviations, and the unit size slider resizing pieces and orders with Reset.
// @alias unit_size
// @alias map_options
import { expect, type Page, test } from './fixtures';
import { postOrder, ScenarioRecorder } from './helpers';
import { createSandbox, openSandbox, type SandboxBoard } from './sandbox';

/** The zoom the camera last wrote on the map (`translate(x, y) scale(zoom)`). */
async function cameraZoom(page: Page): Promise<number> {
  const transform = await page
    .locator('[data-testid="map-camera-group"]')
    .getAttribute('transform');
  return Number(/scale\(([\d.]+)\)/.exec(transform ?? '')?.[1] ?? Number.NaN);
}

/** Zoom figures the camera writes over the next `ms`, one per animation frame. */
function sampleZoom(page: Page, ms: number): Promise<number[]> {
  return page.evaluate(
    (duration) =>
      new Promise<number[]>((resolve) => {
        const group = document.querySelector(
          '[data-testid="map-camera-group"]',
        );
        const seen: number[] = [];
        const start = performance.now();
        const tick = () => {
          const t = group?.getAttribute('transform') ?? '';
          seen.push(Number(/scale\(([\d.]+)\)/.exec(t)?.[1]));
          if (performance.now() - start < duration) requestAnimationFrame(tick);
          else resolve(seen);
        };
        tick();
      }),
    ms,
  );
}

async function openDisplaySettings(page: Page) {
  await page.getByTestId('account-menu-trigger').click();
  await page.getByTestId('account-menu-display-settings').click();
  const modal = page.getByTestId('display-settings-modal');
  await expect(modal).toBeVisible();
  return modal;
}

/** A sandbox board with France's Paris army ordered to Burgundy, so orders show on the map. */
async function openBoardWithOrder(page: Page): Promise<SandboxBoard> {
  const board = await createSandbox('standard_1901', 'FRANCE');
  await postOrder(
    {
      unit_id: 'FRA_A_PAR',
      power: 'FRANCE',
      unit_type: 'A',
      origin: 'PAR',
      order_type: 'MOVE',
      target: 'BUR',
    },
    board.gameId,
  );
  await openSandbox(page, board);
  await page.waitForSelector('[data-testid="unit-token"]', { timeout: 15000 });
  // The land is painted just after the pieces arrive, and a zoom in that moment can skip frames.
  await page.waitForSelector('[data-testid="painted-map"]', { timeout: 15000 });
  return board;
}

/** Damped zoom multiplier matching `computeDampedZoomScale` for the rounded camera percent. */
function dampedZoomScale(zoom: number): number {
  const reported = Math.max(Math.round(zoom * 100), 100) / 100;
  return reported <= 1 ? 1 : reported ** -0.35;
}

/** Reads the numeric `scale(...)` factor from an SVG element's `transform` attribute. */
async function readSvgScale(
  locator: ReturnType<Page['locator']>,
): Promise<number> {
  const transform = await locator.getAttribute('transform');
  if (!transform) return 1;
  return Number(/scale\(([\d.]+)\)/.exec(transform)?.[1] ?? Number.NaN);
}

/** Unit size: each size scales the pieces, stars and the orders layer, and Reset undoes it. */
async function checkUnitSize(page: Page, rec: ScenarioRecorder, label: string) {
  const paris = page.locator('[data-testid="unit-token"][data-province="PAR"]');
  const orders = page.locator('.tactical-vectors-layer');
  const emptyStar = page.locator('.supply-centers-layer > g > g').first();
  const zoomScale = dampedZoomScale(await cameraZoom(page));
  const openBoardTab = async () => {
    const modal = await openDisplaySettings(page);
    await modal.getByTestId('display-category-board').click();
    await modal.getByTestId('display-unit-size').scrollIntoViewIfNeeded();
    return modal;
  };
  for (const size of [200, 75]) {
    const modal = await openBoardTab();
    await modal.getByTestId('display-unit-size').fill(String(size));
    const expectedPiece = (size / 100) * zoomScale;
    await expect.poll(() => readSvgScale(paris)).toBeCloseTo(expectedPiece, 4);
    await expect(orders).toHaveAttribute('transform', /^scale\(/);
    await expect
      .poll(() => readSvgScale(emptyStar))
      .toBeCloseTo(0.65 * expectedPiece, 4);
    await rec.recordStep(page, `${label}_unit_size_${size}_settings`);
    await page.getByTestId('display-settings-done').click();
    await rec.recordStep(page, `${label}_unit_size_${size}_map`);
  }
  const modal = await openBoardTab();
  await modal.getByRole('button', { name: 'Reset' }).click();
  const expectedReset = 1.55 * zoomScale;
  await expect.poll(() => readSvgScale(paris)).toBeCloseTo(expectedReset, 4);
  await expect(orders).toHaveAttribute('transform', /^scale\(/);
  await expect
    .poll(() => readSvgScale(emptyStar))
    .toBeCloseTo(0.65 * expectedReset, 4);
  await rec.recordStep(page, `${label}_unit_size_reset_settings`);
  await page.getByTestId('display-settings-done').click();
  await rec.recordStep(page, `${label}_unit_size_reset_map`);
}

test.describe('Display Settings', () => {
  test('every section on desktop', async ({ page }) => {
    const rec = new ScenarioRecorder('display_settings');
    rec.attachListeners(page);

    try {
      const board = await openBoardWithOrder(page);

      // 1. Map options under Fit Map. Smooth zoom is on by default: one click passes through
      //    in-between zooms.
      const bar = page.getByTestId('map-camera-bar');
      await expect(
        bar.getByRole('button', { name: 'Map options' }),
      ).toBeVisible();
      await rec.recordStep(page, 'camera_bar_with_map_options');
      const before = await cameraZoom(page);
      await bar.getByRole('button', { name: 'Zoom In' }).click();
      const eased = await sampleZoom(page, 400);
      const target = eased[eased.length - 1];
      expect(target).toBeCloseTo(before * 1.5, 2);
      expect(
        eased.filter((z) => z > before + 0.01 && z < target - 0.01).length,
      ).toBeGreaterThan(0);
      if (target > 1) {
        const paris = page.locator(
          '[data-testid="unit-token"][data-province="PAR"]',
        );
        await expect
          .poll(() => readSvgScale(paris))
          .toBeCloseTo(1.55 * dampedZoomScale(target), 3);
      }
      await rec.recordStep(page, 'zoomed_in_smoothly');

      // The panel opens beside the bar with the option on; off, the next click jumps.
      await bar.getByRole('button', { name: 'Map options' }).click();
      const panel = page.getByRole('dialog', { name: 'Map options' });
      const toggle = panel.getByRole('checkbox', { name: /Smooth zoom/ });
      await expect(toggle).toBeChecked();
      await rec.recordStep(page, 'map_options_panel_open');
      await toggle.click();
      await expect(toggle).not.toBeChecked();
      await page.keyboard.press('Escape');
      await expect(panel).toHaveCount(0);
      const fromZoom = await cameraZoom(page);
      await bar.getByRole('button', { name: 'Zoom Out' }).click();
      expect(await cameraZoom(page)).toBeCloseTo(fromZoom / 1.5, 2);

      // Fit Map goes back to the desktop home it started at (the phone's Fit is in mobile, #731).
      await bar.getByRole('button', { name: 'Zoom In' }).click();
      await bar.getByRole('button', { name: 'Fit Map' }).click();
      await expect.poll(() => cameraZoom(page)).toBeCloseTo(before, 3);
      await rec.recordStep(page, 'fit_map_home');

      // The choice is saved: after a reload Display Settings shows it off, and turning it
      // on there turns it on in the panel too.
      await page.reload();
      await openSandbox(page, board);
      await page.waitForSelector('[data-testid="unit-token"]', {
        timeout: 15000,
      });
      let modal = await openDisplaySettings(page);
      const modalToggle = modal.getByRole('checkbox', { name: /Smooth zoom/ });
      await expect(modalToggle).not.toBeChecked();
      await modalToggle.click();
      await expect(modalToggle).toBeChecked();
      await expect(modal.getByTestId('scroll-action-auto')).toBeChecked();
      await rec.recordStep(page, 'display_settings_map_group');
      const scrollZoom = modal.getByTestId('scroll-action-zoom');
      const scrollPan = modal.getByTestId('scroll-action-pan');
      await scrollPan.scrollIntoViewIfNeeded();
      await scrollZoom.click();
      await expect(scrollZoom).toBeChecked();
      await modal.getByTestId('scroll-action-auto').click();
      await expect(modal.getByTestId('scroll-action-auto')).toBeChecked();
      await rec.recordStep(page, 'display_settings_scroll_action');
      await page.getByTestId('display-settings-done').click();
      await bar.getByRole('button', { name: 'Map options' }).click();
      await expect(toggle).toBeChecked();
      await page.keyboard.press('Escape');

      // 2. Spacing: Compact tightens the unit rows.
      modal = await openDisplaySettings(page);
      await expect(
        modal.getByRole('heading', { name: 'Display Settings' }),
      ).toBeVisible();
      await modal.getByRole('radio', { name: 'Compact', exact: true }).click();
      await expect(
        page.locator('[data-testid="unit-compact-row"]').first(),
      ).toBeVisible();
      await rec.recordStep(page, 'spacing_compact');
      await modal.getByRole('radio', { name: 'Normal', exact: true }).click();

      // 3. Notifications: a master switch, one switch per match event, and when they play.
      await modal.getByTestId('display-category-notifications').click();
      const soundMaster = modal.getByRole('checkbox', {
        name: /Sound effects/,
      });
      const anonSwitch = modal.getByRole('checkbox', {
        name: /Anonymous message/,
      });
      await soundMaster.scrollIntoViewIfNeeded();
      await expect(soundMaster).toBeChecked();
      await expect(anonSwitch).toBeEnabled();
      const alwaysRadio = modal.getByRole('radio', { name: /^Always/ });
      await alwaysRadio.scrollIntoViewIfNeeded();
      await expect(alwaysRadio).toBeChecked();
      await rec.recordStep(page, 'sound_settings');
      await soundMaster.click();
      await expect(anonSwitch).toBeDisabled();
      await soundMaster.click();
      await modal
        .getByRole('radio', { name: /^Only in a background tab/ })
        .click();
      await alwaysRadio.click();

      // 4. Board Appearance: every unit mark is a tile, the preview card shows the chosen one,
      //    and abbreviations relabel the map's land and sea names.
      await modal.getByTestId('display-category-board').click();
      const piecePreview = modal
        .getByTestId('piece-preview-card')
        .getByRole('img');
      await modal.getByTestId('display-unit-mark-vehicles').click();
      await expect(piecePreview).toHaveAttribute('data-unit-mark', 'vehicles');
      await rec.recordStep(page, 'unit_mark_tiles');
      await modal.getByTestId('display-unit-mark-icons').click();
      await expect(piecePreview).toHaveAttribute('data-unit-mark', 'icons');
      await modal.getByRole('radio', { name: /Abbreviations/ }).click();
      const mapNames = page.locator('.authentic-names-layer');
      await expect(mapNames.getByText('MAO', { exact: true })).toBeVisible();
      await expect(mapNames.getByText('BUR', { exact: true })).toBeVisible();
      await expect(mapNames.getByText('Burgundy', { exact: true })).toHaveCount(
        0,
      );
      await rec.recordStep(page, 'territory_names_abbreviated');
      await modal.getByRole('radio', { name: /Full names/ }).click();
      await expect(
        mapNames.getByText('Burgundy', { exact: true }),
      ).toBeVisible();
      await page.getByTestId('display-settings-done').click();

      // 5. Unit size.
      await checkUnitSize(page, rec, 'desktop');

      rec.finalize('PASSED');
    } catch (err) {
      rec.finalize('FAILED');
      throw err;
    }
  });

  test.describe('on a phone', () => {
    test.use({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });

    test('every section on a phone', async ({ page }) => {
      const rec = new ScenarioRecorder('display_settings_phone');
      rec.attachListeners(page);

      try {
        await openBoardWithOrder(page);

        // 1. The account menu opens Display Settings and closes itself.
        await page.getByTestId('account-menu-trigger').tap();
        await expect(page.getByTestId('account-menu-panel')).toBeVisible();
        await page.getByTestId('account-menu-display-settings').tap();
        await expect(page.getByTestId('account-menu-panel')).toHaveCount(0);
        const modal = page.getByTestId('display-settings-modal');
        await expect(modal).toBeVisible();
        await expect(
          modal.getByRole('checkbox', { name: /Smooth zoom/ }),
        ).toBeChecked();
        await expect(modal.getByTestId('scroll-action-auto')).toBeChecked();
        await rec.recordStep(page, 'phone_display_settings_map_group');

        // 2. The per-event sound switches fit the phone modal.
        await modal.getByTestId('display-category-notifications').tap();
        const soundSwitch = modal.getByRole('checkbox', {
          name: /Host action/,
        });
        await soundSwitch.scrollIntoViewIfNeeded();
        await expect(soundSwitch).toBeVisible();
        await rec.recordStep(page, 'phone_sound_settings');

        // The unit mark tiles stack under the preview and take a tap.
        await modal.getByTestId('display-category-board').tap();
        const tankTile = modal.getByTestId('display-unit-mark-vehicles');
        await tankTile.scrollIntoViewIfNeeded();
        await tankTile.tap();
        await expect(
          modal.getByTestId('piece-preview-card').getByRole('img'),
        ).toHaveAttribute('data-unit-mark', 'vehicles');
        await rec.recordStep(page, 'phone_unit_mark_tiles');
        await modal.getByTestId('display-unit-mark-icons').tap();
        await page.getByTestId('display-settings-done').tap();
        await expect(modal).toHaveCount(0);

        // 3. The phone's zoom buttons ease too.
        const before = await cameraZoom(page);
        await page.getByRole('button', { name: 'Zoom in' }).click();
        const eased = await sampleZoom(page, 400);
        const target = eased[eased.length - 1];
        expect(target).toBeGreaterThan(before);
        expect(eased.some((z) => z > before + 0.01 && z < target - 0.01)).toBe(
          true,
        );
        if (target > 1) {
          const paris = page.locator(
            '[data-testid="unit-token"][data-province="PAR"]',
          );
          await expect
            .poll(() => readSvgScale(paris))
            .toBeCloseTo(1.55 * dampedZoomScale(target), 3);
        }
        await rec.recordStep(page, 'phone_zoomed_in');

        // 4. Unit size.
        await checkUnitSize(page, rec, 'phone');

        rec.finalize('PASSED');
      } catch (err) {
        rec.finalize('FAILED');
        throw err;
      }
    });
  });
});
