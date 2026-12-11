// @scenario display_settings
// @description Display Settings, every section once on desktop and phone: the map options button under Fit Map with smooth zoom easing the zoom buttons (#678) and the choice kept after a reload, Spacing, the Notifications tab's sound switches (#552), the piece style preview (#521), territory names as abbreviations, and the unit size slider resizing pieces and orders with Reset.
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
  return board;
}

/** Unit size: each size scales the pieces, stars and the orders layer, and Reset undoes it. */
async function checkUnitSize(page: Page, rec: ScenarioRecorder, label: string) {
  const paris = page.locator('[data-testid="unit-token"][data-province="PAR"]');
  const orders = page.locator('.tactical-vectors-layer');
  const emptyStar = page.locator('.supply-centers-layer > g > g').first();
  const openBoardTab = async () => {
    const modal = await openDisplaySettings(page);
    await modal.getByTestId('display-category-board').click();
    await modal.getByTestId('display-unit-size').scrollIntoViewIfNeeded();
    return modal;
  };
  for (const size of [200, 75]) {
    const modal = await openBoardTab();
    await modal.getByTestId('display-unit-size').fill(String(size));
    await expect(paris).toHaveAttribute(
      'transform',
      new RegExp(`scale\\(${size / 100}\\)$`),
    );
    await expect(orders).toHaveAttribute('transform', /^scale\(/);
    await expect(emptyStar).toHaveAttribute(
      'transform',
      `scale(${0.65 * (size / 100)})`,
    );
    await rec.recordStep(page, `${label}_unit_size_${size}_settings`);
    await page.getByTestId('display-settings-done').click();
    await rec.recordStep(page, `${label}_unit_size_${size}_map`);
  }
  const modal = await openBoardTab();
  await modal.getByRole('button', { name: 'Reset' }).click();
  await expect(paris).toHaveAttribute('transform', /scale\(1\.55\)$/);
  await expect(orders).toHaveAttribute('transform', /^scale\(/);
  await expect(emptyStar).toHaveAttribute('transform', `scale(${0.65 * 1.55})`);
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
      expect(target).toBeCloseTo(before + 0.4, 2);
      expect(
        eased.filter((z) => z > before + 0.01 && z < target - 0.01).length,
      ).toBeGreaterThan(0);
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
      expect(await cameraZoom(page)).toBeCloseTo(fromZoom - 0.4, 2);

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
      await rec.recordStep(page, 'display_settings_map_group');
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

      // 4. Board Appearance: the preview card shows the piece style under the pointer before
      //    it is chosen, and abbreviations relabel the map's land and sea names.
      await modal.getByTestId('display-category-board').click();
      await modal.getByTestId('display-piece-style-select').click();
      const piecePreview = modal
        .getByTestId('piece-preview-card')
        .getByRole('img');
      await modal.getByTestId('display-piece-style-seated').hover();
      await expect(piecePreview).toHaveAttribute(
        'data-piece-style',
        'seated',
      );
      await rec.recordStep(page, 'piece_style_preview');
      await modal.getByTestId('display-piece-style-seated').click();
      await expect(piecePreview).toHaveAttribute('data-piece-style', 'seated');
      await page.getByTestId('display-settings-done').click();
      await expect(
        page.locator(
          '[data-testid="unit-token"][data-province="PAR"] g[transform="translate(9.4, 9.4)"]',
        ),
      ).toHaveCount(1);
      await rec.recordStep(page, 'desktop_star_seat_map');
      const reopened = await openDisplaySettings(page);
      await reopened.getByTestId('display-category-board').click();
      await reopened.getByTestId('display-piece-style-select').click();
      await reopened.getByTestId('display-piece-style-compact').click();
      await expect(
        reopened.getByTestId('piece-preview-card').getByRole('img'),
      ).toHaveAttribute('data-piece-style', 'compact');
      await reopened.getByRole('radio', { name: /Abbreviations/ }).click();
      const mapNames = page.locator('.authentic-names-layer');
      await expect(mapNames.getByText('MAO', { exact: true })).toBeVisible();
      await expect(mapNames.getByText('BUR', { exact: true })).toBeVisible();
      await expect(mapNames.getByText('Burgundy', { exact: true })).toHaveCount(
        0,
      );
      await rec.recordStep(page, 'territory_names_abbreviated');
      await reopened.getByRole('radio', { name: /Full names/ }).click();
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
        await rec.recordStep(page, 'phone_display_settings_map_group');

        // 2. The per-event sound switches fit the phone modal.
        await modal.getByTestId('display-category-notifications').tap();
        const soundSwitch = modal.getByRole('checkbox', {
          name: /Host action/,
        });
        await soundSwitch.scrollIntoViewIfNeeded();
        await expect(soundSwitch).toBeVisible();
        await rec.recordStep(page, 'phone_sound_settings');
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
        await rec.recordStep(page, 'phone_zoomed_in');

        // 4. Unit size.
        await checkUnitSize(page, rec, 'phone');

        // 5. Star seat on the phone map.
        const boardModal = await openDisplaySettings(page);
        await boardModal.getByTestId('display-category-board').tap();
        await boardModal.getByTestId('display-piece-style-select').click();
        await boardModal.getByTestId('display-piece-style-seated').click();
        await page.getByTestId('display-settings-done').tap();
        await expect(
          page.locator(
            '[data-testid="unit-token"][data-province="PAR"] g[transform="translate(9.4, 9.4)"]',
          ),
        ).toHaveCount(1);
        await rec.recordStep(page, 'phone_star_seat_map');

        rec.finalize('PASSED');
      } catch (err) {
        rec.finalize('FAILED');
        throw err;
      }
    });
  });
});
