// @scenario keyboard
// @description Keyboard only: the brand link, an order picked from its dropdown, menus that close when Tab leaves them, dialogs that hold focus and give it back, focus kept through draw, Hypothetical Mode, finalizing and turn history, and on a phone the Press sheet and Tools drawer covering what is behind them.
import { expect, type Page, test } from './fixtures';
import { PHONE, ScenarioRecorder } from './helpers';
import {
  api,
  createMatch,
  openMatchIn,
  type Player,
  postSeatOrder,
} from './match';

const RUN_TAG = Date.now().toString(36);
const player = (name: string, power: string): Player => ({
  id: `local_keyboard_${name.toLowerCase()}_${RUN_TAG}`,
  email: `keyboard.${name.toLowerCase()}@example.com`,
  name,
  power,
});
const ALICE = player('Alice', 'FRANCE');
const BOB = player('Bob', 'GERMANY');

const id = (page: Page, testId: string) =>
  page.locator(`[data-testid="${testId}"]:visible`).first();

/** Focuses a control and presses Enter on it, as someone who had tabbed there would. */
async function enterOn(page: Page, testId: string) {
  await id(page, testId).focus();
  await page.keyboard.press('Enter');
}

/** Presses Tab `times` times and expects focus to stay inside (or outside) `selector`. */
async function expectTabStays(
  page: Page,
  selector: string,
  { inside, times }: { inside: boolean; times: number },
) {
  for (let i = 0; i < times; i += 1) {
    await page.keyboard.press('Tab');
    const within = await page.evaluate(
      (sel) => Boolean(document.activeElement?.closest(sel)),
      selector,
    );
    expect(within, `Tab press ${i + 1}`).toBe(inside);
  }
}

/** France sends two armies to Burgundy, so finalizing asks first. */
async function plotBounce(gameId: string) {
  for (const origin of ['PAR', 'MAR']) {
    await postSeatOrder(ALICE, gameId, {
      unit_id: `FRA_A_${origin}`,
      unit_type: 'A',
      origin,
      order_type: 'MOVE',
      target: 'BUR',
    });
  }
}

/** The dialog, draw, Hypothetical Mode and finalize steps, which work alike at both sizes. */
async function checkSharedFlows(page: Page) {
  // A dialog takes focus, keeps it, and gives it back to the menu that opened it.
  await enterOn(page, 'account-menu-trigger');
  await enterOn(page, 'account-menu-display-settings');
  const settings = page.getByTestId('display-settings-modal');
  await expect(settings).toBeFocused();
  await expectTabStays(page, '[data-testid="display-settings-modal"]', {
    inside: true,
    times: 40,
  });
  await page.keyboard.press('Escape');
  await expect(settings).toHaveCount(0);
  await expect(id(page, 'account-menu-trigger')).toBeFocused();

  // The draw panel and back.
  await enterOn(page, 'draw-propose-btn');
  await expect(id(page, 'draw-exit-btn')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(id(page, 'draw-propose-btn')).toBeFocused();

  // Hypothetical Mode and back.
  await enterOn(page, 'btn-toggle-sandbox');
  await expect(id(page, 'hypothetical-exit-btn')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(id(page, 'btn-toggle-sandbox')).toBeFocused();

  // Finalizing with a warning: cancel returns to the button.
  await enterOn(page, 'btn-finalize-orders');
  await expect(page.getByTestId('sanity-check-modal')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(id(page, 'btn-finalize-orders')).toBeFocused();
}

test.describe('Scenario: Keyboard only', () => {
  test('a player can give orders, use menus and dialogs, and keep focus', async ({
    browser,
  }) => {
    const recorder = new ScenarioRecorder('keyboard');
    try {
      const gameId = await createMatch(`Keyboard ${RUN_TAG}`, ALICE, [BOB]);
      const page = await openMatchIn(browser, ALICE, gameId);
      recorder.attachListeners(page);
      await expect(id(page, 'btn-finalize-orders')).toBeVisible();

      // 1. The brand is the first stop.
      await page.keyboard.press('Tab');
      await expect(page.getByTestId('brand-block')).toBeFocused();
      await recorder.recordStep(page, '01_brand_focused');

      // 2. Enter opens the destination list with focus in it; a pick returns to the dropdown.
      await enterOn(page, 'btn-order-type-MOVE');
      await enterOn(page, 'select-order-target');
      const options = page.getByRole('option');
      await expect(options.first()).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await expect(options.nth(1)).toBeFocused();
      await recorder.recordStep(page, '02_dropdown_option_focused');
      await page.keyboard.press('Enter');
      await expect(page.getByRole('listbox')).toHaveCount(0);
      await expect(id(page, 'select-order-target')).toBeFocused();

      // 3. Tabbing past a menu's last item closes it.
      await enterOn(page, 'account-menu-trigger');
      const panel = page.getByTestId('account-menu-panel');
      await expect(panel).toBeVisible();
      for (let i = 0; i < 20 && (await panel.count()) > 0; i += 1) {
        await page.keyboard.press('Tab');
      }
      await expect(panel).toHaveCount(0);
      await expect(id(page, 'account-menu-trigger')).not.toBeFocused();
      await recorder.recordStep(page, '03_menu_closed_after_tab');

      // 4. Dialogs, draw, Hypothetical Mode and the finalize check.
      await plotBounce(gameId);
      await expect(id(page, 'btn-finalize-orders')).toHaveAttribute(
        'data-warning',
        'true',
      );
      await checkSharedFlows(page);

      // 5. Finalize Anyway leaves focus on the button that undoes it.
      await enterOn(page, 'btn-finalize-orders');
      await expect(page.getByTestId('sanity-check-modal')).toBeFocused();
      await page.keyboard.press('Tab');
      await recorder.recordStep(page, '04_finalize_check_holds_focus');
      await enterOn(page, 'btn-sanity-force-confirm');
      await expect(id(page, 'btn-unfinalize-orders')).toBeFocused();
      await recorder.recordStep(page, '05_finalized_focus_on_undo');

      // 6. The message box shows a clear ring.
      await id(page, 'press-input').focus();
      await recorder.recordStep(page, '06_press_box_focused');

      // 7. Turn history: the last step back, then Back to live.
      await api(BOB, `/api/finalize?game_id=${gameId}`, {
        power: BOB.power,
        force: true,
      });
      await expect(id(page, 'turn-history-prev')).toBeEnabled();
      await enterOn(page, 'turn-history-prev');
      await expect(id(page, 'turn-history-prev')).toBeDisabled();
      await expect(id(page, 'turn-history-next')).toBeFocused();
      await recorder.recordStep(page, '07_first_turn_focus_on_next');
      await enterOn(page, 'turn-history-live');
      await expect(id(page, 'turn-history-select')).toBeFocused();

      // 8. The brand opens the lobby.
      await enterOn(page, 'brand-block');
      await expect(page).toHaveURL(/\/games$/);
      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    }
  });

  test('on a phone, Press and Tools take focus and cover what is behind', async ({
    browser,
  }) => {
    const recorder = new ScenarioRecorder('keyboard_phone');
    try {
      const gameId = await createMatch(`Keyboard phone ${RUN_TAG}`, ALICE, [
        BOB,
      ]);
      await plotBounce(gameId);
      const page = await openMatchIn(browser, ALICE, gameId, true);
      recorder.attachListeners(page);
      expect(page.viewportSize()).toEqual(PHONE.viewport);
      const behind =
        '[data-testid="macro-sidebar"], [data-testid="map-viewport-container"]';

      await enterOn(page, 'mobile-press-toggle');
      await expect(page.getByTestId('press-sheet-close-btn')).toBeFocused();
      await recorder.recordStep(page, '01_press_sheet_close_focused');
      await expectTabStays(page, behind, { inside: false, times: 30 });
      await id(page, 'press-input').focus();
      await recorder.recordStep(page, '02_press_box_focused');
      await page.keyboard.press('Escape');
      await expect(id(page, 'mobile-press-toggle')).toBeFocused();

      await enterOn(page, 'compact-tools-toggle');
      await expect(page.getByTestId('tools-drawer-close-btn')).toBeFocused();
      await recorder.recordStep(page, '03_tools_drawer_close_focused');
      await expectTabStays(page, behind, { inside: false, times: 30 });
      await page.keyboard.press('Escape');
      await expect(id(page, 'compact-tools-toggle')).toBeFocused();

      await checkSharedFlows(page);
      await enterOn(page, 'btn-finalize-orders');
      await expect(page.getByTestId('sanity-check-modal')).toBeFocused();
      await page.keyboard.press('Tab');
      await recorder.recordStep(page, '04_finalize_check_holds_focus');
      await enterOn(page, 'btn-sanity-force-confirm');
      await expect(id(page, 'btn-unfinalize-orders')).toBeFocused();
      await recorder.recordStep(page, '05_finalized_focus_on_undo');
      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    }
  });
});
