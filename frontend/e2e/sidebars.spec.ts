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

  test('keeps sidebar collapse toggles at top corners when zoom controls move to bottom corners', async ({
    page,
    browser,
  }) => {
    const recorder = new ScenarioRecorder('sidebars_bottom_zoom');
    recorder.attachListeners(page);

    try {
      const board = await createSandbox('standard_1901', 'FRANCE');
      await openSandbox(page, board);
      await page.waitForSelector('[data-testid="unit-token"]', {
        timeout: 15000,
      });

      // Switch zoom controls to bottom-left in Display Settings.
      await page.getByTestId('account-menu-trigger').click();
      await page.getByTestId('account-menu-display-settings').click();
      await page.getByTestId('display-camera-position-select').click();
      await page.getByTestId('display-camera-position-bottom-left').click();
      await page.getByTestId('display-settings-done').click();

      const bar = page.getByTestId('map-camera-bar');
      await expect(bar).toHaveAttribute('data-position', 'bottom-left');
      const barBox = await bar.boundingBox();
      const leftToggle = page.getByTestId('tools-sidebar-collapse-btn');
      await expect(leftToggle).toBeVisible();
      const leftToggleBox = await leftToggle.boundingBox();
      expect(barBox && barBox.y > 500).toBe(true);
      expect(leftToggleBox && leftToggleBox.y < 120).toBe(true);
      await recorder.recordStep(page, 'bottom_left_zoom_top_left_collapse');

      // Collapse the left sidebar: expand button stays at top-left, zoom bar stays at bottom-left.
      await leftToggle.click();
      await waitForSettled(page.getByTestId('tools-sidebar-collapsed'));
      const leftExpand = page.getByTestId('tools-sidebar-expand-btn');
      await expect(leftExpand).toBeVisible();
      const leftExpandBox = await leftExpand.boundingBox();
      expect(leftExpandBox && leftExpandBox.y < 120).toBe(true);
      await recorder.recordStep(page, 'bottom_left_zoom_left_collapsed');

      // Expand again, then switch zoom controls to bottom-right.
      await leftExpand.click();
      await waitForSettled(page.getByTestId('tools-sidebar'));
      await page.getByTestId('account-menu-trigger').click();
      await page.getByTestId('account-menu-display-settings').click();
      await page.getByTestId('display-camera-position-select').click();
      await page.getByTestId('display-camera-position-bottom-right').click();
      await page.getByTestId('display-settings-done').click();

      await expect(bar).toHaveAttribute('data-position', 'bottom-right');
      const rightToggle = page.getByTestId('macro-sidebar-collapse-btn');
      await expect(rightToggle).toBeVisible();
      const rightToggleBox = await rightToggle.boundingBox();
      expect(rightToggleBox && rightToggleBox.y < 120).toBe(true);
      await recorder.recordStep(page, 'bottom_right_zoom_top_right_collapse');

      // Phone layout (390x844) stays unaffected.
      const phone = await (
        await browser.newContext({
          viewport: { width: 390, height: 844 },
          hasTouch: true,
        })
      ).newPage();
      recorder.attachListeners(phone);
      await openSandbox(phone, board);
      await phone.waitForSelector('[data-testid="unit-token"]', {
        timeout: 15000,
      });
      await expectNoSidewaysScroll(phone);
      await recorder.recordStep(phone, 'phone_game_screen');

      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    }
  });
});
