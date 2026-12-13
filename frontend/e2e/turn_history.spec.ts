// @scenario history
// @order 7
// @description Turn history: step through or pick a resolved turn from the unified top-bar turn chronicle, filter by nations right under Viewing [turn] in the right sidebar, and go back to live; and on a phone, from the top-bar chronicle: the past turn locked, the sheet's filters and order log, an order pinned at peek, and back to live.
import { expect, test } from './fixtures';
import {
  expectNoSidewaysScroll,
  PHONE,
  playBurgundyBounce,
  postOrder,
  resolvePhase,
  ScenarioRecorder,
  sheetSnap,
} from './helpers';
import { createSandbox, openSandbox } from './sandbox';

test.describe('Scenario 07: Turn history', () => {
  test('shows a past turn with every nation’s orders, read-only, and returns to live', async ({
    page,
  }) => {
    const recorder = new ScenarioRecorder('turn_history');
    recorder.attachListeners(page);

    try {
      // 1. Spring 1901 has resolved with a bounce in Burgundy; France is playing Fall 1901.
      const board = await createSandbox();
      await playBurgundyBounce(board.gameId);
      await openSandbox(page, board);
      await page.waitForSelector('[data-testid="unit-token"]', {
        timeout: 15000,
      });

      const selector = page.locator('[data-testid="turn-history"]');
      await expect(selector).toBeVisible();
      await expect(
        page.locator('[data-testid="turn-history-live"]'),
      ).toHaveCount(0);
      // The unified control sits in the top bar and keeps the left sidebar clear of a history footer.
      await expect(
        page.locator(
          '[data-testid="tools-sidebar"] [data-testid="turn-history"]',
        ),
      ).toHaveCount(0);
      await expect(
        page.locator('[data-testid="turn-history-select"]'),
      ).toContainText('Fall 1901 Movement');
      // No nation filter control sits in the top bar.
      await expect(
        page.locator('[data-testid="turn-history-filter-toggle"]'),
      ).toHaveCount(0);
      await expect(
        page.locator('[data-testid="turn-history-tray"]'),
      ).toHaveCount(0);
      // Live: only France's own orders are drawn, and nobody else's.
      await expect(
        page.locator(
          '[data-testid="order-arrow"][data-order-unit="GER_A_MUN"]',
        ),
      ).toHaveCount(0);
      await recorder.recordStep(page, '01_live_turn_with_history_hover');

      // 2. Step back to Spring 1901 with ‹: every nation's orders, coloured by how they resolved.
      // Neither the outer box width nor the ‹ arrow may move as the turn or filter changes.
      const pill = page.locator('[data-testid="turn-chronicle-pill"]');
      const pillBoxLive = await pill.boundingBox();
      const prev = page.locator('[data-testid="turn-history-prev"]');
      const prevBoxLive = await prev.boundingBox();
      await prev.click();
      await expect(
        page.locator('[data-testid="turn-history-select"]'),
      ).toContainText('Spring 1901 Movement');
      expect(await prev.boundingBox()).toEqual(prevBoxLive);
      expect(await pill.boundingBox()).toEqual(pillBoxLive);
      const germanMove = page.locator(
        '[data-testid="order-arrow"][data-order-unit="GER_A_MUN"][data-order-target="BUR"]',
      );
      const englishMove = page.locator(
        '[data-testid="order-arrow"][data-order-unit="ENG_F_LON"][data-order-target="NTH"]',
      );
      await expect(germanMove).toBeVisible();
      await expect(englishMove).toBeVisible();
      // The bounce is labelled over the pieces with both sides' strength, and its failed arrow fades.
      const germanBounce = page.locator(
        '[data-testid="outcome-label"][data-label-key="move:GER_A_MUN"]',
      );
      await expect(germanBounce).toHaveText('✕ 1 vs 1');
      await expect(germanMove).toHaveAttribute('opacity', '0.45');
      await expect(
        page.locator(
          '[data-testid="outcome-label"][data-label-key="move:ENG_F_LON"]',
        ),
      ).toHaveCount(0);
      await expect(englishMove).toHaveAttribute('opacity', '1');
      // The board is the one the turn began with: Paris has not moved yet.
      await expect(
        page.locator(
          '[data-testid="unit-token"][data-unit-id="FRA_A_PAR"][data-province="PAR"]',
        ),
      ).toBeVisible();

      // The yellow icon-only back-to-live button appears when viewing a past turn without shifting the chronicle.
      const backToLiveTopBtn = page.locator(
        '[data-testid="turn-history-live"]',
      );
      await expect(backToLiveTopBtn).toBeVisible();
      await expect(backToLiveTopBtn).toHaveText('');

      // The right sidebar replaces live controls with the resolved past turn's header, Nations/Action filters, and movement log.
      const historyLockBar = page.locator('[data-testid="history-lock-bar"]');
      await expect(historyLockBar).toContainText('Spring 1901 Movement');
      await expect(
        historyLockBar.locator('[data-testid="history-lock-live-btn"]'),
      ).toBeVisible();
      await expect(
        historyLockBar.locator('[data-testid="history-lock-filter-header"]'),
      ).toHaveText('Filters');
      await expect(
        page.locator('[data-testid="history-lock-filter-note"]'),
      ).toHaveCount(0);
      await expect(
        historyLockBar.locator('[data-testid="turn-history-power"]'),
      ).toHaveCount(7);
      await expect(
        historyLockBar.locator('[data-testid="turn-history-action"]'),
      ).toHaveCount(2);
      await expect(
        historyLockBar.locator('[data-testid="turn-history-clear-powers"]'),
      ).toBeDisabled();
      await expect(
        historyLockBar.locator('[data-testid="turn-history-clear-actions"]'),
      ).toBeDisabled();
      await expect(
        page.locator('[data-testid="btn-toggle-compact-orders"]'),
      ).toHaveCount(0);
      const historyList = page.locator('[data-testid="history-orders-list"]');
      await expect(historyList).toBeVisible();
      await expect(
        page.locator('[data-testid="btn-finalize-orders"]'),
      ).toHaveCount(0);
      await expect(
        historyList.locator(
          '[data-testid="history-power-group"][data-power="GERMANY"]',
        ),
      ).toBeVisible();
      await expect(
        historyList.locator(
          '[data-testid="history-power-group"][data-power="ENGLAND"]',
        ),
      ).toBeVisible();
      await recorder.recordStep(page, '02_spring_1901_all_nations');

      // 3. Pick Germany from the nation filter bar directly under Viewing: both map arrows and sidebar log narrow to Germany.
      const gerChip = historyLockBar.locator(
        '[data-testid="turn-history-power"][data-power="GERMANY"]',
      );
      const engChip = historyLockBar.locator(
        '[data-testid="turn-history-power"][data-power="ENGLAND"]',
      );
      await gerChip.click();
      await expect(gerChip).toHaveAttribute('data-active', 'true');
      await expect(germanMove).toBeVisible();
      await expect(englishMove).toHaveCount(0);
      await expect(
        historyList.locator(
          '[data-testid="history-power-group"][data-power="GERMANY"]',
        ),
      ).toBeVisible();
      await expect(
        historyList.locator(
          '[data-testid="history-power-group"][data-power="ENGLAND"]',
        ),
      ).toHaveCount(0);

      // Select England too (multi-nation filter): both Germany and England appear on the map and sidebar.
      await engChip.click();
      await expect(engChip).toHaveAttribute('data-active', 'true');
      await expect(germanMove).toBeVisible();
      await expect(englishMove).toBeVisible();
      await expect(
        historyList.locator(
          '[data-testid="history-power-group"][data-power="ENGLAND"]',
        ),
      ).toBeVisible();
      await expect(
        historyList.locator(
          '[data-testid="history-power-group"][data-power="FRANCE"]',
        ),
      ).toHaveCount(0);
      await expect(
        page.locator('[data-testid="history-lock-filter-note"]'),
      ).toHaveCount(0);
      expect(await pill.boundingBox()).toEqual(pillBoxLive);

      // Clicking a sidebar order pins its highlight on the map and dims unrelated orders.
      const gerMunichRow = historyList.locator(
        '[data-testid="history-order-item"][data-order-id="GER_A_MUN"]',
      );
      await expect(
        gerMunichRow.locator('[data-testid="history-order-unit-icon"]'),
      ).toBeVisible();
      await gerMunichRow.click();
      await expect(gerMunichRow).toHaveAttribute('data-selected', 'true');
      await expect(germanMove).toHaveAttribute('opacity', '1');
      await expect(englishMove).toHaveAttribute('opacity', '0.22');
      await recorder.recordStep(page, '03_filtered_nations');

      // Filtering by Actions ("Hold") narrows both the map arrows and the sidebar log, and X clears the row.
      const holdChip = historyLockBar.locator(
        '[data-testid="turn-history-action"][data-action="HOLD"]',
      );
      const clearActionsBtn = historyLockBar.locator(
        '[data-testid="turn-history-clear-actions"]',
      );
      await holdChip.click();
      await expect(holdChip).toHaveAttribute('data-active', 'true');
      await expect(clearActionsBtn).toBeEnabled();
      await expect(germanMove).toHaveCount(0);
      await expect(
        historyList.locator(
          '[data-testid="history-order-item"][data-order-id="GER_A_BER"]',
        ),
      ).toBeVisible();
      await expect(gerMunichRow).toHaveCount(0);
      await recorder.recordStep(page, '03b_filtered_hold_action');
      await clearActionsBtn.click();
      await expect(clearActionsBtn).toBeDisabled();
      await expect(germanMove).toBeVisible();

      // 4. Entering admin mode (Edit Board) puts the chronicle back to the latest turn and locks the dropdown.
      await page.locator('[data-testid="game-settings-trigger"]').click();
      await page
        .locator('[data-testid="game-settings-admin-settings"]')
        .click();
      await page.locator('[data-testid="btn-toggle-direct-edit"]').click();
      await expect(
        page.locator('[data-testid="turn-history-select"]'),
      ).toContainText('Fall 1901 Movement');
      await expect(
        page.locator('[data-testid="turn-history-select"]'),
      ).toBeDisabled();
      await expect(prev).toBeDisabled();
      await expect(backToLiveTopBtn).toHaveCount(0);

      // Exit admin mode: turn history unlocks again, still on live.
      await page.locator('[data-testid="game-settings-trigger"]').click();
      await page
        .locator('[data-testid="game-settings-admin-settings"]')
        .click();
      await page.locator('[data-testid="btn-exit-admin-mode"]').click();
      await expect(
        page.locator('[data-testid="turn-history-select"]'),
      ).toBeEnabled();
      await expect(prev).toBeEnabled();

      // Step back once more and verify the top bar's yellow back-to-live button returns to live.
      await prev.click();
      await expect(
        page.locator('[data-testid="turn-history-select"]'),
      ).toContainText('Spring 1901 Movement');
      await backToLiveTopBtn.click();
      await expect(backToLiveTopBtn).toHaveCount(0);
      await expect(
        page.locator('[data-testid="history-lock-bar"]'),
      ).toHaveCount(0);
      await expect(
        page.locator('[data-testid="turn-history-select"]'),
      ).toContainText('Fall 1901 Movement');
      await expect(germanMove).toHaveCount(0);
      expect(await prev.boundingBox()).toEqual(prevBoxLive);
      expect(await pill.boundingBox()).toEqual(pillBoxLive);
      await recorder.recordStep(page, '04_back_to_live');

      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    }
  });

  test('renders accurate +N support badges and bounce strength labels on adjudicated turns (#773)', async ({
    page,
    browser,
  }) => {
    const recorder = new ScenarioRecorder('turn_history_issue773');
    recorder.attachListeners(page);

    try {
      const board = await createSandbox();
      // Spring 1901: move units into position for Fall 1901.
      await postOrder(
        {
          unit_id: 'FRA_A_MAR',
          power: 'FRANCE',
          unit_type: 'A',
          origin: 'MAR',
          order_type: 'MOVE',
          target: 'BUR',
        },
        board.gameId,
      );
      await postOrder(
        {
          unit_id: 'GER_A_MUN',
          power: 'GERMANY',
          unit_type: 'A',
          origin: 'MUN',
          order_type: 'MOVE',
          target: 'RUH',
        },
        board.gameId,
      );
      await postOrder(
        {
          unit_id: 'ENG_F_LON',
          power: 'ENGLAND',
          unit_type: 'F',
          origin: 'LON',
          order_type: 'MOVE',
          target: 'NTH',
        },
        board.gameId,
      );
      await postOrder(
        {
          unit_id: 'ENG_A_LVP',
          power: 'ENGLAND',
          unit_type: 'A',
          origin: 'LVP',
          order_type: 'MOVE',
          target: 'YOR',
        },
        board.gameId,
      );
      await postOrder(
        {
          unit_id: 'ITA_A_VEN',
          power: 'ITALY',
          unit_type: 'A',
          origin: 'VEN',
          order_type: 'MOVE',
          target: 'TYR',
        },
        board.gameId,
      );
      await resolvePhase(board.gameId);

      // Fall 1901:
      // 1) Cut support: AUS_A_VIE supports AUS_A_BUD -> GAL, cut by ITA_A_VEN (TYR -> VIE)
      // 2) Hold-supported SUPPORT unit: RUS_A_MOS supports RUS_A_WAR to hold while RUS_A_WAR supports GER_A_BER -> SIL
      // 3) no_convoy move with support: ENG_A_LVP (YOR) -> BEL via_convoy (no convoy), supported by ENG_F_LON (NTH)
      //    while FRA_A_MAR (BUR) -> BEL and GER_A_MUN (RUH) -> BEL bounce 1 vs 1.
      await postOrder(
        {
          unit_id: 'AUS_A_BUD',
          power: 'AUSTRIA',
          unit_type: 'A',
          origin: 'BUD',
          order_type: 'MOVE',
          target: 'GAL',
        },
        board.gameId,
      );
      await postOrder(
        {
          unit_id: 'AUS_A_VIE',
          power: 'AUSTRIA',
          unit_type: 'A',
          origin: 'VIE',
          order_type: 'SUPPORT',
          aux_unit_origin: 'BUD',
          target: 'GAL',
        },
        board.gameId,
      );
      await postOrder(
        {
          unit_id: 'RUS_A_MOS',
          power: 'RUSSIA',
          unit_type: 'A',
          origin: 'MOS',
          order_type: 'SUPPORT',
          aux_unit_origin: 'WAR',
          target: 'WAR',
        },
        board.gameId,
      );
      await postOrder(
        {
          unit_id: 'RUS_A_WAR',
          power: 'RUSSIA',
          unit_type: 'A',
          origin: 'WAR',
          order_type: 'SUPPORT',
          aux_unit_origin: 'BER',
          target: 'SIL',
        },
        board.gameId,
      );
      await postOrder(
        {
          unit_id: 'GER_A_BER',
          power: 'GERMANY',
          unit_type: 'A',
          origin: 'BER',
          order_type: 'MOVE',
          target: 'SIL',
        },
        board.gameId,
      );
      await postOrder(
        {
          unit_id: 'ITA_A_VEN',
          power: 'ITALY',
          unit_type: 'A',
          origin: 'TYR',
          order_type: 'MOVE',
          target: 'VIE',
        },
        board.gameId,
      );
      await postOrder(
        {
          unit_id: 'FRA_A_MAR',
          power: 'FRANCE',
          unit_type: 'A',
          origin: 'BUR',
          order_type: 'MOVE',
          target: 'BEL',
        },
        board.gameId,
      );
      await postOrder(
        {
          unit_id: 'GER_A_MUN',
          power: 'GERMANY',
          unit_type: 'A',
          origin: 'RUH',
          order_type: 'MOVE',
          target: 'BEL',
        },
        board.gameId,
      );
      await postOrder(
        {
          unit_id: 'ENG_A_LVP',
          power: 'ENGLAND',
          unit_type: 'A',
          origin: 'YOR',
          order_type: 'MOVE',
          target: 'BEL',
          via_convoy: true,
        },
        board.gameId,
      );
      await postOrder(
        {
          unit_id: 'ENG_F_LON',
          power: 'ENGLAND',
          unit_type: 'F',
          origin: 'NTH',
          order_type: 'SUPPORT',
          aux_unit_origin: 'YOR',
          target: 'BEL',
        },
        board.gameId,
      );
      await resolvePhase(board.gameId);

      // Desktop verification
      await openSandbox(page, board);
      await page.waitForSelector('[data-testid="unit-token"]', {
        timeout: 15000,
      });
      await page.locator('[data-testid="turn-history-prev"]').click();
      await expect(
        page.locator('[data-testid="turn-history-select"]'),
      ).toContainText('Fall 1901 Movement');

      // 1) Cut support is labelled CUT and contributes no +1 badge on AUS_A_BUD -> GAL
      await expect(
        page.locator(
          '[data-testid="outcome-label"][data-label-key="cut:AUS_A_VIE"]',
        ),
      ).toHaveText('CUT');
      await expect(
        page.locator(
          '[data-testid="order-arrow"][data-order-unit="AUS_A_BUD"]',
        ),
      ).not.toContainText('+1');

      // 2) Hold-supported SUPPORT unit (RUS_A_WAR) shows its +1 defense badge
      await expect(
        page.locator('[data-testid="unit-token"][data-unit-id="RUS_A_WAR"]'),
      ).toContainText('+1');

      // 3) Bounced BEL moves show ✕ 1 vs 1 (not ✕ 1 vs 2 from the failed no_convoy move)
      await expect(
        page.locator(
          '[data-testid="outcome-label"][data-label-key="move:FRA_A_MAR"]',
        ),
      ).toHaveText('✕ 1 vs 1');
      await expect(
        page.locator(
          '[data-testid="outcome-label"][data-label-key="move:GER_A_MUN"]',
        ),
      ).toHaveText('✕ 1 vs 1');
      await recorder.recordStep(page, '01_issue773_badges_desktop');

      // Phone verification in a second browser context
      const phoneCtx = await browser.newContext(PHONE);
      const phonePage = await phoneCtx.newPage();
      recorder.attachListeners(phonePage);
      try {
        await openSandbox(phonePage, board);
        await phonePage.waitForSelector('[data-testid="unit-token"]', {
          timeout: 15000,
        });
        const topBarChronicle = phonePage.locator(
          '[data-testid="compact-top-bar"] [data-testid="turn-history"]',
        );
        await topBarChronicle
          .locator('[data-testid="turn-history-select"]')
          .tap();
        await phonePage.locator('[data-testid="turn-history-option-1"]').tap();
        await expect(
          phonePage.locator(
            '[data-testid="outcome-label"][data-label-key="cut:AUS_A_VIE"]',
          ),
        ).toHaveText('CUT');
        await expect(
          phonePage.locator(
            '[data-testid="unit-token"][data-unit-id="RUS_A_WAR"]',
          ),
        ).toContainText('+1');
        await expect(
          phonePage.locator(
            '[data-testid="outcome-label"][data-label-key="move:FRA_A_MAR"]',
          ),
        ).toHaveText('✕ 1 vs 1');
        await expectNoSidewaysScroll(phonePage);
        await recorder.recordStep(phonePage, '02_issue773_badges_phone');
      } finally {
        await phoneCtx.close();
      }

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

  test('looks back at a past turn from the top-bar chronicle', async ({
    page,
  }) => {
    const recorder = new ScenarioRecorder('turn_history_phone');
    recorder.attachListeners(page);

    try {
      const board = await createSandbox();
      await playBurgundyBounce(board.gameId);
      await openSandbox(page, board);
      await page.waitForSelector('[data-testid="unit-token"]', {
        timeout: 15000,
      });

      // The unified turn chronicle sits in the phone top bar; the drawer has no duplicate selector.
      const topBarChronicle = page.locator(
        '[data-testid="compact-top-bar"] [data-testid="turn-history"]',
      );
      await expect(topBarChronicle).toBeVisible();
      await expect(
        page.locator(
          '[data-testid="tools-drawer"] [data-testid="turn-history"]',
        ),
      ).toHaveCount(0);

      // Open the top-bar turn dropdown and pick Spring 1901 Movement.
      await topBarChronicle
        .locator('[data-testid="turn-history-select"]')
        .tap();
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
      const historyTurnSelect = topBarChronicle.locator(
        '[data-testid="turn-history-select"]',
      );
      await expect(historyTurnSelect).toContainText('Spring 1901');
      const historySeasonTruncated = await historyTurnSelect.evaluate((el) => {
        const span = el.querySelector('span > span');
        return span ? span.scrollWidth > span.clientWidth : true;
      });
      expect(historySeasonTruncated).toBe(false);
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
