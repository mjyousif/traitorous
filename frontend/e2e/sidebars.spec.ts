// @scenario sidebars
// @description The two board sidebars: both open with their static sections on desktop, each folded to its rail (the left one blending into the map's controls) and opened again with the panel laid out at its final width from the first frame (#555), and the tablet widths folding them by themselves (left at 1024x768, both at 820x1180).
// @alias sidebar_reveal
// @alias collapsible_sidebar
// @alias tablet
import { expect, test } from './fixtures';
import {
  expectNoSidewaysScroll,
  ScenarioRecorder,
  waitForSettled,
} from './helpers';
import { createSandbox, openSandbox } from './sandbox';

test.describe('Board sidebars', () => {
  test('fold to their rails and open laid out at their final width', async ({
    page,
  }) => {
    const recorder = new ScenarioRecorder('sidebars');
    recorder.attachListeners(page);

    try {
      const board = await createSandbox('standard_1901', 'FRANCE');
      await openSandbox(page, board);
      await page.waitForSelector('[data-testid="unit-token"]', {
        timeout: 15000,
      });
      // 1. Both open, the left one with its static sections.
      await expect(
        page.getByTestId('tools-sidebar').getByText('Diplomatic Standing'),
      ).toBeVisible();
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
        if (name === 'tools') {
          // Folded, the map's top-left controls blend into the rail below them as one bar.
          await waitForSettled(page.getByTestId('tools-sidebar-collapsed'));
          await recorder.recordStep(page, 'tools_rail_blends_with_controls');
        }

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

  test('fold by themselves at tablet widths', async ({ browser }) => {
    const recorder = new ScenarioRecorder('sidebars_tablet');

    try {
      const board = await createSandbox('standard_1901', 'FRANCE');

      // 1. 1024x768: the left sidebar folds, the right stays open.
      const landscape = await (
        await browser.newContext({ viewport: { width: 1024, height: 768 } })
      ).newPage();
      recorder.attachListeners(landscape);
      await openSandbox(landscape, board);
      await landscape.waitForSelector('[data-testid="unit-token"]', {
        timeout: 15000,
      });
      await expect(landscape.locator('[data-layout]')).toHaveAttribute(
        'data-layout',
        'wide',
      );
      await expect(landscape.getByTestId('game-workspace')).toHaveAttribute(
        'data-left-collapsed',
        'true',
      );
      await expect(landscape.getByTestId('tools-sidebar-collapsed')).toBeVisible();
      await expect(landscape.getByTestId('macro-sidebar')).toHaveAttribute(
        'data-expanded',
        'true',
      );
      await expectNoSidewaysScroll(landscape);
      await recorder.recordStep(landscape, 'tablet_1024x768_left_collapsed');

      // 2. 820x1180: both fold, and the map keeps most of the width.
      const portrait = await (
        await browser.newContext({ viewport: { width: 820, height: 1180 } })
      ).newPage();
      recorder.attachListeners(portrait);
      await openSandbox(portrait, board);
      await portrait.waitForSelector('[data-testid="unit-token"]', {
        timeout: 15000,
      });
      await expect(portrait.locator('[data-layout]')).toHaveAttribute(
        'data-layout',
        'wide',
      );
      const workspace = portrait.getByTestId('game-workspace');
      await expect(workspace).toHaveAttribute('data-left-collapsed', 'true');
      await expect(workspace).toHaveAttribute('data-right-collapsed', 'true');
      await expect(portrait.getByTestId('tools-sidebar-collapsed')).toBeVisible();
      await expect(portrait.getByTestId('macro-sidebar-collapsed')).toBeVisible();
      const mapBox = await portrait
        .getByTestId('map-viewport-container')
        .boundingBox();
      expect(mapBox && mapBox.width >= 720).toBe(true);
      await expectNoSidewaysScroll(portrait);
      await recorder.recordStep(portrait, 'tablet_820x1180_both_collapsed');

      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    }
  });
});
