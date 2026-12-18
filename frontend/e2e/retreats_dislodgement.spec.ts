// @scenario retreats
// @order 4
// @description Spring dislodgement detection, retreat destination validation, and retreat resolution.
import { test, expect } from './fixtures';
import { ScenarioRecorder } from './helpers';
import { createSandbox, openSandbox } from './sandbox';

test.describe('Scenario 04: Dislodgement & Retreat Resolution', () => {
  test('detects dislodged units, orders valid retreat, and advances to Fall phase', async ({ page, browser }) => {
    const recorder = new ScenarioRecorder('retreats_dislodgement');
    recorder.attachListeners(page);

    try {
      // 1. Seed spring retreats scenario with GERMANY active
      const board = await createSandbox('spring_retreats_demo', 'GERMANY');

      // 2. Load sandbox
      await openSandbox(page, board);
      await page.waitForSelector('[data-testid="unit-token"]', { timeout: 15000 });

      // Verify chronicle indicates retreats phase and Germany still shows 3 units in standings
      const turnPill = page.locator('[data-testid="turn-chronicle-pill"]');
      await expect(turnPill).toContainText(/RETREATS/i, { timeout: 10000 });
      await expect(
        page.locator('[data-testid="power-standing-card"][data-power="GERMANY"]'),
      ).toContainText('3 Units');
      await recorder.recordStep(page, '01_retreat_phase_loaded');

      // 3. Verify dislodged indicator exists
      const dislodgedRing = page.locator('[data-testid="dislodged-unit-indicator"][data-unit-id="GER_A_MUN"]');
      await expect(dislodgedRing).toBeVisible();

      // 4. Select dislodged unit
      const dislodgedUnit = page.locator('[data-testid="unit-token"][data-unit-id="GER_A_MUN"]');
      await expect(dislodgedUnit).toBeVisible();
      await dislodgedUnit.click();
      await recorder.recordStep(page, '02_dislodged_unit_selected');

      // 5. Select RETREAT order and destination Ruhr (RUH)
      const retreatBtn = page.locator('[data-testid="btn-order-retreat"]');
      await expect(retreatBtn).toBeVisible();
      await retreatBtn.click();

      const targetSelect = page.locator('[data-testid="select-retreat-target"]');
      await expect(targetSelect).toBeVisible();
      await expect(targetSelect).toContainText('Retreat to…');
      await recorder.recordStep(page, '02b_retreat_draft_incomplete');
      await targetSelect.click();
      await page.getByRole('option', { name: 'Ruhr' }).click();

      // Verify retreat order arrow is drawn on the map pointing to RUH
      const retreatArrow = page.locator(
        '[data-testid="order-arrow"][data-order-unit="GER_A_MUN"][data-order-type="RETREAT"][data-order-target="RUH"]'
      );
      await expect(retreatArrow).toBeVisible();
      await recorder.recordStep(page, '03_retreat_order_submitted');

      // 5b. Toggle Compact mode via Display Settings and verify dislodged and retained rows stay condensed
      await page.getByTestId('account-menu-trigger').click();
      await page.getByTestId('account-menu-display-settings').click();
      await page.getByTestId('display-settings-modal').getByRole('radio', { name: 'Compact', exact: true }).click();
      await page.getByTestId('display-settings-done').click();
      await expect(page.locator('[data-testid="unit-compact-row"]').first()).toBeVisible();
      await expect(page.locator('[data-testid="select-retreat-target"]')).toHaveAttribute('data-compact', 'true');
      await recorder.recordStep(page, '03b_retreat_compact');
      await page.getByTestId('account-menu-trigger').click();
      await page.getByTestId('account-menu-display-settings').click();
      await page.getByTestId('display-settings-modal').getByRole('radio', { name: 'Normal', exact: true }).click();
      await page.getByTestId('display-settings-done').click();

      // 6. Verify phone (390x844) layout on the same sandbox board
      const phoneCtx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      });
      const phonePage = await phoneCtx.newPage();
      recorder.attachListeners(phonePage);
      try {
        await openSandbox(phonePage, board);
        await phonePage.waitForSelector('[data-testid="unit-token"]', { timeout: 15000 });
        await expect(phonePage.locator('[data-testid="turn-chronicle-pill"]')).toContainText(/RETREATS/i, {
          timeout: 10000,
        });
        await recorder.recordStep(phonePage, '03c_retreat_phone');
        await phonePage.locator('[data-testid="compact-tools-toggle"]').tap();
        await expect(phonePage.locator('[data-testid="tools-drawer"]')).toBeVisible();
        await expect(
          phonePage.locator(
            '[data-testid="tools-drawer"] [data-testid="power-standing-card"][data-power="GERMANY"]',
          ),
        ).toContainText('3 Units');
        await recorder.recordStep(phonePage, '03d_retreat_phone_standings');
      } finally {
        await phoneCtx.close();
      }

      // 7. Adjudicate retreats
      const adjudicateBtn = page.locator('[data-testid="btn-adjudicate-phase"]');
      await expect(adjudicateBtn).toBeVisible();
      await adjudicateBtn.click();

      // 7. Verify advance to Fall 1901 Movement and that German army retreated to RUH
      await expect(turnPill).toContainText(/FALL 1901/i, { timeout: 10000 });
      const retreatedUnit = page.locator(
        '[data-testid="unit-token"][data-unit-power="GERMANY"][data-province="RUH"]'
      );
      await expect(retreatedUnit).toBeVisible();
      await recorder.recordStep(page, '04_fall_movement_advanced');

      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    }
  });
});
