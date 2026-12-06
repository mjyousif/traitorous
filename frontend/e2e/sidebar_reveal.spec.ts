// @scenario sidebar_reveal
// @description Verify that opening a collapsed sidebar reveals its panel without re-wrapping it (#555).
import { expect, test } from '@playwright/test';
import { ScenarioRecorder, seedScenario } from './helpers';

test.describe('Opening a collapsed sidebar', () => {
  test('lays the panel out at its final width from the first frame', async ({
    page,
  }) => {
    const recorder = new ScenarioRecorder('sidebar_reveal');
    recorder.attachListeners(page);

    try {
      await seedScenario('standard_1901', 'proto_1901', 'FRANCE');
      await page.goto('/');
      await page.getByTestId('btn-enter-sandbox').click();
      await page.waitForSelector('[data-testid="unit-token"]', {
        timeout: 15000,
      });
      await recorder.recordStep(page, 'both_sidebars_open');

      for (const [name, side] of [
        ['tools', 'left'],
        ['macro', 'right'],
      ]) {
        const aside = page.locator(`aside[data-side="${side}"]`);
        const width = async () => (await aside.boundingBox())?.width;
        // The size of everything the panel lays out. The toggle hangs off the moving edge, so it
        // is left out.
        const sizes = () =>
          aside.evaluate((el) =>
            [...el.querySelectorAll('h2, h3, button')]
              .filter((node) => !node.matches('[data-testid$="-collapse-btn"]'))
              .map((node) => {
                const box = node.getBoundingClientRect();
                return `${Math.round(box.width)}x${Math.round(box.height)}`;
              }),
          );

        await expect.poll(width).toBe(360);
        const openSizes = await sizes();
        await page.getByTestId(`${name}-sidebar-collapse-btn`).click();
        await expect.poll(width).toBe(44);

        await page.getByTestId(`${name}-sidebar-expand-btn`).click();
        // Hold the width transition partway through.
        await aside.evaluate((el) => {
          for (const animation of el.getAnimations()) {
            animation.pause();
            animation.currentTime = 45;
          }
        });
        expect(await width()).toBeLessThan(300);
        expect(await sizes()).toEqual(openSizes);
        await recorder.recordStep(page, `${name}_sidebar_opening`);

        await aside.evaluate((el) => {
          for (const animation of el.getAnimations()) animation.finish();
        });
        await expect.poll(width).toBe(360);
        await recorder.recordStep(page, `${name}_sidebar_open`);
      }

      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    }
  });
});
