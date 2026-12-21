// @scenario builds
// @order 5
// @description Winter adjustments, Army/Fleet builds, bicoastal STP/NC Fleet build, deficit disband, and advance to 1902; and the same on a phone: a build slot tapped on the map opens the docked unit bar, and the build shows on the raised sheet's card.
import { test, expect } from './fixtures';
import {
  expectNoSidewaysScroll,
  PHONE,
  postOrder,
  ScenarioRecorder,
  sheetSnap,
} from './helpers';
import { createSandbox, openSandbox } from './sandbox';

/**
 * Sends the build #776 reported straight to the API: a Russian fleet on St. Petersburg with no
 * coast. Returns the HTTP status, so a step can screenshot the board before asserting on it.
 */
async function postCoastlessStpFleet(gameId: string): Promise<number> {
  try {
    await postOrder(
      {
        unit_id: 'BUILD_RUSSIA_STP',
        power: 'RUSSIA',
        order_type: 'BUILD',
        unit_type: 'F',
        origin: 'STP',
        origin_coast: null,
      },
      gameId,
    );
    return 200;
  } catch (err) {
    const status = /\((\d{3})\)/.exec(String(err))?.[1];
    return status ? Number(status) : 0;
  }
}

test.describe('Scenario 05: Winter Adjustments, Bicoastal Fleet Builds & Deficit Disbands', () => {
  test('places French Army/Fleet builds, Russian bicoastal STP/NC Fleet build, Austrian deficit disband, and advances to Spring 1902', async ({ page }) => {
    const recorder = new ScenarioRecorder('winter_builds');
    recorder.attachListeners(page);

    try {
      // 1. Seed winter adjustments demo with FRANCE active
      const board = await createSandbox('winter_adjustments_demo', 'FRANCE');

      // 2. Load sandbox view
      await openSandbox(page, board);
      await page.waitForSelector('[data-testid="unit-token"]', { timeout: 15000 });

      // Verify chronicle indicates winter adjustments
      const turnPill = page.locator('[data-testid="turn-chronicle-pill"]');
      await expect(turnPill).toContainText(/WINTER 1901.*ADJUSTMENTS/i, { timeout: 10000 });
      await recorder.recordStep(page, '01_winter_adjustments_loaded');

      // 3. Verify build cards in MacroSidebar and place Army in Paris (PAR), Army in Marseilles (MAR),
      //    then Fleet in Brest (BRE). Picking a 3rd build when France owes 2 evicts the oldest (PAR)
      //    and shows a toast; picking PAR again then evicts MAR (#777).
      const parBuildCard = page.locator('[data-testid="build-macro-card"][data-home-province="PAR"]');
      const marBuildCard = page.locator('[data-testid="build-macro-card"][data-home-province="MAR"]');
      const breBuildCard = page.locator('[data-testid="build-macro-card"][data-home-province="BRE"]');
      await expect(parBuildCard).toBeVisible({ timeout: 5000 });
      await expect(marBuildCard).toBeVisible({ timeout: 5000 });
      await expect(breBuildCard).toBeVisible({ timeout: 5000 });

      const parArmyBtn = parBuildCard.locator('[data-testid="btn-build-army"]');
      await expect(parArmyBtn).toBeVisible();
      await parArmyBtn.click();

      const marArmyBtn = marBuildCard.locator('[data-testid="btn-build-army"]');
      await expect(marArmyBtn).toBeVisible();
      await marArmyBtn.click();

      const breFleetBtn = breBuildCard.locator('[data-testid="btn-build-fleet"]');
      await expect(breFleetBtn).toBeVisible();
      await breFleetBtn.click();

      await expect(page.getByText('Paris build cleared: France has only 2 builds.')).toBeVisible();
      await expect(parArmyBtn).not.toHaveAttribute('data-active', 'true');
      await expect(marArmyBtn).toHaveAttribute('data-active', 'true');
      await expect(breFleetBtn).toHaveAttribute('data-active', 'true');
      await recorder.recordStep(page, '02a_cap_evicts_oldest_build_par');

      // Picking PAR again evicts MAR (now the oldest), leaving PAR + BRE active for Spring 1902.
      await parArmyBtn.click();
      await expect(marArmyBtn).not.toHaveAttribute('data-active', 'true');
      await expect(parArmyBtn).toHaveAttribute('data-active', 'true');
      await expect(breFleetBtn).toHaveAttribute('data-active', 'true');

      // Verify map build tokens are visible for France
      await expect(page.locator('[data-testid="build-token"][data-home-province="PAR"]')).toBeVisible();
      await expect(page.locator('[data-testid="build-token"][data-home-province="BRE"]')).toBeVisible();
      await recorder.recordStep(page, '02_builds_placed_in_par_and_bre');

      // 3b. Toggle Compact mode via Display Settings and verify build slots and retained units stay condensed
      await page.getByTestId('account-menu-trigger').click();
      await page.getByTestId('account-menu-display-settings').click();
      await page.getByTestId('display-settings-modal').getByRole('radio', { name: 'Compact', exact: true }).click();
      await page.getByTestId('display-settings-done').click();
      await expect(parBuildCard.locator('[data-testid="build-compact-row"]')).toBeVisible();
      await expect(breBuildCard.locator('[data-testid="build-compact-row"]')).toBeVisible();
      await expect(page.locator('[data-testid="unit-compact-row"]').first()).toBeVisible();
      await recorder.recordStep(page, '02b_winter_builds_compact');
      await page.getByTestId('account-menu-trigger').click();
      await page.getByTestId('account-menu-display-settings').click();
      await page.getByTestId('display-settings-modal').getByRole('radio', { name: 'Normal', exact: true }).click();
      await page.getByTestId('display-settings-done').click();

      // 3b. Clicking St. Petersburg's open slot on the map opens its build menu, with a fleet
      //     button for each coast (+ F (NC), + F (SC)) beside + Army and Waive; closing it
      //     leaves the slot undecided.
      await page.locator('[data-testid="build-token"][data-home-province="STP"]').click();
      const stpMenu = page.locator('[data-testid="unit-floating-menu"]');
      await expect(stpMenu).toContainText('Build in St. Petersburg');
      for (const name of ['+ Army', '+ F (NC)', '+ F (SC)', 'Waive']) {
        await expect(stpMenu.getByRole('button', { name, exact: true })).toBeVisible();
      }
      await recorder.recordStep(page, '02c_stp_build_menu_one_fleet_per_coast');
      await stpMenu.getByTestId('floating-close-btn').click();
      await expect(stpMenu).toHaveCount(0);
      await recorder.recordStep(page, '02d_stp_build_menu_closed');

      // 4. The sandbox lists every nation: place Russia's bicoastal Fleet build on St. Petersburg
      //    North Coast (STP/NC) from its card, and its slot is drawn on the map like France's.
      const stpBuildCard = page.locator('[data-testid="build-macro-card"][data-home-province="STP"]');
      await expect(stpBuildCard).toBeVisible({ timeout: 5000 });
      const stpNorthCoastFleetBtn = stpBuildCard.locator('[data-testid="btn-build-fleet-NC"]');
      await expect(stpNorthCoastFleetBtn).toBeVisible();
      await stpNorthCoastFleetBtn.click();
      await expect(page.locator('[data-testid="build-token"][data-home-province="STP"]')).toBeVisible();
      await recorder.recordStep(page, '03_russia_bicoastal_fleet_stp_nc_placed');

      // 4b. The same build sent straight to the API with no coast is refused, so the north coast
      //     the player chose stays chosen; the server never picks a coast for them (#776).
      const coastlessStatus = await postCoastlessStpFleet(board.gameId);
      // Reopen, so the card shows the build the server holds now, not the page's last copy.
      await openSandbox(page, board);
      await expect(stpBuildCard).toBeVisible({ timeout: 15000 });
      await stpBuildCard.scrollIntoViewIfNeeded();
      await recorder.recordStep(page, '03b_coastless_stp_fleet_refused_nc_kept');
      expect(coastlessStatus).toBe(422);
      await expect(stpNorthCoastFleetBtn).toHaveAttribute('data-active', 'true');

      // 5. AUSTRIA (2 SCs, 3 units -> -1 deficit): explicitly order A VIE to DISBAND
      const vieUnitCard = page.locator('[data-testid="unit-macro-card"][data-unit-id="AUS_A_VIE"]');
      await expect(vieUnitCard).toBeVisible();
      const disbandBtn = vieUnitCard.locator('[data-testid="btn-adjustment-disband"]');
      await expect(disbandBtn).toBeVisible();
      // Resolving before the server has the disband would let it pick the deficit's unit itself.
      const disbandSaved = page.waitForResponse(
        (res) =>
          new URL(res.url()).pathname === '/api/order' &&
          res.request().method() === 'POST',
      );
      await disbandBtn.click();
      expect((await disbandSaved).ok()).toBe(true);
      await recorder.recordStep(page, '04_austria_deficit_disband_selected');

      // 6. Resolve adjustments
      const adjudicateBtn = page.locator('[data-testid="btn-adjudicate-phase"]');
      await expect(adjudicateBtn).toBeVisible();
      await adjudicateBtn.click();

      // 7. Verify advance to Spring 1902 Movement, new builds in PAR, BRE, STP, and disband of AUS_A_VIE
      await expect(turnPill).toContainText(/SPRING 1902.*MOVEMENT/i, { timeout: 10000 });
      await expect(
        page.locator('[data-testid="unit-token"][data-unit-power="FRANCE"][data-province="PAR"][data-unit-type="A"]')
      ).toBeVisible();
      await expect(
        page.locator('[data-testid="unit-token"][data-unit-power="FRANCE"][data-province="BRE"][data-unit-type="F"]')
      ).toBeVisible();
      await expect(
        page.locator('[data-testid="unit-token"][data-unit-power="RUSSIA"][data-province="STP"][data-unit-type="F"]')
      ).toBeVisible();
      await expect(
        page.locator('[data-testid="unit-token"][data-unit-power="AUSTRIA"][data-province="VIE"]')
      ).toHaveCount(0);
      await recorder.recordStep(page, '05_spring_1902_advanced');

      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    }
  });
});

test.describe('On a phone', () => {
  // Touch, so taps arrive as touch pointer events the way they do on a real phone.
  test.use(PHONE);

  test('builds an army in a winter adjustment through the docked bar', async ({ page }) => {
    const recorder = new ScenarioRecorder('winter_builds_phone');
    recorder.attachListeners(page);

    try {
      const board = await createSandbox('winter_adjustments_demo', 'FRANCE');
      await openSandbox(page, board);
      await page.waitForSelector('[data-testid="build-token"]', { timeout: 15000 });
      const turnSelect = page.locator('[data-testid="turn-history-select"]');
      await expect(turnSelect).toContainText('Winter 1901');
      await expect(turnSelect).toContainText('Adjustments');
      await expectNoSidewaysScroll(page);

      // Fit Map first: the phone opens on western Europe, with St. Petersburg off screen.
      await page.getByRole('button', { name: 'Fit Map' }).tap();
      await expect(
        page.locator('[data-testid="build-token"][data-home-province="STP"]'),
      ).toBeInViewport();
      // St. Petersburg's open slot opens the docked bar with a fleet button for each coast
      // beside + Army and Waive; closing it leaves the slot undecided.
      await page.locator('[data-testid="build-token"][data-home-province="STP"]').tap();
      const stpBar = page.locator('[data-testid="unit-docked-bar"]');
      await expect(stpBar).toContainText('Build in St. Petersburg');
      for (const name of ['+ Army', '+ F (NC)', '+ F (SC)', 'Waive']) {
        await expect(stpBar.getByRole('button', { name, exact: true })).toBeVisible();
      }
      await recorder.recordStep(page, '00_stp_build_bar_one_fleet_per_coast');
      await stpBar.getByTestId('floating-close-btn').tap();
      await expect(stpBar).toHaveCount(0);
      await recorder.recordStep(page, '00b_stp_build_bar_closed');

      // Tap the open home centre in Paris on the map.
      await page.locator('[data-testid="build-token"][data-home-province="PAR"]').tap();
      const dockedBar = page.locator('[data-testid="unit-docked-bar"]');
      await expect(dockedBar).toBeVisible();
      await expect(dockedBar).toContainText('Build in Paris');
      expect(await sheetSnap(page)).toBe('peek');
      await recorder.recordStep(page, '01_build_slot_in_docked_bar');

      await dockedBar.getByRole('button', { name: '+ Army' }).tap();
      await expect(dockedBar).toHaveCount(0);

      // The build shows on the sheet's card once it is raised.
      await page.locator('[data-testid="bottom-sheet-handle"]').tap();
      await expect.poll(() => sheetSnap(page)).toBe('half');
      const parBuild = page.locator('[data-testid="build-macro-card"][data-home-province="PAR"]');
      await expect(
        parBuild.locator('[data-testid="btn-build-army"]'),
      ).toHaveAttribute('data-active', 'true');
      await recorder.recordStep(page, '02_army_built_in_paris');

      // Picking MAR Army then BRE Fleet exceeds France's 2 builds, evicting PAR (oldest) with a toast (#777).
      const marBuild = page.locator('[data-testid="build-macro-card"][data-home-province="MAR"]');
      await marBuild.scrollIntoViewIfNeeded();
      await marBuild.locator('[data-testid="btn-build-army"]').tap();
      const breBuild = page.locator('[data-testid="build-macro-card"][data-home-province="BRE"]');
      await breBuild.scrollIntoViewIfNeeded();
      await breBuild.locator('[data-testid="btn-build-fleet"]').tap();
      await expect(page.getByText('Paris build cleared: France has only 2 builds.')).toBeVisible();
      await expect(parBuild.locator('[data-testid="btn-build-army"]')).not.toHaveAttribute('data-active', 'true');
      await expect(marBuild.locator('[data-testid="btn-build-army"]')).toHaveAttribute('data-active', 'true');
      await expect(breBuild.locator('[data-testid="btn-build-fleet"]')).toHaveAttribute('data-active', 'true');
      await parBuild.scrollIntoViewIfNeeded();
      await recorder.recordStep(page, '02b_phone_cap_evicts_oldest_build_par');

      // A fleet on St. Petersburg's north coast from its card, then the same build with no
      // coast sent straight to the API: refused, so the card keeps the north coast (#776).
      const stpBuild = page.locator('[data-testid="build-macro-card"][data-home-province="STP"]');
      await stpBuild.scrollIntoViewIfNeeded();
      const stpNorth = stpBuild.locator('[data-testid="btn-build-fleet-NC"]');
      await stpNorth.tap();
      await expect(stpNorth).toHaveAttribute('data-active', 'true');
      const coastlessStatus = await postCoastlessStpFleet(board.gameId);
      // Reopen, so the card shows the build the server holds now, not the page's last copy, on
      // the sheet raised all the way (half, then full) so the card is not cut off at its foot.
      await openSandbox(page, board);
      await page.waitForSelector('[data-testid="build-token"]', { timeout: 15000 });
      const handle = page.locator('[data-testid="bottom-sheet-handle"]');
      await handle.tap();
      await expect.poll(() => sheetSnap(page)).toBe('half');
      await handle.tap();
      await expect.poll(() => sheetSnap(page)).toBe('full');
      await stpBuild.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await recorder.recordStep(page, '03_coastless_stp_fleet_refused_nc_kept');
      expect(coastlessStatus).toBe(422);
      await expect(stpNorth).toHaveAttribute('data-active', 'true');

      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    }
  });
});
