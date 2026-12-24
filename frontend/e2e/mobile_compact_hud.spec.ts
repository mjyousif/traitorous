// @scenario mobile
// @order 6
// @description The phone game screen (390x844, touch) in a match: full-width map, the order sheet at peek with Finalize and the order check, the top bar's menus, the ≡ tools drawer, card-to-map selection in the docked unit bar, a move by tap, Fit Map showing the whole board, and back to the lobby. Each feature's own spec covers its phone layout (winter builds, turn history, display settings, the lobby, sidebars).
import { expect, test } from './fixtures';
import {
  clickProvince,
  expectNoSidewaysScroll,
  ScenarioRecorder,
  sheetSnap,
  standingRowHeights,
  waitForSettled,
} from './helpers';
import {
  api,
  createMatch,
  openMatch,
  type Player,
  postSeatOrder,
} from './match';

// A run's own players: a reused local server still holds the games of earlier runs.
const RUN_TAG = Date.now().toString(36);

const FRANCE: Player = {
  id: `local_phone_france_${RUN_TAG}`,
  email: 'phone.france@example.com',
  name: 'Faye',
  power: 'FRANCE',
};
const ENGLAND: Player = {
  id: `local_phone_england_${RUN_TAG}`,
  email: 'phone.england@example.com',
  name: 'Elliot',
  power: 'ENGLAND',
};

/** The page never scrolls sideways, the most common way a phone layout breaks. */
test.describe('Scenario 06: Phone game screen', () => {
  // Touch, so taps arrive as touch pointer events: the hover rules and the map's pointer code
  // run the way they do on a real phone.
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });

  test('plays a move from the order sheet and the map, and opens the tools drawer', async ({
    page,
  }) => {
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

      await expect(page.locator('[data-layout]')).toHaveAttribute(
        'data-layout',
        'compact',
      );
      await expect(
        page.locator('[data-testid="compact-top-bar"]'),
      ).toBeVisible();
      // Unified TurnChronicle sits inline in the phone top bar without truncating the season/year,
      // and an untimed match shows "No clock" rather than "Paused".
      const topTurnSelect = page.locator('[data-testid="turn-history-select"]');
      await expect(topTurnSelect).toContainText('Spring 1901');
      await expect(topTurnSelect).toContainText('Movement');
      const seasonTruncated = await topTurnSelect.evaluate((el) => {
        const span = el.querySelector('span > span');
        return span ? span.scrollWidth > span.clientWidth : true;
      });
      expect(seasonTruncated).toBe(false);
      await expect(
        page.locator('[data-testid="top-bar-timer-trigger"]'),
      ).toHaveText('No clock');

      // The map spans the screen: no sidebar rails on a phone.
      await expect(
        page.locator(
          '[data-testid="tools-sidebar-collapsed"], [data-testid="macro-sidebar-collapsed"]',
        ),
      ).toHaveCount(0);
      const mapBox = await page
        .locator('[data-testid="map-viewport-container"]')
        .boundingBox();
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

      // 3. The shared AccountDropdownMenu (Display Settings & Notifications) and GameSettingsMenu (match controls & Switch Game).
      const accountTrigger = page.locator(
        '[data-testid="account-menu-trigger"]',
      );
      await accountTrigger.tap();
      await expect(
        page.locator('[data-testid="account-menu-panel"]'),
      ).toBeVisible();
      await expect(
        page.locator('[data-testid="account-menu-notifications"]'),
      ).toBeVisible();
      await page.locator('[data-testid="account-menu-display-settings"]').tap();
      await expect(
        page.locator('[data-testid="account-menu-panel"]'),
      ).toHaveCount(0);
      await expect(
        page.locator('[data-testid="display-settings-modal"]'),
      ).toBeVisible();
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
      await expect(
        page.locator('[data-testid="display-settings-modal"]'),
      ).toHaveCount(0);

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
      await expect(
        page.locator(
          '[data-testid="tools-drawer"] [data-testid="turn-history"]',
        ),
      ).toHaveCount(0);
      await expect(page.getByRole('group', { name: 'Map zoom' })).toHaveCount(
        1,
      );
      // Every standings row is as tall as the rest, the player's own row (no letter button) too.
      await expect(
        page.locator('[data-testid^="press-recipient-"]:visible').first(),
      ).toBeVisible();
      expect(new Set(await standingRowHeights(page)).size).toBe(1);
      await recorder.recordStep(page, '04_tools_drawer_open');

      // Opening the account menu while ≡ is open must render the popover above the drawer, not underneath it.
      await accountTrigger.tap();
      const drawerAccountPanel = page.locator(
        '[data-testid="account-menu-panel"]',
      );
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
      await expect(
        page.locator(
          '[data-testid="macro-sheet-status-row"] [data-testid="btn-clear-all"]',
        ),
      ).toBeVisible();
      await recorder.recordStep(page, '05_sheet_raised_to_half');

      // Tapping an order-type tab inside the raised sheet keeps the sheet open for inline editing
      // and renders a dark-styled native <select> of touch height.
      const brestCard = page.locator(
        '[data-testid="unit-macro-card"][data-unit-id="FRA_F_BRE"]',
      );
      await brestCard.locator('[data-testid="btn-order-type-HOLD"]').tap();
      expect(await sheetSnap(page)).toBe('half');
      await brestCard.locator('[data-testid="btn-order-type-MOVE"]').tap();
      expect(await sheetSnap(page)).toBe('half');
      const brestTarget = brestCard.locator(
        '[data-testid="select-order-target"]',
      );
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

      const parisCard = page.locator(
        '[data-testid="unit-macro-card"][data-unit-id="FRA_A_PAR"]',
      );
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
      const picardy = page.locator(
        '[data-testid="province-path"][data-province-id="PIC"]',
      );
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

      // 6b. Selecting a unit low on the board (Marseilles) pans clear of the docked bar,
      //     and tapping Cancel restores the prior camera without leaving an empty band (#778).
      const cameraBeforeMar = await page
        .locator('[data-testid="map-camera-group"]')
        .getAttribute('transform');
      await page
        .locator('[data-testid="unit-token"][data-unit-id="FRA_A_MAR"]')
        .tap();
      await expect(dockedBar).toBeVisible();
      await recorder.recordStep(page, '07a_marseilles_selected');
      await dockedBar.getByRole('button', { name: 'Cancel' }).tap();
      await expect(dockedBar).toHaveCount(0);
      await expect(
        page.locator('[data-testid="map-camera-group"]'),
      ).toHaveAttribute('transform', cameraBeforeMar!);
      await recorder.recordStep(page, '07a2_marseilles_cancel_restored');

      // 6c. Verify Compact spacing in Display Settings renders cleanly inside the raised sheet.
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
      await expect(
        page.locator('[data-testid="display-settings-modal"]'),
      ).toHaveCount(0);

      await page.locator('[data-testid="bottom-sheet-handle"]').tap();
      await expect.poll(() => sheetSnap(page)).toBe('half');
      await expect(
        page.locator('[data-testid="unit-compact-row"]'),
      ).toHaveCount(3);
      await brestCard.locator('[data-testid="btn-order-type-MOVE"]').tap();
      const compactTarget = brestCard.locator(
        '[data-testid="select-order-target"]',
      );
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

      // 6c. Fit Map shows the whole board, both sides included, not the fill-height start that
      //     crops them (#731). The handle cycles the sheet half, full, peek.
      const sheetHandle = page.locator('[data-testid="bottom-sheet-handle"]');
      await sheetHandle.tap();
      await expect.poll(() => sheetSnap(page)).toBe('full');
      await sheetHandle.tap();
      await expect.poll(() => sheetSnap(page)).toBe('peek');
      const boardOverhang = () =>
        page.evaluate(() => {
          const board = document
            .querySelector('[data-testid="map-camera-group"]')!
            .getBoundingClientRect();
          const map = document
            .querySelector('[data-testid="map-viewport-container"]')!
            .getBoundingClientRect();
          return Math.round(
            Math.max(0, map.left - board.left) +
              Math.max(0, board.right - map.right),
          );
        });
      expect(await boardOverhang()).toBeGreaterThan(0);
      await page.getByRole('button', { name: 'Fit Map' }).tap();
      await expect.poll(boardOverhang).toBeLessThanOrEqual(1);
      await recorder.recordStep(page, '07c_fit_map_whole_board');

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

  test('a tap in a small province orders a move there, not to its neighbour (#973)', async ({
    page,
  }) => {
    const gameId = await createMatch(`Phone taps ${Date.now()}`, ENGLAND, [
      FRANCE,
    ]);
    await openMatch(page, ENGLAND, gameId);
    await page.getByRole('button', { name: 'Fit Map' }).tap();
    await page.locator('[data-testid="unit-token"][data-province="LVP"]').tap();
    await expect(page.getByTestId('unit-docked-bar')).toBeVisible();

    // The widest part of Clyde, whatever covers it: `clickProvince` would look for a free spot.
    const clyde = page.locator(
      '[data-testid="province-path"][data-province-id="CLY"]',
    );
    await waitForSettled(clyde);
    const middle = await clyde.evaluate((el) => {
      const path = el as SVGPathElement;
      const toScreen = path.getScreenCTM()!;
      const toPath = toScreen.inverse();
      const length = path.getTotalLength();
      const border = Array.from({ length: 200 }, (_, i) =>
        path.getPointAtLength((length * i) / 200).matrixTransform(toScreen),
      );
      const box = path.getBoundingClientRect();
      let best = { x: 0, y: 0, room: -1 };
      for (let i = 1; i < 30; i++) {
        for (let j = 1; j < 30; j++) {
          const x = box.x + (box.width * i) / 30;
          const y = box.y + (box.height * j) / 30;
          if (!path.isPointInFill(new DOMPoint(x, y).matrixTransform(toPath)))
            continue;
          const room = Math.min(
            ...border.map((p) => Math.hypot(p.x - x, p.y - y)),
          );
          if (room > best.room) best = { x, y, room };
        }
      }
      return best;
    });
    await page.touchscreen.tap(middle.x, middle.y);
    await expect
      .poll(async () => {
        const { state } = await api(ENGLAND, `/api/game?game_id=${gameId}`);
        const orders = Object.values(state.orders) as {
          origin: string;
          target: string | null;
        }[];
        return orders.find((o) => o.origin === 'LVP')?.target;
      })
      .toBe('CLY');
  });
});
