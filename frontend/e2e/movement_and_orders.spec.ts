// @scenario movement
// @order 1
// @description Map province Move, Support vector, Hold toggle, Sea-Fleet Convoy guard (#142), adjudication, and Admin Console turn rollback.
import { test, expect } from '@playwright/test';
import { clickProvince, ScenarioRecorder, seedScenario, spawnUnit } from './helpers';

test.describe('Scenario 01: Tactical Movement, Map Clicks, Support & Admin Rollback', () => {
  test('selects unit, orders move by clicking the province on the map, plots support vector, adjudicates, and rolls back turn via Admin Console', async ({ page }) => {
    const recorder = new ScenarioRecorder('movement_and_orders');
    recorder.attachListeners(page);

    try {
      // 1. Seed standard starting game state with FRANCE active
      await seedScenario('standard_1901', 'proto_1901', 'FRANCE');

      // 2. Navigate to sandbox view
      await page.goto('/?view=sandbox');
      await page.waitForSelector('[data-testid="unit-token"]', { timeout: 15000 });
      await recorder.recordStep(page, '01_initial_board_loaded');

      // The map's top-left controls carry the sidebar's collapse button. Folded, they blend into
      // the rail below them as one bar.
      await page.locator('[data-testid="tools-sidebar-collapse-btn"]').click();
      await expect(page.locator('[data-testid="tools-sidebar-collapsed"]')).toBeVisible();
      await page.waitForTimeout(400);
      await recorder.recordStep(page, '01b_sidebar_collapsed_blends_with_controls');
      await page.locator('[data-testid="tools-sidebar-expand-btn"]').click();
      await expect(page.locator('[data-testid="tools-sidebar"]')).toBeVisible();
      await page.waitForTimeout(400);

      // 3. Select French Army in Paris on the map and click Burgundy, lit as a target, directly on the map
      const parisArmy = page.locator('[data-testid="unit-token"][data-unit-id="FRA_A_PAR"]');
      await expect(parisArmy).toBeVisible();
      await parisArmy.click();
      await recorder.recordStep(page, '02_paris_army_selected');

      const burTarget = page.locator('[data-testid="province-path"][data-province-id="BUR"]');
      await expect(burTarget).toHaveAttribute('data-reachable-color', 'green');
      // The lit province is the whole target: no reticle is drawn on top of it.
      await expect(page.locator('[data-testid="reachable-reticle"]')).toHaveCount(0);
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
      await expect(parisCard.locator('[data-testid="unit-mini-pill"]')).toHaveText(/Incomplete/);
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

      // 7. Finalize the French orders
      // Clear All asks first: Cancel keeps the orders, then Yes clears them, and the
      // move is given again before finalizing.
      const clearAllBtn = page.locator('[data-testid="btn-clear-all"]');
      await expect(clearAllBtn).toBeVisible();
      await clearAllBtn.click();
      await expect(page.locator('[data-testid="btn-clear-all-confirm"]')).toBeVisible();
      await expect(page.locator('[data-testid="btn-clear-all-cancel"]')).toBeFocused();
      await recorder.recordStep(page, '05b_clear_all_confirm');
      await page.locator('[data-testid="btn-clear-all-cancel"]').click();
      await expect(clearAllBtn).toBeVisible();
      await expect(supportArrow).toBeVisible();
      await clearAllBtn.click();
      await page.locator('[data-testid="btn-clear-all-confirm"]').click();
      await expect(clearAllBtn).toBeVisible();
      await expect(supportArrow).toHaveCount(0);
      await expect(orderArrow).toHaveCount(0);
      await moveTab.click();
      await targetSelect.click();
      await parisCard.getByRole('option', { name: 'Burgundy' }).click();
      await expect(orderArrow).toBeVisible();

      const finalizeBtn = page.locator('[data-testid="btn-finalize-orders"]');
      await expect(finalizeBtn).toBeVisible();
      await finalizeBtn.click();

      const sanityModal = page.locator('[data-testid="sanity-check-modal"]');
      try {
        await sanityModal.waitFor({ state: 'visible', timeout: 1500 });
        await page.locator('[data-testid="btn-sanity-force-confirm"]').click();
      } catch {
        // No sanity check modal needed/shown
      }

      // Verify orders are finalized before adjudicating
      const unfinalizeBtn = page.locator('[data-testid="btn-unfinalize-orders"]');
      await expect(unfinalizeBtn).toBeVisible({ timeout: 5000 });
      await recorder.recordStep(page, '06_orders_finalized');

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

      // 10. Verify Fleet at sea Convoy flow disallows water/inland tiles (#142) and convoys coastal army to coast
      await spawnUnit('FRANCE', 'F', 'ENG');
      await spawnUnit('FRANCE', 'A', 'PIC');
      await page.reload();
      await page.waitForSelector('[data-testid="unit-token"][data-unit-id="FRA_F_ENG"]', {
        timeout: 15000,
      });
      const adminWarningModal = page.locator('[data-testid="admin-action-warning-modal"]');
      if (await adminWarningModal.isVisible()) {
        await page.locator('[data-testid="admin-warning-acknowledge-btn"]').click();
        await expect(adminWarningModal).toHaveCount(0);
      }

      const fleetEng = page.locator('[data-testid="unit-token"][data-unit-id="FRA_F_ENG"]');
      const armyPic = page.locator('[data-testid="unit-token"][data-unit-id="FRA_A_PIC"]');
      const maoWaterPath = page.locator('[data-testid="province-path"][data-province-id="MAO"]');
      const nthWaterPath = page.locator('[data-testid="province-path"][data-province-id="NTH"]');

      await fleetEng.click();
      await page.locator('[data-testid="unit-floating-menu"]').getByRole('button', { name: 'Convoy' }).click();
      // Sea zones must NOT stay lit green once Convoy mode is entered (#142)
      await expect(maoWaterPath).not.toHaveAttribute('fill', '#4ade80');
      await expect(nthWaterPath).not.toHaveAttribute('fill', '#4ade80');

      await armyPic.click();
      await expect(maoWaterPath).not.toHaveAttribute('fill', '#4ade80');
      await expect(nthWaterPath).not.toHaveAttribute('fill', '#4ade80');
      await recorder.recordStep(page, '09_convoy_pick_target_water_tiles_unlit');

      // Clicking a water tile in CONVOY_PICK_TARGET must be ignored (no CONVOY order created)
      await nthWaterPath.click();
      await expect(
        page.locator('[data-testid="order-arrow"][data-order-unit="FRA_F_ENG"][data-order-type="CONVOY"]')
      ).toHaveCount(0);

      // Re-pick Convoy -> A PIC -> coastal WAL and verify valid CONVOY vector renders.
      // Wales is picked by clicking inside its own shape, as a player would.
      await fleetEng.click();
      await page.locator('[data-testid="unit-floating-menu"]').getByRole('button', { name: 'Convoy' }).click();
      await armyPic.click();
      await clickProvince(page, 'WAL');
      await expect(
        page.locator(
          '[data-testid="order-arrow"][data-order-unit="FRA_F_ENG"][data-order-type="CONVOY"][data-order-target="WAL"]'
        )
      ).toBeVisible();
      await recorder.recordStep(page, '10_convoy_order_to_coast_rendered');

      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    }
  });
});
