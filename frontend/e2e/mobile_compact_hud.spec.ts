// @scenario mobile
// @order 6
// @description Phone (390x844, touch): full-width map, order sheet, ≡ tools drawer, unified top bar (TurnChronicle, GameSettingsMenu, AccountDropdownMenu), docked unit bar, card-to-map selection, a move by tap, a winter build, past-turn history from the top bar, the new game page and the Join dialog from the lobby, and back to the lobby.
import { test, expect, Page } from '@playwright/test';
import { clickProvince, ScenarioRecorder, playBurgundyBounce, seedScenario } from './helpers';
import { createMatch, openMatch, type Player, postSeatOrder } from './match';

const FRANCE: Player = {
  id: 'local_phone_france',
  email: 'phone.france@example.com',
  name: 'Faye',
  power: 'FRANCE',
};
const ENGLAND: Player = {
  id: 'local_phone_england',
  email: 'phone.england@example.com',
  name: 'Elliot',
  power: 'ENGLAND',
};

/** The page never scrolls sideways, the most common way a phone layout breaks. */
async function expectNoSidewaysScroll(page: Page) {
  const widths = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    inner: window.innerWidth,
  }));
  expect(widths.scroll).toBe(widths.inner);
}

async function sheetSnap(page: Page): Promise<string | null> {
  return page.locator('[data-testid="macro-sidebar"]').getAttribute('data-snap');
}

test.describe('Scenario 06: Phone game screen', () => {
  // Touch, so taps arrive as touch pointer events: the hover rules and the map's pointer code
  // run the way they do on a real phone.
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });

  test('plays a move from the order sheet and the map, and opens the tools drawer', async ({ page }) => {
    const recorder = new ScenarioRecorder('mobile_compact_hud');
    recorder.attachListeners(page);

    try {
      // 1. France's seat in a match, with one problem: Paris and Marseilles both move to
      //    Burgundy and bounce.
      const gameId = await createMatch(`Phone match ${Date.now()}`, FRANCE, [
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

      await expect(page.locator('[data-layout]')).toHaveAttribute('data-layout', 'compact');
      await expect(page.locator('[data-testid="compact-top-bar"]')).toBeVisible();
      // Unified TurnChronicle sits inline in the phone top bar.
      const topTurnSelect = page.locator('[data-testid="turn-history-select"]');
      await expect(topTurnSelect).toContainText('Spring 1901');
      await expect(topTurnSelect).toContainText('Movement');

      // The map spans the screen: no sidebar rails on a phone.
      await expect(
        page.locator(
          '[data-testid="tools-sidebar-collapsed"], [data-testid="macro-sidebar-collapsed"]',
        ),
      ).toHaveCount(0);
      const mapBox = await page.locator('[data-testid="map-viewport-container"]').boundingBox();
      expect(mapBox).not.toBeNull();
      expect(mapBox!.width).toBeGreaterThanOrEqual(380);
      await expectNoSidewaysScroll(page);

      // The order sheet starts lowered with a slim single-row primary peek (<= 135px) holding
      // Finalize, while Clear sits in the header row.
      expect(await sheetSnap(page)).toBe('peek');
      await expect(page.locator('[data-testid="status-badge"]')).toHaveCount(0);
      await expect(
        page.locator(
          '[data-testid="macro-sheet-status-row"] [data-testid="btn-clear-all"]',
        ),
      ).toHaveCount(1);
      await expect(
        page.locator('[data-testid="btn-finalize-orders"]'),
      ).toBeVisible();
      await expect(
        page.locator('[data-testid="macro-list-header"]'),
      ).toHaveCount(0);

      const peekHeight = await page.evaluate(() => {
        const sheet = document
          .querySelector('[data-testid="macro-sidebar"]')!
          .getBoundingClientRect();
        return Math.round(window.innerHeight - sheet.top);
      });
      expect(peekHeight).toBeLessThanOrEqual(135);
      await recorder.recordStep(page, '01_phone_board_with_sheet_at_peek');

      // 2. Finalizing with a warning opens the order check modal.
      await page.locator('[data-testid="btn-finalize-orders"]').tap();
      const sanityModal = page.locator('[data-testid="sanity-check-modal"]');
      await expect(sanityModal).toBeVisible({ timeout: 5000 });
      await recorder.recordStep(page, '02_order_check_from_finalize');
      await page.locator('[data-testid="btn-sanity-back"]').tap();
      await expect(sanityModal).toHaveCount(0);

      // 3. The shared AccountDropdownMenu (Switch Game & Display Settings) and GameSettingsMenu (match controls).
      const accountTrigger = page.locator('[data-testid="account-menu-trigger"]');
      await accountTrigger.tap();
      await expect(page.locator('[data-testid="account-menu-panel"]')).toBeVisible();
      await expect(page.locator('[data-testid="account-menu-change-game"]')).toBeVisible();
      await page.locator('[data-testid="account-menu-display-settings"]').tap();
      await expect(page.locator('[data-testid="account-menu-panel"]')).toHaveCount(0);
      await expect(page.locator('[data-testid="display-settings-modal"]')).toBeVisible();
      await recorder.recordStep(page, '03_menu_display_settings');
      // The per-event sound switches, on their own Notifications tab, fit the phone modal (#552)
      await page
        .getByTestId('display-settings-modal')
        .getByTestId('display-category-notifications')
        .tap();
      const soundSwitch = page
        .getByTestId('display-settings-modal')
        .getByRole('checkbox', { name: /Host action/ });
      await soundSwitch.scrollIntoViewIfNeeded();
      await expect(soundSwitch).toBeVisible();
      await recorder.recordStep(page, '03a_sound_settings');
      await page.locator('[data-testid="display-settings-done"]').tap();
      await expect(page.locator('[data-testid="display-settings-modal"]')).toHaveCount(0);

      const gameSettingsTrigger = page.locator(
        '[data-testid="game-settings-trigger"]',
      );
      await gameSettingsTrigger.tap();
      await expect(
        page.locator('[data-testid="game-settings-panel"]'),
      ).toBeVisible();
      await expect(
        page.locator('[data-testid="game-settings-copy-link"]'),
      ).toBeVisible();
      await expect(
        page.locator('[data-testid="game-settings-save-sandbox"]'),
      ).toBeVisible();
      await expect(
        page.locator('[data-testid="game-settings-surrender"]'),
      ).toBeVisible();
      await recorder.recordStep(page, '03b_game_settings_match');
      await gameSettingsTrigger.tap();
      await expect(
        page.locator('[data-testid="game-settings-panel"]'),
      ).toHaveCount(0);

      // 4. ≡ opens the tools drawer. It has no zoom section and no duplicate turn history footer.
      const toolsToggle = page.locator('[data-testid="compact-tools-toggle"]');
      await toolsToggle.tap();
      const drawerLayer = page.locator('[data-testid="tools-drawer-layer"]');
      await expect(drawerLayer).toHaveAttribute('data-open', 'true');
      await expect(page.locator('[data-testid="tools-drawer"]')).toBeVisible();
      await expect(page.locator('[data-testid="tools-drawer"] [data-testid="turn-history"]')).toHaveCount(0);
      await expect(page.getByRole('group', { name: 'Map zoom' })).toHaveCount(1);
      await recorder.recordStep(page, '04_tools_drawer_open');

      // Opening the account menu while ≡ is open must render the popover above the drawer, not underneath it.
      await accountTrigger.tap();
      const drawerAccountPanel = page.locator('[data-testid="account-menu-panel"]');
      await expect(drawerAccountPanel).toBeVisible();
      const menuOnTop = await drawerAccountPanel.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        const hit = document.elementFromPoint(
          rect.left + rect.width / 2,
          rect.top + Math.min(24, rect.height / 2),
        );
        return Boolean(hit && (hit === el || el.contains(hit)));
      });
      expect(menuOnTop).toBe(true);
      await accountTrigger.tap();
      await expect(drawerAccountPanel).toHaveCount(0);

      // Tapping the backdrop beside it closes it and hands focus back to ≡.
      await page.touchscreen.tap(375, 500);
      await expect(drawerLayer).not.toHaveAttribute('data-open', 'true');
      await expect(toolsToggle).toBeFocused();

      // 5. Raise the sheet with its handle, confirm Clear is visible in the header row,
      //    then pick Paris from its card.
      await page.locator('[data-testid="bottom-sheet-handle"]').tap();
      await expect.poll(() => sheetSnap(page)).toBe('half');
      await expect(page.locator('[data-testid="macro-sheet-status-row"] [data-testid="btn-clear-all"]')).toBeVisible();
      await recorder.recordStep(page, '05_sheet_raised_to_half');

      // Tapping an order-type tab inside the raised sheet keeps the sheet open for inline editing
      // and renders a dark-styled native <select> of touch height.
      const brestCard = page.locator('[data-testid="unit-macro-card"][data-unit-id="FRA_F_BRE"]');
      await brestCard.locator('[data-testid="btn-order-type-HOLD"]').tap();
      expect(await sheetSnap(page)).toBe('half');
      await brestCard.locator('[data-testid="btn-order-type-MOVE"]').tap();
      expect(await sheetSnap(page)).toBe('half');
      const brestTarget = brestCard.locator('[data-testid="select-order-target"]');
      await expect(brestTarget).toBeVisible();
      const brestSelectMetrics = await brestTarget.evaluate((el) => {
        const style = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        return { bg: style.backgroundColor, height: rect.height };
      });
      expect(brestSelectMetrics.height).toBeGreaterThanOrEqual(36);
      expect(brestSelectMetrics.bg).not.toBe('rgb(255, 255, 255)');
      expect(brestSelectMetrics.bg).not.toBe('rgba(0, 0, 0, 0)');
      await brestTarget.selectOption('PIC');
      await expect(brestTarget).toHaveValue('PIC');
      await brestTarget.selectOption('MAO');
      expect(await sheetSnap(page)).toBe('half');

      const parisCard = page.locator('[data-testid="unit-macro-card"][data-unit-id="FRA_A_PAR"]');
      // The header, not the order controls inside the card, which keep their own taps.
      await parisCard.locator('[data-testid="unit-card-header"]').tap();
      await expect(parisCard).toHaveAttribute('data-selected', 'true');
      // The sheet gets out of the way and the docked bar takes the unit's orders.
      await expect.poll(() => sheetSnap(page)).toBe('peek');
      const dockedBar = page.locator('[data-testid="unit-docked-bar"]');
      await expect(dockedBar).toBeVisible();
      await expect(dockedBar).toContainText('Army Paris');
      await expect(dockedBar).toContainText('Tap a green province to Move');

      // Paris is kept clear of the bar so its neighbours can be tapped.
      const barBox = await dockedBar.boundingBox();
      const parisBox = await page
        .locator('[data-testid="unit-token"][data-unit-id="FRA_A_PAR"]')
        .boundingBox();
      expect(parisBox!.y + parisBox!.height).toBeLessThan(barBox!.y);
      await recorder.recordStep(page, '06_paris_selected_from_card_docked_bar');

      // 6. Move Paris to Picardy by tapping the province, which also ends the bounce.
      const picardy = page.locator('[data-testid="province-path"][data-province-id="PIC"]');
      await expect(picardy).toHaveAttribute('data-reachable-color', 'green');
      await clickProvince(page, 'PIC', { tap: true });
      await expect(dockedBar).toHaveCount(0);
      // The order select now names Picardy.
      await expect(
        parisCard.locator('[data-testid="select-order-target"]'),
      ).toHaveValue('PIC');
      // No problems left: the sheet StatusBadge hides while drafting.
      await expect(page.locator('[data-testid="status-badge"]')).toHaveCount(0);
      await recorder.recordStep(page, '07_paris_to_picardy_by_tap');

      // 6b. Verify Compact spacing in Display Settings renders cleanly inside the raised sheet.
      await accountTrigger.tap();
      await page.locator('[data-testid="account-menu-display-settings"]').tap();
      // The modal reopens on the last tab (Notifications, from step 3)
      await page
        .getByTestId('display-settings-modal')
        .getByTestId('display-category-interface')
        .tap();
      const spacingFieldset = page
        .locator('[data-testid="display-settings-modal"] fieldset')
        .filter({ hasText: 'Spacing' });
      await spacingFieldset.locator('label', { hasText: 'Compact' }).tap();
      await page.locator('[data-testid="display-settings-done"]').tap();
      await expect(page.locator('[data-testid="display-settings-modal"]')).toHaveCount(0);

      await page.locator('[data-testid="bottom-sheet-handle"]').tap();
      await expect.poll(() => sheetSnap(page)).toBe('half');
      await expect(page.locator('[data-testid="unit-compact-row"]')).toHaveCount(3);
      await brestCard.locator('[data-testid="btn-order-type-MOVE"]').tap();
      const compactTarget = brestCard.locator('[data-testid="select-order-target"]');
      await expect(compactTarget).toBeVisible();
      await expect(compactTarget).toHaveAttribute('data-compact', 'true');
      const compactSelectBox = await compactTarget.boundingBox();
      expect(compactSelectBox?.height).toBeGreaterThanOrEqual(34);
      await expectNoSidewaysScroll(page);
      await recorder.recordStep(page, '07b_compact_orders_sheet');
      await brestCard.locator('[data-testid="btn-order-type-HOLD"]').tap();

      await accountTrigger.tap();
      await page.locator('[data-testid="account-menu-display-settings"]').tap();
      await spacingFieldset.locator('label', { hasText: 'Normal' }).tap();
      await page.locator('[data-testid="display-settings-done"]').tap();

      // 7. Back to the lobby: the match is featured above the public game browser.
      await page.locator('[data-testid="compact-back-lobby-btn"]').tap();
      const featured = page.locator('[data-testid="featured-game-hero"]');
      await expect(featured).toBeVisible({ timeout: 15000 });
      await expect(page.locator('[data-testid="compact-brand"]')).toContainText(
        /Traitorous/i,
      );
      const featuredAboveBrowser = await page.evaluate(() => {
        const hero = document
          .querySelector('[data-testid="featured-game-hero"]')!
          .getBoundingClientRect();
        const browser = document
          .querySelector('[data-testid="game-browser"]')!
          .getBoundingClientRect();
        return hero.top < browser.top;
      });
      expect(featuredAboveBrowser).toBe(true);
      await expectNoSidewaysScroll(page);
      await recorder.recordStep(page, '08_lobby_returned');

      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    }
  });

  test('opens the new game page and Join with code, both fitting the phone', async ({ page }) => {
    const recorder = new ScenarioRecorder('mobile_lobby_dialogs');
    recorder.attachListeners(page);

    try {
      // A guest's lobby: the hero and its New sandbox button sit above the fold and above
      // the public game browser.
      await page.goto('/');
      const newSandboxBtn = page.locator('[data-testid="btn-new-sandbox"]');
      await expect(newSandboxBtn).toBeVisible({ timeout: 15000 });
      const guestLayout = await page.evaluate(() => {
        const hero = document
          .querySelector('[data-testid="lobby-hero"]')!
          .getBoundingClientRect();
        const browser = document
          .querySelector('[data-testid="game-browser"]')!
          .getBoundingClientRect();
        const cta = document
          .querySelector('[data-testid="btn-new-sandbox"]')!
          .getBoundingClientRect();
        return {
          heroAboveBrowser: hero.top < browser.top,
          ctaBottom: cta.bottom,
          innerHeight: window.innerHeight,
        };
      });
      expect(guestLayout.heroAboveBrowser).toBe(true);
      expect(guestLayout.ctaBottom).toBeLessThanOrEqual(
        guestLayout.innerHeight,
      );
      await expectNoSidewaysScroll(page);
      await recorder.recordStep(page, '00_guest_lobby');
      await page.getByRole('button', { name: 'Host game' }).tap();
      await expect(page).toHaveURL(/\/new$/);
      await expect(page.getByTestId('new-game-page')).toBeVisible();
      // The starting board leads the phone page, and Create stays in reach at its foot.
      const newGameLayout = await page.evaluate(() => {
        const rect = (id: string) =>
          document.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect();
        return {
          previewFirst: rect('new-game-preview').top < rect('new-game-basics').top,
          createBottom: rect('new-game-create').bottom,
          innerHeight: window.innerHeight,
        };
      });
      expect(newGameLayout.previewFirst).toBe(true);
      expect(newGameLayout.createBottom).toBeLessThanOrEqual(newGameLayout.innerHeight);
      await expectNoSidewaysScroll(page);
      await recorder.recordStep(page, '01_new_game_page');
      await page.getByTestId('new-game-back').tap();
      await expect(newSandboxBtn).toBeVisible();

      await page.getByRole('button', { name: 'Join with code' }).tap();
      await expect(page.getByRole('dialog', { name: 'Join with code' })).toBeVisible();
      await expectNoSidewaysScroll(page);
      await recorder.recordStep(page, '02_join_with_code_dialog');

      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    }
  });

  test('builds an army in a winter adjustment through the docked bar', async ({ page }) => {
    const recorder = new ScenarioRecorder('mobile_winter_build');
    recorder.attachListeners(page);

    try {
      await seedScenario('winter_adjustments_demo', 'proto_1901', 'FRANCE');
      await page.goto('/?view=sandbox');
      await page.waitForSelector('[data-testid="build-token"]', { timeout: 15000 });
      const turnSelect = page.locator('[data-testid="turn-history-select"]');
      await expect(turnSelect).toContainText('Winter 1901');
      await expect(turnSelect).toContainText('Adjustments');
      await expectNoSidewaysScroll(page);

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

      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    }
  });

  test('looks back at a past turn from the top-bar chronicle', async ({ page }) => {
    const recorder = new ScenarioRecorder('mobile_turn_history');
    recorder.attachListeners(page);

    try {
      await playBurgundyBounce();
      // This browser last saw the board at Spring 1901, before the bounce resolved, so coming
      // back shows the phase toast under the top bar.
      await page.addInitScript(() => {
        localStorage.setItem(
          'traitorous_last_seen_turns',
          JSON.stringify({
            proto_1901: {
              turn: 'Spring|1901|Movement',
              centres: null,
              at: Date.now(),
            },
          }),
        );
      });
      await page.goto('/?view=sandbox');
      await page.waitForSelector('[data-testid="unit-token"]', {
        timeout: 15000,
      });
      const phaseToast = page.locator('[data-testid="phase-toast"]');
      await expect(phaseToast).toHaveText(/Resolved Spring 1901 Movement/);
      const toastBox = (await phaseToast.boundingBox())!;
      const barBox = (await page
        .locator('[data-testid="compact-top-bar"]')
        .boundingBox())!;
      expect(toastBox.y).toBeGreaterThanOrEqual(barBox.y + barBox.height);
      await recorder.recordStep(page, '00_phase_toast_on_return');
      await page.locator('[data-testid="phase-toast-dismiss"]').tap();
      await expect(phaseToast).toBeHidden();

      // The unified turn chronicle sits in the phone top bar; the drawer has no duplicate selector.
      const topBarChronicle = page.locator('[data-testid="compact-top-bar"] [data-testid="turn-history"]');
      await expect(topBarChronicle).toBeVisible();
      await expect(
        page.locator('[data-testid="tools-drawer"] [data-testid="turn-history"]'),
      ).toHaveCount(0);

      // Open the top-bar turn dropdown and pick Spring 1901 Movement.
      await topBarChronicle.locator('[data-testid="turn-history-select"]').tap();
      const optionZero = page.locator('[data-testid="turn-history-option-0"]');
      await expect(optionZero).toBeVisible();
      await expectNoSidewaysScroll(page);
      await recorder.recordStep(page, '01_history_dropdown_in_topbar');
      await optionZero.tap();

      await expect(
        page.locator('[data-testid="turn-chronicle-pill"]'),
      ).toHaveAttribute('data-viewing-past', 'true');
      const liveBtn = page.locator('[data-testid="turn-history-live"]');
      await expect(liveBtn).toBeVisible();
      await expect(
        page.locator(
          '[data-testid="outcome-label"][data-label-key="move:GER_A_MUN"]',
        ),
      ).toHaveText('✕ 1 vs 1');
      await expect(
        page.locator('[data-testid="history-lock-bar"]'),
      ).toBeVisible();
      await expectNoSidewaysScroll(page);

      // Nothing on a past turn can be picked up.
      await page
        .locator('[data-testid="unit-token"][data-unit-id="FRA_A_PAR"]')
        .tap();
      await expect(page.locator('[data-testid="unit-docked-bar"]')).toHaveCount(
        0,
      );
      await recorder.recordStep(page, '02_past_turn_with_topbar_chronicle');

      // Raise the sheet on the past turn to inspect the Nation/Action filter rows and order log.
      await page.locator('[data-testid="bottom-sheet-handle"]').tap();
      await expect.poll(() => sheetSnap(page)).toBe('half');
      await expect(
        page.locator('[data-testid="turn-history-clear-powers"]'),
      ).toBeVisible();
      await expect(
        page.locator('[data-testid="turn-history-clear-actions"]'),
      ).toBeVisible();
      await expect(
        page.locator('[data-testid="history-orders-section"]'),
      ).toBeVisible();
      await expectNoSidewaysScroll(page);
      await recorder.recordStep(page, '03_past_turn_sheet_raised');

      // Tapping an order row pins it on the map and drops the sheet to peek with a compact summary.
      await page.locator('[data-testid="history-order-item"]').first().tap();
      await expect.poll(() => sheetSnap(page)).toBe('peek');
      const peekPin = page.locator('[data-testid="history-peek-selection"]');
      await expect(peekPin).toBeVisible();
      await expectNoSidewaysScroll(page);
      await recorder.recordStep(page, '03b_past_turn_order_pinned_peek');
      await page.locator('[data-testid="history-peek-clear-pin"]').tap();
      await expect(peekPin).toHaveCount(0);

      await liveBtn.tap();
      await expect(liveBtn).toHaveCount(0);
      await expect(
        page.locator('[data-testid="history-lock-bar"]'),
      ).toHaveCount(0);
      await expect(
        topBarChronicle.locator('[data-testid="turn-history-select"]'),
      ).toContainText('Fall 1901');
      await recorder.recordStep(page, '04_back_to_live');

      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    }
  });
});

test.describe('Scenario 06b: Tablet workspace auto-collapse', () => {
  test('collapses left sidebar at 1024x768 and both sidebars at 820x1180', async ({ browser }) => {
    const recorder = new ScenarioRecorder('tablet_workspace');
    const landscapeCtx = await browser.newContext({ viewport: { width: 1024, height: 768 } });
    const portraitCtx = await browser.newContext({ viewport: { width: 820, height: 1180 } });

    try {
      await seedScenario('standard_1901', 'proto_1901', 'FRANCE');

      const landscape = await landscapeCtx.newPage();
      recorder.attachListeners(landscape);
      await landscape.goto('/?view=sandbox');
      await landscape.waitForSelector('[data-testid="unit-token"]', { timeout: 15000 });
      await expect(landscape.locator('[data-layout]')).toHaveAttribute('data-layout', 'wide');
      await expect(landscape.locator('[data-testid="game-workspace"]')).toHaveAttribute('data-left-collapsed', 'true');
      await expect(landscape.locator('[data-testid="tools-sidebar-collapsed"]')).toBeVisible();
      await expect(landscape.locator('[data-testid="macro-sidebar"]')).toHaveAttribute('data-expanded', 'true');
      await expectNoSidewaysScroll(landscape);
      await recorder.recordStep(landscape, '01_tablet_1024x768_left_collapsed');

      const portrait = await portraitCtx.newPage();
      recorder.attachListeners(portrait);
      await portrait.goto('/?view=sandbox');
      await portrait.waitForSelector('[data-testid="unit-token"]', { timeout: 15000 });
      await expect(portrait.locator('[data-layout]')).toHaveAttribute('data-layout', 'wide');
      const portraitWorkspace = portrait.locator('[data-testid="game-workspace"]');
      await expect(portraitWorkspace).toHaveAttribute('data-left-collapsed', 'true');
      await expect(portraitWorkspace).toHaveAttribute('data-right-collapsed', 'true');
      await expect(portrait.locator('[data-testid="tools-sidebar-collapsed"]')).toBeVisible();
      await expect(portrait.locator('[data-testid="macro-sidebar-collapsed"]')).toBeVisible();
      const mapBox = await portrait.locator('[data-testid="map-viewport-container"]').boundingBox();
      expect(mapBox && mapBox.width >= 720).toBe(true);
      await expectNoSidewaysScroll(portrait);
      await recorder.recordStep(portrait, '02_tablet_820x1180_both_collapsed');

      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    } finally {
      await landscapeCtx.close();
      await portraitCtx.close();
    }
  });
});
