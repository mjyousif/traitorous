// @scenario themes
// @description Interface themes and the map looks they pick: Display Settings' Theme choice on the Board Appearance tab, Frutiger Aero's glass bubbles over the Pearl map (vivid countries over pearl land, a deep blue sea), 1901's Kriegsspiel blocks over the Lamplit map (brass relief on the umber desk), the player's own army and fleet marks on the theme's pieces, Default on Classic, the theme kept after a reload (the lobby in 1901 too), and back to Default with the player's own piece style; then in a 1901 match, the wax seal on Finalize (gone once finalized, back on unlock), the top bar's menus as index cards, the lobby card in Lamplit, and Default left as it was. Desktop and phone.
// @alias map_looks
import { type Browser, expect, type Page, test } from './fixtures';
import { ScenarioRecorder } from './helpers';
import { createMatch, openMatch, type Player, postSeatOrder } from './match';
import { createSandbox, openSandbox, type SandboxBoard } from './sandbox';

const LAMPLIT = /\/art\/skins\/lamplit\//;
const PEARL = /\/art\/skins\/pearl\//;
/** A map step waits this long for the look's art to paint before its picture. */
const ART = { settleMs: 800 };

/** The lobby card's sea under its wash: Lamplit's `seaBackdrop`, or the mini map's own sage. */
const LAMPLIT_SEA = 'rgb(29, 23, 17)';
const CLASSIC_SAGE = 'rgb(185, 195, 180)';

// A run's own players: a reused local server still holds the games of earlier runs.
const RUN_TAG = Date.now().toString(36);
const FRANCE: Player = {
  id: `local_theme_france_${RUN_TAG}`,
  email: 'theme.france@example.com',
  name: 'Fleur',
  power: 'FRANCE',
};
const ENGLAND: Player = {
  id: `local_theme_england_${RUN_TAG}`,
  email: 'theme.england@example.com',
  name: 'Edmund',
  power: 'ENGLAND',
};

/** France's seat in the match, in a desktop or phone browser already set to `theme`. */
async function openMatchInTheme(
  browser: Browser,
  gameId: string,
  theme: 'default' | '1901',
  phone: boolean,
) {
  const context = await browser.newContext(
    phone
      ? {
          viewport: { width: 390, height: 844 },
          hasTouch: true,
          isMobile: true,
        }
      : { viewport: { width: 1440, height: 900 } },
  );
  await context.addInitScript((picked) => {
    localStorage.setItem(
      'traitorous_display_prefs',
      JSON.stringify({ theme: picked }),
    );
  }, theme);
  const page = await context.newPage();
  await openMatch(page, FRANCE, gameId);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  return page;
}

/** The decoration a button draws behind its label: 1901's wax seal is an SVG image there. */
function sealOf(page: Page, testId: string): Promise<string> {
  return page
    .getByTestId(testId)
    .evaluate((el) => getComputedStyle(el, '::before').backgroundImage);
}

/** A top-bar menu drawn as 1901's index card: a card surface with square corners. */
async function expectIndexCard(panel: ReturnType<Page['getByTestId']>) {
  await expect(panel).toBeVisible();
  await expect(panel).toHaveAttribute('data-surface', 'card');
  await expect(panel).toHaveCSS('border-radius', '2px');
}

function lobbyMiniMap(page: Page) {
  return page.getByTestId('mini-map').first();
}

/** The map's background art: Classic's own image, or a look's. */
function backgroundArt(page: Page) {
  return page.locator('.authentic-background-layer image').first();
}

/** Pieces of one body (`block`, `bubble`) on the board. */
function piecesOf(page: Page, body: string) {
  return page.locator(`[data-testid="unit-token"] [data-piece-body="${body}"]`);
}

async function openBoardAppearance(page: Page, phone: boolean) {
  const press = (selector: string) =>
    phone
      ? page.getByTestId(selector).tap()
      : page.getByTestId(selector).click();
  await press('account-menu-trigger');
  await press('account-menu-display-settings');
  const modal = page.getByTestId('display-settings-modal');
  await expect(modal).toBeVisible();
  await (phone
    ? modal.getByTestId('display-category-board').tap()
    : modal.getByTestId('display-category-board').click());
  await expect(modal.getByText('Theme', { exact: true })).toBeVisible();
  return modal;
}

async function pickTheme(page: Page, theme: 'default' | 'aero' | '1901') {
  const radio = page.getByTestId(`display-theme-${theme}`);
  await radio.scrollIntoViewIfNeeded();
  await radio.check({ force: true });
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

/** Picks the army and fleet marks for a theme's own pieces in the open Board Appearance tab. */
async function pickThemeMarks(page: Page, mark: string, phone: boolean) {
  const press = (selector: string) =>
    phone
      ? page.getByTestId(selector).tap()
      : page.getByTestId(selector).click();
  await page
    .getByTestId('display-theme-unit-mark-select')
    .scrollIntoViewIfNeeded();
  await press('display-theme-unit-mark-select');
  await press(`display-theme-unit-mark-${mark}`);
  await expect(
    page.getByTestId('piece-preview-card').getByRole('img'),
  ).toHaveAttribute(
    'data-unit-mark',
    mark === 'theme' ? /kriegsspiel|bubble/ : mark,
  );
}

/** Theme pieces carrying the player's letters in place of the theme's own marks. */
function letteredPiecesOf(page: Page, body: string) {
  return piecesOf(page, body).locator('text');
}

async function closeSettings(page: Page, phone: boolean) {
  const done = page.getByTestId('display-settings-done');
  await (phone ? done.tap() : done.click());
  await expect(page.getByTestId('display-settings-modal')).toHaveCount(0);
}

async function openBoard(
  browser: Browser,
  board: SandboxBoard,
  phone: boolean,
) {
  const context = await browser.newContext(
    phone
      ? {
          viewport: { width: 390, height: 844 },
          hasTouch: true,
          isMobile: true,
        }
      : { viewport: { width: 1440, height: 900 } },
  );
  const page = await context.newPage();
  await openSandbox(page, board);
  await page.waitForSelector('[data-testid="unit-token"]', { timeout: 15000 });
  return page;
}

test.describe('Scenario: Themes and map looks', () => {
  test('each theme restyles the app, its pieces and the map look, on desktop and phone', async ({
    browser,
  }) => {
    const rec = new ScenarioRecorder('themes');
    try {
      const board = await createSandbox('standard_1901', 'FRANCE');
      const page = await openBoard(browser, board, false);
      rec.attachListeners(page);

      // 1. Default: the player's own pieces on the Classic map.
      await expect(page.locator('html')).toHaveAttribute(
        'data-theme',
        'default',
      );
      await expect(backgroundArt(page)).toHaveAttribute(
        'href',
        /background\.webp/,
      );
      await expect(backgroundArt(page)).not.toHaveAttribute('href', LAMPLIT);
      await expect(piecesOf(page, 'block')).toHaveCount(0);
      await expect(piecesOf(page, 'bubble')).toHaveCount(0);
      await rec.recordStep(page, '01_default_classic', ART);

      // 2. The Theme choice heads Board Appearance, each option drawn in its own theme.
      const modal = await openBoardAppearance(page, false);
      await expect(modal.getByTestId('display-unit-mark-select')).toBeVisible();
      await expect(modal.getByTestId('display-theme-pieces')).toHaveCount(0);
      await rec.recordStep(page, '02_theme_choice');

      // 3. Frutiger Aero: glass bubbles replace the standard pieces; Europe stays Classic.
      await pickTheme(page, 'aero');
      await expect(modal.getByTestId('display-theme-pieces')).toContainText(
        'Frutiger Aero theme brings its own pieces',
      );
      await expect(modal.getByTestId('display-unit-mark-select')).toHaveCount(
        0,
      );
      await rec.recordStep(page, '03_aero_settings');
      await closeSettings(page, false);
      await expect(piecesOf(page, 'bubble')).toHaveCount(22);
      await expect(backgroundArt(page)).toHaveAttribute('href', PEARL, {
        timeout: 15000,
      });
      await rec.recordStep(page, '04_aero_pearl_board', ART);

      // 4. 1901: Kriegsspiel blocks, and the map swaps to its Lamplit look.
      await openBoardAppearance(page, false);
      await pickTheme(page, '1901');
      await rec.recordStep(page, '05_1901_settings_letter');
      await closeSettings(page, false);
      await expect(piecesOf(page, 'block')).toHaveCount(22);
      await expect(piecesOf(page, 'bubble')).toHaveCount(0);
      await expect(backgroundArt(page)).toHaveAttribute('href', LAMPLIT, {
        timeout: 15000,
      });
      await rec.recordStep(page, '06_1901_lamplit_board', ART);

      // 5. A selected unit and its targets in 1901.
      await page
        .locator('[data-testid="unit-token"][data-province="PAR"]')
        .click();
      await expect(
        page.locator('[data-testid="unit-token"][data-province="PAR"]'),
      ).toHaveAttribute('data-selected', 'true');
      await rec.recordStep(page, '07_1901_selected_unit');

      // 5b. The player's own marks on the 1901 blocks, and back to the theme's own.
      await page.keyboard.press('Escape');
      await openBoardAppearance(page, false);
      await pickThemeMarks(page, 'letters', false);
      await rec.recordStep(page, '07b_1901_letters_settings');
      await closeSettings(page, false);
      await expect(piecesOf(page, 'block')).toHaveCount(22);
      await expect(letteredPiecesOf(page, 'block')).toHaveCount(22);
      await rec.recordStep(page, '07c_1901_letters_board', ART);
      await openBoardAppearance(page, false);
      await pickThemeMarks(page, 'theme', false);
      await closeSettings(page, false);
      await expect(letteredPiecesOf(page, 'block')).toHaveCount(0);
      await rec.recordStep(page, '07d_1901_theme_marks_again', ART);

      // 6. The theme is kept: after a reload the lobby is in 1901, and so is the board.
      await page.reload();
      await expect(page.locator('html')).toHaveAttribute('data-theme', '1901');
      await rec.recordStep(page, '08_1901_lobby_after_reload');
      await page.getByRole('button', { name: 'Open sandbox' }).click();
      await page.waitForSelector('[data-testid="unit-token"]', {
        timeout: 15000,
      });
      await expect(piecesOf(page, 'block')).toHaveCount(22);
      await expect(backgroundArt(page)).toHaveAttribute('href', LAMPLIT, {
        timeout: 15000,
      });

      // 7. Back to Default: Classic again, and the standard unit-mark choice is back, untouched.
      const again = await openBoardAppearance(page, false);
      await pickTheme(page, 'default');
      await expect(again.getByTestId('display-unit-mark-select')).toBeVisible();
      await closeSettings(page, false);
      await expect(piecesOf(page, 'block')).toHaveCount(0);
      await expect(backgroundArt(page)).not.toHaveAttribute('href', LAMPLIT, {
        timeout: 15000,
      });
      await rec.recordStep(page, '09_back_to_default', ART);

      // 8. Phone: the same choice in the phone's Display Settings.
      const phone = await openBoard(browser, board, true);
      rec.attachListeners(phone);
      await openBoardAppearance(phone, true);
      await pickTheme(phone, '1901');
      await rec.recordStep(phone, '10_phone_theme_choice');
      await closeSettings(phone, true);
      await expect(piecesOf(phone, 'block')).toHaveCount(22);
      await expect(backgroundArt(phone)).toHaveAttribute('href', LAMPLIT, {
        timeout: 15000,
      });
      await rec.recordStep(phone, '11_phone_1901_lamplit', ART);
      // The player's own vehicle marks on the blocks, then in Aero's bubbles: one choice for both.
      await openBoardAppearance(phone, true);
      await pickThemeMarks(phone, 'vehicles', true);
      await rec.recordStep(phone, '11b_phone_theme_marks_settings');
      await closeSettings(phone, true);
      await rec.recordStep(phone, '11c_phone_1901_vehicles_board', ART);
      await openBoardAppearance(phone, true);
      await pickTheme(phone, 'aero');
      await closeSettings(phone, true);
      await expect(piecesOf(phone, 'bubble')).toHaveCount(22);
      await expect(backgroundArt(phone)).toHaveAttribute('href', PEARL, {
        timeout: 15000,
      });
      await rec.recordStep(phone, '12_phone_aero_pearl', ART);
      await openBoardAppearance(phone, true);
      await pickThemeMarks(phone, 'theme', true);
      await closeSettings(phone, true);
      await rec.recordStep(phone, '12b_phone_aero_theme_marks_again', ART);
      await openBoardAppearance(phone, true);
      await pickTheme(phone, 'default');
      await closeSettings(phone, true);
      await expect(piecesOf(phone, 'bubble')).toHaveCount(0);
      await rec.recordStep(phone, '13_phone_back_to_default', ART);

      rec.finalize('PASSED');
    } catch (err) {
      rec.finalize('FAILED');
      throw err;
    }
  });

  test("1901 seals Finalize, makes the top bar's menus index cards and draws lobby cards in Lamplit", async ({
    browser,
  }) => {
    // Its own recorder, so this test's summary does not replace the one above.
    const rec = new ScenarioRecorder('themes_match');
    try {
      const gameId = await createMatch(`1901 match ${RUN_TAG}`, FRANCE, [
        ENGLAND,
      ]);
      // Every French unit holds on purpose, so Finalize seals the orders without the order check.
      for (const [type, origin] of [
        ['A', 'PAR'],
        ['A', 'MAR'],
        ['F', 'BRE'],
      ]) {
        await postSeatOrder(FRANCE, gameId, {
          unit_id: `FRA_${type}_${origin}`,
          unit_type: type,
          origin,
          order_type: 'HOLD',
        });
      }
      const desktop = await openMatchInTheme(browser, gameId, '1901', false);
      rec.attachListeners(desktop);

      // 1. The turn footer's Finalize carries the wax seal; once finalized it is gone, and
      //    unlocking brings it back.
      await expect(sealOf(desktop, 'btn-finalize-orders')).resolves.toContain(
        'data:image/svg+xml',
      );
      await rec.recordStep(desktop, '01_1901_finalize_seal', ART);
      await desktop.getByTestId('btn-finalize-orders').click();
      await expect(desktop.getByTestId('btn-unfinalize-orders')).toBeVisible();
      await expect(sealOf(desktop, 'btn-unfinalize-orders')).resolves.toBe(
        'none',
      );
      await rec.recordStep(desktop, '02_1901_orders_finalized');
      await desktop.getByTestId('btn-unfinalize-orders').click();
      await expect(sealOf(desktop, 'btn-finalize-orders')).resolves.toContain(
        'data:image/svg+xml',
      );

      // 2. Both top-bar menus are index cards; each closes again.
      await desktop.getByTestId('game-settings-trigger').click();
      await expectIndexCard(desktop.getByTestId('game-settings-panel'));
      await rec.recordStep(desktop, '03_1901_game_settings_card');
      await desktop.keyboard.press('Escape');
      await expect(desktop.getByTestId('game-settings-panel')).toHaveCount(0);
      await desktop.getByTestId('account-menu-trigger').click();
      await expectIndexCard(desktop.getByTestId('account-menu-panel'));
      await rec.recordStep(desktop, '04_1901_account_card');
      await desktop.keyboard.press('Escape');
      await expect(desktop.getByTestId('account-menu-panel')).toHaveCount(0);
      await rec.recordStep(desktop, '05_1901_menus_closed');

      // 3. The lobby's card draws the match in the Lamplit look, its sea dark like the board's.
      await desktop.goto('/');
      await expect(lobbyMiniMap(desktop)).toHaveCSS(
        'background-color',
        LAMPLIT_SEA,
      );
      await rec.recordStep(desktop, '06_1901_lobby_lamplit_card', ART);

      // 4. Phone: the same seal, cards and lobby card.
      const phone = await openMatchInTheme(browser, gameId, '1901', true);
      rec.attachListeners(phone);
      await expect(sealOf(phone, 'btn-finalize-orders')).resolves.toContain(
        'data:image/svg+xml',
      );
      await rec.recordStep(phone, '07_phone_1901_finalize_seal', ART);
      await phone.getByTestId('game-settings-trigger').tap();
      await expectIndexCard(phone.getByTestId('game-settings-panel'));
      await rec.recordStep(phone, '08_phone_1901_game_settings_card');
      await phone.keyboard.press('Escape');
      await expect(phone.getByTestId('game-settings-panel')).toHaveCount(0);
      await phone.getByTestId('account-menu-trigger').tap();
      await expectIndexCard(phone.getByTestId('account-menu-panel'));
      await rec.recordStep(phone, '09_phone_1901_account_card');
      await phone.keyboard.press('Escape');
      await expect(phone.getByTestId('account-menu-panel')).toHaveCount(0);
      await phone.goto('/');
      await expect(lobbyMiniMap(phone)).toHaveCSS(
        'background-color',
        LAMPLIT_SEA,
      );
      await rec.recordStep(phone, '10_phone_1901_lobby_lamplit_card', ART);

      // 5. Default keeps its look: no seal, rounded menus, the Classic card's sage sea.
      const plain = await openMatchInTheme(browser, gameId, 'default', false);
      rec.attachListeners(plain);
      await expect(sealOf(plain, 'btn-finalize-orders')).resolves.toBe('none');
      await plain.getByTestId('game-settings-trigger').click();
      await expect(plain.getByTestId('game-settings-panel')).not.toHaveCSS(
        'border-radius',
        '2px',
      );
      await rec.recordStep(plain, '11_default_no_seal_menu');
      await plain.keyboard.press('Escape');
      await plain.goto('/');
      await expect(lobbyMiniMap(plain)).toHaveCSS(
        'background-color',
        CLASSIC_SAGE,
      );
      await rec.recordStep(plain, '12_default_lobby_classic_card');

      rec.finalize('PASSED');
    } catch (err) {
      rec.finalize('FAILED');
      throw err;
    }
  });
});
