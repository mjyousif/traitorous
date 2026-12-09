// @scenario map_options
// @description The map options button under Fit Map: its panel, smooth zoom easing the zoom buttons (#678), the choice kept after a reload, and the same option in Display settings on desktop and phone.
import { expect, type Page, test } from '@playwright/test';
import { ScenarioRecorder } from './helpers';
import { createSandbox, openSandbox } from './sandbox';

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
  return page.getByTestId('display-settings-modal');
}

test.describe('Map options', () => {
  test('eases the zoom buttons, and keeps the choice', async ({ page }) => {
    const recorder = new ScenarioRecorder('map_options');
    recorder.attachListeners(page);

    try {
      const board = await createSandbox('standard_1901', 'FRANCE');
      await openSandbox(page, board);
      await page.waitForSelector('[data-testid="unit-token"]', {
        timeout: 15000,
      });
      const bar = page.getByTestId('map-camera-bar');
      await expect(
        bar.getByRole('button', { name: 'Map options' }),
      ).toBeVisible();
      await recorder.recordStep(page, 'camera_bar_with_map_options');

      // Smooth zoom is on by default: one click passes through in-between zooms.
      const before = await cameraZoom(page);
      await bar.getByRole('button', { name: 'Zoom In' }).click();
      const eased = await sampleZoom(page, 400);
      const target = eased[eased.length - 1];
      expect(target).toBeCloseTo(before + 0.4, 2);
      expect(
        eased.filter((z) => z > before + 0.01 && z < target - 0.01).length,
      ).toBeGreaterThan(0);
      await recorder.recordStep(page, 'zoomed_in_smoothly');

      // The panel opens beside the bar with the option on.
      await bar.getByRole('button', { name: 'Map options' }).click();
      const panel = page.getByRole('dialog', { name: 'Map options' });
      await expect(panel).toBeVisible();
      const toggle = panel.getByRole('checkbox', { name: /Smooth zoom/ });
      await expect(toggle).toBeChecked();
      await recorder.recordStep(page, 'map_options_panel_open');

      // Off: the next click jumps straight to its zoom.
      await toggle.click();
      await expect(toggle).not.toBeChecked();
      await page.keyboard.press('Escape');
      await expect(panel).toHaveCount(0);
      const fromZoom = await cameraZoom(page);
      await bar.getByRole('button', { name: 'Zoom Out' }).click();
      expect(await cameraZoom(page)).toBeCloseTo(fromZoom - 0.4, 2);

      // The choice is saved: after a reload the panel and Display settings both show it off.
      await page.reload();
      await openSandbox(page, board);
      await page.waitForSelector('[data-testid="unit-token"]', {
        timeout: 15000,
      });
      await bar.getByRole('button', { name: 'Map options' }).click();
      await expect(
        page
          .getByRole('dialog', { name: 'Map options' })
          .getByRole('checkbox', { name: /Smooth zoom/ }),
      ).not.toBeChecked();
      await page.keyboard.press('Escape');

      const modal = await openDisplaySettings(page);
      const modalToggle = modal.getByRole('checkbox', { name: /Smooth zoom/ });
      await expect(modalToggle).not.toBeChecked();
      await modalToggle.click();
      await expect(modalToggle).toBeChecked();
      await recorder.recordStep(page, 'display_settings_map_group');
      await page.getByTestId('display-settings-done').click();

      await bar.getByRole('button', { name: 'Map options' }).click();
      await expect(
        page
          .getByRole('dialog', { name: 'Map options' })
          .getByRole('checkbox', { name: /Smooth zoom/ }),
      ).toBeChecked();

      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    }
  });

  test.describe('on a phone', () => {
    test.use({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });

    test('offers smooth zoom in Display settings', async ({ page }) => {
      const recorder = new ScenarioRecorder('map_options_mobile');
      recorder.attachListeners(page);

      try {
        const board = await createSandbox('standard_1901', 'FRANCE');
        await openSandbox(page, board);
        await page.waitForSelector('[data-testid="unit-token"]', {
          timeout: 15000,
        });
        const modal = await openDisplaySettings(page);
        await expect(
          modal.getByRole('checkbox', { name: /Smooth zoom/ }),
        ).toBeChecked();
        await recorder.recordStep(page, 'phone_display_settings_map_group');
        await page.getByTestId('display-settings-done').click();

        // The phone's zoom buttons ease too.
        const before = await cameraZoom(page);
        await page.getByRole('button', { name: 'Zoom in' }).click();
        const eased = await sampleZoom(page, 400);
        const target = eased[eased.length - 1];
        expect(target).toBeGreaterThan(before);
        expect(eased.some((z) => z > before + 0.01 && z < target - 0.01)).toBe(
          true,
        );
        await recorder.recordStep(page, 'phone_zoomed_in');

        recorder.finalize('PASSED');
      } catch (err) {
        recorder.finalize('FAILED');
        throw err;
      }
    });
  });
});
