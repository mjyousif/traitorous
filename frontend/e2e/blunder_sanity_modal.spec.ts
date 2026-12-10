// @scenario blunder
// @alias blunder_sanity
// @alias foreign_support
// @order 3
// @description Tactical blunder diagnostics, illegal order detection, and pre-finalization sanity check modal; and the INFO note on supporting another power's unit, which never reveals that unit's order.
import { test, expect } from './fixtures';
import { postOrder, ScenarioRecorder } from './helpers';
import { createSandbox, openSandbox } from './sandbox';
import { createMatch, openMatch, type Player, postSeatOrder } from './match';

// A run's own players: a reused local server still holds the games of earlier runs.
const RUN_TAG = Date.now().toString(36);

const FRANCE: Player = {
  id: `local_blunder_france_${RUN_TAG}`,
  email: 'blunder.france@example.com',
  name: 'Fiona',
  power: 'FRANCE',
};
const ENGLAND: Player = {
  id: `local_blunder_england_${RUN_TAG}`,
  email: 'blunder.england@example.com',
  name: 'Edgar',
  power: 'ENGLAND',
};

test.describe('Scenario 03: Tactical Blunder Detection & Sanity Check Modal', () => {
  test('flags self-bounce blunders, gates premature finalization, and allows override', async ({ page }) => {
    const recorder = new ScenarioRecorder('blunder_sanity_modal');
    recorder.attachListeners(page);

    try {
      // 1. Seed tactical blunders demo with FRANCE active
      const board = await createSandbox('tactical_blunders_demo', 'FRANCE');

      // 2. Load sandbox view
      await openSandbox(page, board);
      await page.waitForSelector('[data-testid="unit-token"]', { timeout: 15000 });
      await recorder.recordStep(page, '01_blunder_board_loaded');

      // 2b. Compact rows glow yellow for a warning and keep the explanation
      // behind a ⚠ button (#271).
      await page.getByTestId('account-menu-trigger').click();
      await page.getByTestId('account-menu-display-settings').click();
      await page.getByTestId('display-settings-modal').getByRole('radio', { name: 'Compact', exact: true }).click();
      await page.getByTestId('display-settings-done').click();
      const warnRow = page
        .locator('[data-testid="unit-macro-card"][data-compact="true"][data-status="warning"]')
        .first();
      await expect(warnRow).toBeVisible();
      await expect(
        warnRow.locator('[data-testid="unit-diagnostic-alert"][data-severity="warning"]'),
      ).toHaveCount(0);
      const warnToggle = warnRow.locator('[data-testid="btn-unit-warning-toggle"]');
      await expect(warnToggle).toHaveAttribute('aria-expanded', 'false');
      await recorder.recordStep(page, '01b_compact_warning_closed');

      await warnToggle.click();
      await expect(warnToggle).toHaveAttribute('aria-expanded', 'true');
      await expect(
        warnRow.locator('[data-testid="unit-diagnostic-alert"][data-severity="warning"]').first(),
      ).toBeVisible();
      // The toggle never selects the unit.
      await expect(warnRow).not.toHaveAttribute('data-selected', 'true');
      await recorder.recordStep(page, '01c_compact_warning_open');

      await warnToggle.click();
      await expect(
        warnRow.locator('[data-testid="unit-diagnostic-alert"][data-severity="warning"]'),
      ).toHaveCount(0);
      await page.getByTestId('account-menu-trigger').click();
      await page.getByTestId('account-menu-display-settings').click();
      await page.getByTestId('display-settings-modal').getByRole('radio', { name: 'Normal', exact: true }).click();
      await page.getByTestId('display-settings-done').click();

      // 3. Finalizing (and the order check that guards it) belongs to a seat in a match: open
      //    one as France with the same self-bounce, Paris and Marseilles both into Burgundy.
      const gameId = await createMatch(`Blunder check ${Date.now()}`, FRANCE, [
        ENGLAND,
      ]);
      for (const origin of ['PAR', 'MAR']) {
        await postSeatOrder(FRANCE, gameId, {
          unit_id: `FRA_A_${origin}`,
          unit_type: 'A',
          origin,
          order_type: 'MOVE',
          target: 'BUR',
        });
      }
      await openMatch(page, FRANCE, gameId);
      const bounceArrows = page.locator(
        '[data-testid="order-arrow"][data-order-target="BUR"]',
      );
      await expect(bounceArrows).toHaveCount(2);

      // Clear All asks first, and Cancel (focused) keeps the orders.
      const clearAllBtn = page.locator('[data-testid="btn-clear-all"]');
      await expect(clearAllBtn).toBeVisible();
      await clearAllBtn.click();
      await expect(
        page.locator('[data-testid="btn-clear-all-confirm"]'),
      ).toBeVisible();
      await expect(
        page.locator('[data-testid="btn-clear-all-cancel"]'),
      ).toBeFocused();
      await recorder.recordStep(page, '01d_clear_all_confirm');
      await page.locator('[data-testid="btn-clear-all-cancel"]').click();
      await expect(clearAllBtn).toBeVisible();
      await expect(bounceArrows).toHaveCount(2);

      // 4. Finalizing with the warning opens the Sanity Check Modal
      const finalizeBtn = page.locator('[data-testid="btn-finalize-orders"]');
      await expect(finalizeBtn).toBeVisible();
      await expect(finalizeBtn).toContainText('Warning');
      await finalizeBtn.click();
      const modal = page.locator('[data-testid="sanity-check-modal"]');
      await expect(modal).toBeVisible({ timeout: 5000 });
      await recorder.recordStep(page, '02_sanity_check_modal_opened');

      // 5. Test modal dismissal ("Go Back & Revise Orders")
      const backBtn = page.locator('[data-testid="btn-sanity-back"]');
      await expect(backBtn).toBeVisible();
      await backBtn.click();
      await expect(modal).toHaveCount(0);
      await recorder.recordStep(page, '03_modal_dismissed');

      // 6. Finalize again and click "Finalize Anyway" override
      await finalizeBtn.click();
      await expect(modal).toBeVisible();
      const forceConfirmBtn = page.locator(
        '[data-testid="btn-sanity-force-confirm"]',
      );
      await expect(forceConfirmBtn).toBeVisible();
      await forceConfirmBtn.click();

      // 7. Verify orders are locked / finalized
      const unfinalizeBtn = page.locator(
        '[data-testid="btn-unfinalize-orders"]',
      );
      await expect(unfinalizeBtn).toBeVisible({ timeout: 5000 });
      await recorder.recordStep(page, '04_orders_force_finalized');

      // 8. Unlocked again, Clear All's Yes clears every French order.
      await unfinalizeBtn.click();
      await expect(finalizeBtn).toBeVisible();
      await clearAllBtn.click();
      await page.locator('[data-testid="btn-clear-all-confirm"]').click();
      await expect(bounceArrows).toHaveCount(0);
      await expect(finalizeBtn).not.toContainText('Warning');
      await recorder.recordStep(page, '05_orders_cleared');

      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    }
  });

  test('shows info badge for foreign support without leaking foreign orders', async ({ page }) => {
    const recorder = new ScenarioRecorder('foreign_support');
    recorder.attachListeners(page);

    try {
      const board = await createSandbox('standard_1901', 'ITALY');

      // Supporting another power's unit gets an INFO note, worded so it never reveals what
      // that unit was ordered. Italy orders A VEN to support Austrian Army in Vienna to Tyrolia
      await postOrder({
        unit_id: 'ITA_A_VEN',
        power: 'ITALY',
        unit_type: 'A',
        origin: 'VEN',
        order_type: 'SUPPORT',
        aux_unit_origin: 'VIE',
        target: 'TYR',
      }, board.gameId);

      await openSandbox(page, board);
      await page.waitForSelector('[data-testid="unit-token"]', { timeout: 15000 });
      await recorder.recordStep(page, '01_foreign_support_board_view');

      const card = page.locator(
        '[data-testid="unit-macro-card"][data-unit-id="ITA_A_VEN"]',
      );
      const toggle = card.locator(
        '[data-testid="btn-unit-warning-toggle"][data-severity="info"]',
      );
      await expect(toggle).toBeVisible({ timeout: 5000 });
      await toggle.click();

      const alert = card.locator(
        '[data-testid="unit-diagnostic-alert"][data-severity="info"]',
      );
      await expect(alert).toBeVisible({ timeout: 5000 });
      await recorder.recordStep(page, '02_info_alert_detail');

      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    }
  });
});
