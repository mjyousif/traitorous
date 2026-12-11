// @scenario themes
// @description Interface themes and the map looks they pick: Display Settings' Theme choice on the Board Appearance tab, Frutiger Aero's glass bubbles over the Pearl map (vivid countries over pearl land, a deep blue sea), 1901's Kriegsspiel blocks over the Lamplit map (brass relief on the umber desk), the player's own army and fleet marks on the theme's pieces, Default on Classic, the theme kept after a reload (the lobby in 1901 too), and back to Default with the player's own piece style. Desktop and phone.
// @alias map_looks
import { type Browser, expect, type Page, test } from './fixtures';
import { ScenarioRecorder } from './helpers';
import { createSandbox, openSandbox, type SandboxBoard } from './sandbox';

const LAMPLIT = /\/art\/skins\/lamplit\//;
const PEARL = /\/art\/skins\/pearl\//;
/** A map step waits this long for the look's art to paint before its picture. */
const ART = { settleMs: 800 };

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
      await expect(
        modal.getByTestId('display-piece-style-select'),
      ).toBeVisible();
      await expect(modal.getByTestId('display-theme-pieces')).toHaveCount(0);
      await rec.recordStep(page, '02_theme_choice');

      // 3. Frutiger Aero: glass bubbles replace the piece style; Europe stays Classic.
      await pickTheme(page, 'aero');
      await expect(modal.getByTestId('display-theme-pieces')).toContainText(
        'Frutiger Aero theme brings its own pieces',
      );
      await expect(modal.getByTestId('display-piece-style-select')).toHaveCount(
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
      // The account copy is saved a moment after the pick, and a reload before it lands brings
      // back the account's older theme, so let the save finish (the reload below depends on it).
      await expect(
        page
          .getByTestId('display-settings-modal')
          .locator('[role="status"][data-state]'),
      ).toHaveAttribute('data-state', 'account');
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
      await expect(
        page
          .getByTestId('display-settings-modal')
          .locator('[role="status"][data-state]'),
      ).toHaveAttribute('data-state', 'account');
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

      // 7. Back to Default: Classic again, and the piece style choice is back, untouched.
      const again = await openBoardAppearance(page, false);
      await pickTheme(page, 'default');
      await expect(
        again.getByTestId('display-piece-style-select'),
      ).toBeVisible();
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
});
