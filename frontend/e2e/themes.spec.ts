// @scenario themes
// @description Interface themes and map looks, two separate choices: Display Settings' Theme (starting on 1901 with Kriegsspiel blocks) restyles the app and the pieces and leaves the map as it is, and Board Appearance's Map style (starting on the painted Map Table, whatever the theme) changes only the map: the light Map Table, Lamplit, Classic, and Pearl (vivid countries over pearl land, a deep blue sea). Slate's own piece marks, Frutiger Aero's glass bubbles, the player's own army and fleet marks on a theme's pieces, and both choices kept after a reload; then in a 1901 match, the wax seal on Finalize (gone once finalized, back on unlock), the lobby card's map in the Map Table's dark sea and stone, and Slate's plain button with the Classic card. Desktop and phone.
// @alias map_looks
import { type Browser, expect, type Page, test } from './fixtures';
import { ScenarioRecorder } from './helpers';
import { createMatch, openMatch, type Player, postSeatOrder } from './match';
import { createSandbox, openSandbox, type SandboxBoard } from './sandbox';

const LAMPLIT = /\/art\/skins\/lamplit\//;
const PEARL = /\/art\/skins\/pearl\//;
/** Classic is the pack's own art, outside `skins`. */
const CLASSIC = /\/art\/background\.webp/;
/** A map step waits this long for the look's art to paint before its picture. */
const ART = { settleMs: 800 };

/** The lobby card's sea under its wash: the Map Table's `seaBackdrop`, or the mini map's own sage. */
const TABLE_SEA = 'rgb(11, 26, 38)';
const CLASSIC_SAGE = 'rgb(185, 195, 180)';
/** Impassable land on a thumbnail: the Map Table's dark stone, or the mini map's own pale stone. */
const TABLE_STONE = 'rgb(41, 34, 28)';
const CLASSIC_STONE = 'rgb(200, 194, 173)';
const TABLE_CARD = { sea: TABLE_SEA, stone: TABLE_STONE };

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

/** France's seat in the match, in a desktop or phone browser already set to `theme` (and `mapLook`). */
async function openMatchInTheme(
  browser: Browser,
  gameId: string,
  theme: 'slate' | '1901',
  phone: boolean,
  mapLook?: string,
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
  await context.addInitScript(
    (picked) => {
      localStorage.setItem('traitorous_display_prefs', JSON.stringify(picked));
    },
    { theme, mapLook },
  );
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

/** The player's game in the lobby: its mini map's sea and its impassable stone. */
async function expectLobbyCard(
  page: Page,
  look: { sea: string; stone: string },
) {
  await expect(lobbyMiniMap(page)).toHaveCSS('background-color', look.sea);
  await expect(
    lobbyMiniMap(page).locator('[data-impassable-id]').first(),
  ).toHaveCSS('fill', look.stone);
}

function lobbyMiniMap(page: Page) {
  return page.getByTestId('my-game-card').getByTestId('mini-map').first();
}

/** The map's background art: Classic's own image, or a look's. */
function backgroundArt(page: Page) {
  return page.locator('.authentic-background-layer image').first();
}

/** The Map Table: the land painted as one picture, on the look's own background art. */
async function expectPaintedMap(page: Page) {
  await expect(page.getByTestId('painted-map').first()).toHaveAttribute(
    'href',
    /^blob:/,
    { timeout: 15000 },
  );
  await expect(page.getByTestId('territory-wash')).toHaveCount(0);
}

/** Pieces of one body (`block`, `bubble`) on the board. */
function piecesOf(page: Page, body: string) {
  return page.locator(`[data-testid="unit-token"] [data-piece-body="${body}"]`);
}

/** Opens Display Settings on one of its tabs, or changes the tab when it is open already. */
async function openSettings(
  page: Page,
  phone: boolean,
  tab: 'theme' | 'board',
) {
  const press = (selector: string) =>
    phone
      ? page.getByTestId(selector).tap()
      : page.getByTestId(selector).click();
  const settings = page.getByTestId('display-settings-page');
  if ((await settings.count()) === 0) {
    await press('account-menu-trigger');
    await press('account-menu-display-settings');
    await expect(settings).toBeVisible();
  }
  await press(`display-category-${tab}`);
  await expect(page.getByTestId(`display-category-${tab}`)).toHaveAttribute(
    'aria-selected',
    'true',
  );
  return settings;
}

/** Picks a map style on the open Board Appearance tab. */
async function pickMap(page: Page, look: string) {
  const radio = page.getByTestId(`display-map-look-${look}`);
  await radio.scrollIntoViewIfNeeded();
  await radio.check({ force: true });
  await expect(radio).toBeChecked();
}

async function pickTheme(page: Page, theme: 'slate' | 'aero' | '1901') {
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
    .getByTestId(`display-theme-unit-mark-${mark}`)
    .scrollIntoViewIfNeeded();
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
  const back = page.getByTestId('display-settings-return');
  await (phone ? back.tap() : back.click());
  await expect(page.getByTestId('display-settings-page')).toHaveCount(0);
  await page.waitForSelector('[data-testid="unit-token"]', { timeout: 15000 });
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
  test('a theme restyles the app and its pieces, a map style only the map, on desktop and phone', async ({
    browser,
  }) => {
    // Every theme and map look, on desktop and then on a phone.
    test.setTimeout(90_000);
    const rec = new ScenarioRecorder('themes');
    try {
      const board = await createSandbox('standard_1901', 'FRANCE');
      const page = await openBoard(browser, board, false);
      rec.attachListeners(page);

      // 1. Default (1901): Kriegsspiel blocks on the Map Table, its land painted as one picture.
      await expect(page.locator('html')).toHaveAttribute('data-theme', '1901');
      await expectPaintedMap(page);
      await expect(piecesOf(page, 'block')).toHaveCount(22);
      await expect(piecesOf(page, 'bubble')).toHaveCount(0);
      await rec.recordStep(page, '01_1901_map_table_default', ART);

      // 2. The Theme tab: each theme drawn in its own style. Map style starts on the Map Table.
      const settings = await openSettings(page, false, 'theme');
      await rec.recordStep(page, '02_theme_choice');
      await openSettings(page, false, 'board');
      await expect(
        settings.getByTestId('display-map-look-table'),
      ).toBeChecked();

      // 2b. The light Map Table, then Lamplit, whose colours glow along each frontier.
      await closeSettings(page, false);
      const picture = page.getByTestId('painted-map').first();
      await expectPaintedMap(page);
      const dark = await picture.getAttribute('href');
      await openSettings(page, false, 'board');
      await pickMap(page, 'table-light');
      await rec.recordStep(page, '02b_light_map_picked');
      await closeSettings(page, false);
      await expectPaintedMap(page);
      expect(await picture.getAttribute('href')).not.toBe(dark);
      await rec.recordStep(page, '02c_map_table_light_board', ART);
      await openSettings(page, false, 'board');
      await pickMap(page, 'lamplit');
      await closeSettings(page, false);
      await expect(backgroundArt(page)).toHaveAttribute('href', LAMPLIT, {
        timeout: 15000,
      });
      await expect(page.getByTestId('painted-map')).toHaveCount(0);
      await expect(page.getByTestId('territory-wash')).toHaveCount(1);
      await rec.recordStep(page, '02d_lamplit_board', ART);

      // 3. Slate: the player's own pieces replace the theme blocks and the map stays Lamplit. Then
      // the Classic map.
      await openSettings(page, false, 'theme');
      await pickTheme(page, 'slate');
      await closeSettings(page, false);
      await expect(backgroundArt(page)).toHaveAttribute('href', LAMPLIT);
      await openSettings(page, false, 'board');
      await pickMap(page, 'classic');
      await expect(settings.getByTestId('display-unit-mark-icons')).toHaveCount(
        1,
      );
      await rec.recordStep(page, '03_slate_settings');
      await closeSettings(page, false);
      await expect(piecesOf(page, 'block')).toHaveCount(0);
      await expect(backgroundArt(page)).toHaveAttribute('href', CLASSIC, {
        timeout: 15000,
      });
      await rec.recordStep(page, '04_slate_classic_board', ART);

      // 4. Frutiger Aero: glass bubbles replace the standard pieces, still on Classic. Then Pearl.
      await openSettings(page, false, 'theme');
      await pickTheme(page, 'aero');
      await rec.recordStep(page, '05_aero_settings');
      await closeSettings(page, false);
      await expect(piecesOf(page, 'bubble')).toHaveCount(22);
      await expect(backgroundArt(page)).toHaveAttribute('href', CLASSIC);
      await openSettings(page, false, 'board');
      await pickMap(page, 'pearl');
      await closeSettings(page, false);
      await expect(backgroundArt(page)).toHaveAttribute('href', PEARL, {
        timeout: 15000,
      });
      await rec.recordStep(page, '06_aero_pearl_board', ART);
      await page
        .locator('[data-testid="unit-token"][data-province="PAR"]')
        .click();
      await expect(
        page.locator('[data-testid="unit-token"][data-province="PAR"]'),
      ).toHaveAttribute('data-selected', 'true');
      await rec.recordStep(page, '06a_aero_selected_unit');
      await page.keyboard.press('Escape');

      // 5. Back to 1901 and the Map Table: a selected unit and its targets.
      await openSettings(page, false, 'theme');
      await pickTheme(page, '1901');
      await rec.recordStep(page, '06b_1901_settings_letter');
      await openSettings(page, false, 'board');
      await pickMap(page, 'table');
      await closeSettings(page, false);
      await expect(piecesOf(page, 'block')).toHaveCount(22);
      await expect(piecesOf(page, 'bubble')).toHaveCount(0);
      await expectPaintedMap(page);
      await page
        .locator('[data-testid="unit-token"][data-province="PAR"]')
        .click();
      await expect(
        page.locator('[data-testid="unit-token"][data-province="PAR"]'),
      ).toHaveAttribute('data-selected', 'true');
      await rec.recordStep(page, '07_1901_selected_unit');

      // 5b. The player's own marks on the 1901 blocks, and back to the theme's own.
      await page.keyboard.press('Escape');
      await openSettings(page, false, 'board');
      await pickThemeMarks(page, 'letters', false);
      await rec.recordStep(page, '07b_1901_letters_settings');
      await closeSettings(page, false);
      await expect(piecesOf(page, 'block')).toHaveCount(22);
      await expect(letteredPiecesOf(page, 'block')).toHaveCount(22);
      await rec.recordStep(page, '07c_1901_letters_board', ART);
      await openSettings(page, false, 'board');
      await pickThemeMarks(page, 'theme', false);
      await closeSettings(page, false);
      await expect(letteredPiecesOf(page, 'block')).toHaveCount(0);
      await rec.recordStep(page, '07d_1901_theme_marks_again', ART);

      // 6. Both choices are kept: switch to Slate, reload, and the lobby and board stay in Slate,
      // with the Map Table.
      await openSettings(page, false, 'theme');
      await pickTheme(page, 'slate');
      await closeSettings(page, false);
      await page.reload();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'slate');
      await rec.recordStep(page, '08_slate_lobby_after_reload');
      await page.goto('/sandboxes');
      await page.getByRole('button', { name: 'Open sandbox' }).click();
      await page.waitForSelector('[data-testid="unit-token"]', {
        timeout: 15000,
      });
      await expect(piecesOf(page, 'block')).toHaveCount(0);
      await expectPaintedMap(page);
      await rec.recordStep(page, '09_slate_board_after_reload', ART);

      // 8. Phone: starts in 1901 on the Map Table, then Aero with Pearl, then Slate, still on Pearl.
      const phone = await openBoard(browser, board, true);
      rec.attachListeners(phone);
      await expect(phone.locator('html')).toHaveAttribute('data-theme', '1901');
      await expect(piecesOf(phone, 'block')).toHaveCount(22);
      await expectPaintedMap(phone);
      // The sheet's Resolve shrinks to its label beside the sandbox's name: no room, so no seal.
      await expect(sealOf(phone, 'btn-adjudicate-phase')).resolves.toBe('none');
      await rec.recordStep(phone, '10_phone_1901_map_table', ART);
      await phone
        .locator('[data-testid="unit-token"][data-province="PAR"]')
        .tap();
      await expect(phone.getByTestId('unit-docked-bar')).toBeVisible();
      await rec.recordStep(phone, '10a_phone_1901_selected_unit');
      await phone.getByTestId('floating-close-btn').tap();
      // The player's own vehicle marks on the blocks, then in Aero's bubbles: one choice for both.
      await openSettings(phone, true, 'theme');
      await rec.recordStep(phone, '11_phone_theme_choice');
      await openSettings(phone, true, 'board');
      await pickThemeMarks(phone, 'vehicles', true);
      await rec.recordStep(phone, '11b_phone_theme_marks_settings');
      await closeSettings(phone, true);
      await rec.recordStep(phone, '11c_phone_1901_vehicles_board', ART);
      await openSettings(phone, true, 'theme');
      await pickTheme(phone, 'aero');
      await closeSettings(phone, true);
      await expect(piecesOf(phone, 'bubble')).toHaveCount(22);
      await expectPaintedMap(phone);
      await openSettings(phone, true, 'board');
      await pickMap(phone, 'pearl');
      await rec.recordStep(phone, '11d_phone_map_style');
      await closeSettings(phone, true);
      await expect(backgroundArt(phone)).toHaveAttribute('href', PEARL, {
        timeout: 15000,
      });
      await rec.recordStep(phone, '12_phone_aero_pearl', ART);
      await phone
        .locator('[data-testid="unit-token"][data-province="PAR"]')
        .tap();
      await expect(phone.getByTestId('unit-docked-bar')).toBeVisible();
      await rec.recordStep(phone, '12a_phone_aero_selected_unit');
      await phone.getByTestId('floating-close-btn').tap();
      await openSettings(phone, true, 'board');
      await pickThemeMarks(phone, 'theme', true);
      await closeSettings(phone, true);
      await rec.recordStep(phone, '12b_phone_aero_theme_marks_again', ART);
      await openSettings(phone, true, 'theme');
      await pickTheme(phone, 'slate');
      await closeSettings(phone, true);
      await expect(piecesOf(phone, 'bubble')).toHaveCount(0);
      await expect(backgroundArt(phone)).toHaveAttribute('href', PEARL);
      await rec.recordStep(phone, '13_phone_slate_pearl', ART);

      rec.finalize('PASSED');
    } catch (err) {
      rec.finalize('FAILED');
      throw err;
    }
  });

  test('with the Frutiger Aero flag off, a saved Aero shows 1901 and is not offered', async ({
    browser,
  }) => {
    const rec = new ScenarioRecorder('themes_aero_off');
    try {
      const board = await createSandbox('standard_1901', 'FRANCE');
      for (const phone of [false, true]) {
        const context = await browser.newContext(
          phone
            ? {
                viewport: { width: 390, height: 844 },
                hasTouch: true,
                isMobile: true,
              }
            : { viewport: { width: 1440, height: 900 } },
        );
        // The runner's server has the flag on, so turn it off on the way to this browser.
        await context.route('**/api/features', async (route) => {
          const response = await route.fetch();
          await route.fulfill({
            response,
            json: { ...(await response.json()), aero_theme: false },
          });
        });
        await context.addInitScript(() => {
          localStorage.setItem(
            'traitorous_display_prefs',
            JSON.stringify({ theme: 'aero' }),
          );
        });
        const page = await context.newPage();
        rec.attachListeners(page);
        await openSandbox(page, board);
        await expect(piecesOf(page, 'block')).toHaveCount(22, {
          timeout: 15000,
        });
        await expect(piecesOf(page, 'bubble')).toHaveCount(0);
        await expect(page.locator('html')).toHaveAttribute(
          'data-theme',
          '1901',
        );
        await expectPaintedMap(page);
        const settings = await openSettings(page, phone, 'theme');
        await expect(settings.getByTestId('display-theme-1901')).toBeChecked();
        await expect(settings.getByTestId('display-theme-slate')).toHaveCount(
          1,
        );
        await expect(settings.getByTestId('display-theme-aero')).toHaveCount(0);
        await rec.recordStep(
          page,
          phone ? '02_phone_aero_not_offered' : '01_aero_not_offered',
          ART,
        );
        expect(
          await page.evaluate(() =>
            localStorage.getItem('traitorous_display_prefs'),
          ),
        ).toBe('{"theme":"aero"}');
        await context.close();
      }
      rec.finalize('PASSED');
    } catch (err) {
      rec.finalize('FAILED');
      throw err;
    }
  });

  test('1901 seals Finalize and shows the Map Table on the lobby card', async ({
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

      // 2. The game's card in the lobby, its map in the Map Table's colours: the sea dark like the
      //    board's, impassable land in dark stone.
      await desktop.goto('/');
      await expectLobbyCard(desktop, TABLE_CARD);
      await rec.recordStep(desktop, '03_1901_lobby_map_table_card', ART);

      // 3. Phone: the same seal and lobby card.
      const phone = await openMatchInTheme(browser, gameId, '1901', true);
      rec.attachListeners(phone);
      await expect(sealOf(phone, 'btn-finalize-orders')).resolves.toContain(
        'data:image/svg+xml',
      );
      await rec.recordStep(phone, '04_phone_1901_finalize_seal', ART);
      await phone.goto('/');
      await expectLobbyCard(phone, TABLE_CARD);
      await rec.recordStep(phone, '05_phone_1901_lobby_map_table_card', ART);

      // 4. Slate has no seal. With the Classic map, the card has its sage sea and pale stone.
      const plain = await openMatchInTheme(
        browser,
        gameId,
        'slate',
        false,
        'classic',
      );
      rec.attachListeners(plain);
      await expect(sealOf(plain, 'btn-finalize-orders')).resolves.toBe('none');
      await rec.recordStep(plain, '06_slate_no_seal');
      await plain.goto('/');
      await expectLobbyCard(plain, {
        sea: CLASSIC_SAGE,
        stone: CLASSIC_STONE,
      });
      await rec.recordStep(plain, '07_slate_lobby_classic_card');

      // 5. 1901 guest sign-in screen: pill secondary buttons keep concentric dashed stitching (#795).
      for (const [label, vp, stepName] of [
        [
          'desktop',
          { viewport: { width: 1440, height: 900 } },
          '08_1901_guest_signin_desktop',
        ],
        [
          'phone',
          {
            viewport: { width: 390, height: 844 },
            hasTouch: true,
            isMobile: true,
          },
          '09_phone_1901_guest_signin',
        ],
      ] as const) {
        const guestCtx = await browser.newContext(vp);
        await guestCtx.addInitScript(() => {
          localStorage.setItem(
            'traitorous_display_prefs',
            JSON.stringify({ theme: '1901' }),
          );
        });
        const guestPage = await guestCtx.newPage();
        rec.attachListeners(guestPage);
        await guestPage.goto('/');
        await expect(guestPage.locator('html')).toHaveAttribute(
          'data-theme',
          '1901',
        );
        const passkeyBtn = guestPage.getByTestId('landing-passkey-btn');
        await expect(passkeyBtn).toBeVisible({ timeout: 15000 });
        const radii = await passkeyBtn.evaluate((el) => ({
          btn: getComputedStyle(el).borderRadius,
          decor: getComputedStyle(el, '::before').borderRadius,
        }));
        expect(radii.decor, `${label} ::before borderRadius`).toBe(radii.btn);
        await rec.recordStep(guestPage, stepName);
        await guestCtx.close();
      }

      rec.finalize('PASSED');
    } catch (err) {
      rec.finalize('FAILED');
      throw err;
    }
  });
});
