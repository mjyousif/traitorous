// @scenario movement
// @order 1
// @description Map province Move, Support vector, Hold toggle, adjudication, and Admin Console turn rollback. Convoys are in convoy_scenarios.
import { test, expect } from './fixtures';
import { clickProvince, ScenarioRecorder } from './helpers';
import { createSandbox, openSandbox } from './sandbox';

test.describe('Scenario 01: Tactical Movement, Map Clicks, Support & Admin Rollback', () => {
  test('selects unit, orders move by clicking the province on the map, plots support vector, adjudicates, and rolls back turn via Admin Console', async ({ page }) => {
    const recorder = new ScenarioRecorder('movement_and_orders');
    recorder.attachListeners(page);

    try {
      // 1. Seed standard starting game state with FRANCE active
      const board = await createSandbox('standard_1901', 'FRANCE');

      // 2. Navigate to sandbox view
      await openSandbox(page, board);
      await page.waitForSelector('[data-testid="unit-token"]', { timeout: 15000 });
      await recorder.recordStep(page, '01_initial_board_loaded');


      // 3. Select French Army in Paris on the map and click Burgundy, lit as a target, directly on the map
      const parisArmy = page.locator('[data-testid="unit-token"][data-unit-id="FRA_A_PAR"]');
      await expect(parisArmy).toBeVisible();
      await parisArmy.click();
      await recorder.recordStep(page, '02_paris_army_selected');

      const burTarget = page.locator('[data-testid="province-path"][data-province-id="BUR"]');
      await expect(burTarget).toHaveAttribute('data-reachable-color', 'green');
      await clickProvince(page, 'BUR');

      // 4. Verify SVG move arrow is rendered pointing to BUR
      const orderArrow = page.locator(
        '[data-testid="order-arrow"][data-order-unit="FRA_A_PAR"][data-order-type="MOVE"][data-order-target="BUR"]'
      );
      await expect(orderArrow).toBeVisible();
      await recorder.recordStep(page, '03_move_arrow_rendered_from_map_province');

      // 5. In MacroSidebar, toggle FRA_A_PAR to HOLD and back to MOVE -> BUR
      const parisCard = page.locator('[data-testid="unit-macro-card"][data-unit-id="FRA_A_PAR"]');
      await expect(parisCard).toBeVisible();

      const holdTab = parisCard.locator('[data-testid="btn-order-type-HOLD"]');
      await expect(holdTab).toBeVisible();
      await holdTab.click();
      await expect(orderArrow).toHaveCount(0);
      await recorder.recordStep(page, '04_hold_arrow_cleared');

      const moveTab = parisCard.locator('[data-testid="btn-order-type-MOVE"]');
      await moveTab.click();
      const targetSelect = parisCard.locator('[data-testid="select-order-target"]');
      await expect(targetSelect).toBeVisible();
      // Picking MOVE only opens the order: no destination is chosen for the player
      await expect(targetSelect).toHaveText(/Move to…/);
      await expect(orderArrow).toHaveCount(0);
      await expect(parisCard.locator('[data-testid="unit-mini-pill"]')).toHaveCount(0);
      await recorder.recordStep(page, '04b_move_opened_with_no_destination');
      // Hovering a destination in the menu previews it on the map before it is chosen
      await targetSelect.click();
      const burOption = parisCard.getByRole('option', { name: 'Burgundy' });
      await burOption.hover();
      const burPath = page.locator('[data-testid="province-path"][data-province-id="BUR"]');
      await expect(burPath).toHaveAttribute('stroke', '#eab308');
      await recorder.recordStep(page, '04c_destination_hover_preview');
      await burOption.click();
      await expect(orderArrow).toBeVisible();
      // With optimistic updates, the card hover immediately highlights origin and target;
      // moving off the card confirms the highlight clears cleanly.
      await page.mouse.move(0, 0);
      await expect(burPath).not.toHaveAttribute('stroke', '#eab308');

      // 6. Order French Army in Marseilles (FRA_A_MAR) to SUPPORT A PAR -> BUR and verify SUPPORT arrow
      const marCard = page.locator('[data-testid="unit-macro-card"][data-unit-id="FRA_A_MAR"]');
      await expect(marCard).toBeVisible();

      // A unit picked on the sidebar gets no map menu (its card has the controls), but its
      // destinations stay lit; the same unit picked on the map gets the menu and the card lights up
      await marCard.locator('[data-testid="unit-card-header"]').click();
      await expect(marCard).toHaveAttribute('data-selected', 'true');
      await expect(page.locator('[data-testid="unit-floating-menu"]')).toHaveCount(0);
      await expect(page.locator('[data-reachable-color="green"]').first()).toBeVisible();
      await recorder.recordStep(page, '04d_sidebar_pick_has_no_map_menu');
      await page.locator('[data-testid="unit-token"][data-unit-id="FRA_A_PAR"]').click();
      await expect(page.locator('[data-testid="unit-floating-menu"]')).toBeVisible();
      await expect(parisCard).toHaveAttribute('data-selected', 'true');
      await expect(marCard).not.toHaveAttribute('data-selected', 'true');
      await marCard.locator('[data-testid="btn-order-type-SUPPORT"]').click();
      // The support controls are custom dropdowns: a blank trigger until the player chooses
      const supportUnitSelect = marCard.locator('[data-testid="select-support-unit"]');
      await expect(supportUnitSelect).toBeVisible();
      await expect(supportUnitSelect).toHaveText(/Unit…/);
      await expect(page.locator('[data-testid="order-arrow"][data-order-unit="FRA_A_MAR"]')).toHaveCount(0);
      await supportUnitSelect.click();
      await marCard.getByRole('option', { name: 'A Paris' }).click();
      const supportTargetSelect = marCard.locator('[data-testid="select-support-target"]');
      await expect(supportTargetSelect).toBeVisible();
      await supportTargetSelect.click();
      await marCard.getByRole('option', { name: 'Burgundy' }).click();

      const supportArrow = page.locator(
        '[data-testid="order-arrow"][data-order-unit="FRA_A_MAR"][data-order-type="SUPPORT"][data-order-target="BUR"]'
      );
      await expect(supportArrow).toBeVisible();
      await recorder.recordStep(page, '05_move_and_support_vectors_rendered');

      // 5b. The supported move keeps its normal width (#660): the +N badge, not a fatter arrow,
      // shows the support. The same on a phone.
      const supportedShaft = page
        .locator('[data-testid="order-arrow"][data-order-unit="FRA_A_PAR"][data-order-type="MOVE"] path')
        .nth(1); // the pale halo is drawn first, then the shaft
      await expect(supportedShaft).toHaveAttribute('stroke-width', /^4\.5/);
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(supportArrow).toBeVisible();
      await recorder.recordStep(page, '05b_supported_move_arrow_on_phone');
      await page.setViewportSize({ width: 1440, height: 900 });

      // 6b. Moving into a province held by one of the player's own units (#391): the fleet's token
      // stands in Brest, lit as a target, and clicking it orders A PAR - BRE instead of picking up the fleet.
      await page.locator('[data-testid="unit-token"][data-unit-id="FRA_A_PAR"]').click();
      await expect(page.locator('[data-testid="province-path"][data-province-id="BRE"]')).toHaveAttribute('data-reachable-color', 'green');
      await page.locator('[data-testid="unit-token"][data-unit-id="FRA_F_BRE"]').click();
      const intoOwnUnit = page.locator(
        '[data-testid="order-arrow"][data-order-unit="FRA_A_PAR"][data-order-type="MOVE"][data-order-target="BRE"]'
      );
      await expect(intoOwnUnit).toBeVisible();
      await expect(page.locator('[data-testid="unit-floating-menu"]')).toHaveCount(0);
      await recorder.recordStep(page, '05a_move_onto_own_unit');
      // Put Paris back on Burgundy for the steps below.
      await page.locator('[data-testid="unit-token"][data-unit-id="FRA_A_PAR"]').click();
      await clickProvince(page, 'BUR');
      await expect(orderArrow).toBeVisible();

      // 7. A sandbox has no Finalize (one player orders every power): it resolves the phase.
      // Finalize, Clear All and the order check are covered on a seat in a match (blunder).
      await expect(page.locator('[data-testid="btn-finalize-orders"]')).toHaveCount(0);
      await recorder.recordStep(page, '06_orders_ready_to_resolve');

      // 8. Execute adjudication
      const adjudicateBtn = page.locator('[data-testid="btn-adjudicate-phase"]');
      await expect(adjudicateBtn).toBeVisible();
      // A double-click resolves one phase, not two (it once skipped Fall 1901 entirely).
      await adjudicateBtn.dblclick();

      // Verify phase advances to Fall 1901 Movement and FRA_A_PAR moved to BUR
      const turnPill = page.locator('[data-testid="turn-chronicle-pill"]');
      await expect(turnPill).toContainText(/FALL 1901/i, { timeout: 10000 });
      await page.waitForLoadState('networkidle');
      await expect(turnPill).toContainText(/FALL 1901/i);
      const advancedArmy = page.locator(
        '[data-testid="unit-token"][data-unit-id="FRA_A_PAR"][data-province="BUR"]'
      );
      await expect(advancedArmy).toBeVisible();
      await recorder.recordStep(page, '07_fall_1901_adjudicated');

      // 9. Open Turn and Clock Settings from Game Settings -> Administrator and revert to Spring 1901 Movement
      await page.locator('[data-testid="game-settings-trigger"]').click();
      await page.locator('[data-testid="game-settings-admin-settings"]').click();
      const openAdminBtn = page.locator('[data-testid="btn-open-admin-console"]');
      await expect(openAdminBtn).toBeVisible();
      await openAdminBtn.click();

      const adminPanel = page.locator('[data-testid="admin-tools-modal"]');
      await expect(adminPanel).toBeVisible();
      await expect(
        page.locator('[data-testid="turn-history-select"]'),
      ).toBeDisabled();

      const rollbackBtn = adminPanel.locator('[data-testid="btn-admin-rollback"]');
      await expect(rollbackBtn).toBeEnabled({ timeout: 5000 });
      await rollbackBtn.click({ modifiers: ['Shift'] });

      await expect(turnPill).toContainText(/SPRING 1901/i, { timeout: 10000 });
      await page.locator('[data-testid="game-settings-trigger"]').click();
      await page.locator('[data-testid="game-settings-admin-settings"]').click();
      await page.locator('[data-testid="btn-exit-admin-mode"]').click();
      await expect(
        page.locator('[data-testid="unit-token"][data-unit-id="FRA_A_PAR"][data-province="PAR"]')
      ).toBeVisible();
      await recorder.recordStep(page, '08_turn_rolled_back_to_spring_1901');

      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    }
  });
});
