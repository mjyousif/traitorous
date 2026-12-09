// @scenario unit_size
// @description Display Settings' unit size slider resizes pieces and orders on desktop and phone, and Reset undoes it.
import { expect, type Page, test } from '@playwright/test';
import { postOrder, ScenarioRecorder } from './helpers';
import { createSandbox, openSandbox } from './sandbox';

const SIZES = [
  { label: 'desktop', viewport: { width: 1440, height: 900 }, touch: false },
  { label: 'phone', viewport: { width: 390, height: 844 }, touch: true },
];

// One recorder for both sizes, so the steps are numbered in one run.
const rec = new ScenarioRecorder('unit_size');

async function openBoardSettings(page: Page) {
  await page.getByTestId('account-menu-trigger').click();
  await page.getByTestId('account-menu-display-settings').click();
  const modal = page.getByTestId('display-settings-modal');
  await modal.getByTestId('display-category-board').click();
  await modal.getByTestId('display-unit-size').scrollIntoViewIfNeeded();
  return modal;
}

for (const { label, viewport, touch } of SIZES) {
  test.describe(`Unit size (${label})`, () => {
    test.use({ viewport, hasTouch: touch, isMobile: touch });

    test('resizes pieces and orders, and Reset puts them back', async ({
      page,
    }) => {
      rec.attachListeners(page);
      const board = await createSandbox();
      await openSandbox(page, board);
      const paris = page.locator(
        '[data-testid="unit-token"][data-province="PAR"]',
      );
      await postOrder(
        {
          unit_id: await paris.getAttribute('data-unit-id'),
          power: 'FRANCE',
          unit_type: 'A',
          origin: 'PAR',
          order_type: 'MOVE',
          target: 'BUR',
        },
        board.gameId,
      );
      await openSandbox(page, board);
      const orders = page.locator('.tactical-vectors-layer');
      await expect(paris).toBeVisible();

      for (const size of [200, 75]) {
        const modal = await openBoardSettings(page);
        await modal.getByTestId('display-unit-size').fill(String(size));
        await expect(paris).toHaveAttribute(
          'transform',
          new RegExp(`scale\\(${size / 100}\\)$`),
        );
        await expect(orders).toHaveAttribute('transform', /^scale\(/);
        await rec.recordStep(page, `${label}_${size}_settings`);
        await page.getByTestId('display-settings-done').click();
        await rec.recordStep(page, `${label}_${size}_map`);
      }

      const modal = await openBoardSettings(page);
      await modal.getByRole('button', { name: 'Reset' }).click();
      await expect(paris).not.toHaveAttribute('transform', /scale/);
      await expect(orders).not.toHaveAttribute('transform', /scale/);
      await rec.recordStep(page, `${label}_reset_settings`);
      await page.getByTestId('display-settings-done').click();
      await rec.recordStep(page, `${label}_reset_map`);
      rec.finalize('PASSED');
    });
  });
}
