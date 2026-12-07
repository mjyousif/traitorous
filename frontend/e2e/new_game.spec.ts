// @scenario new_game
// @description The new game page at /new: the essentials, the starting-board preview and At a glance, countries left out of play, a press rule, creating the game, remembered settings and Reset, and the phone layout with the preview first.
import { type Browser, expect, type Page, test } from '@playwright/test';
import { ScenarioRecorder } from './helpers';
import { api, type Player, signInAs } from './match';

const stamp = Date.now().toString(36);
const HOST: Player = {
  id: `local_new_game_host_${stamp}`,
  email: `new.game.host.${stamp}@e2e.test`,
  name: 'Talleyrand',
  power: 'AUSTRIA',
};

async function hostPage(browser: Browser, phone: boolean): Promise<Page> {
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
  await signInAs(page, HOST);
  return page;
}

/** A country button's name also holds its flag's, so countries match loosely. */
const pressed = (page: Page, name: string, exact = true) =>
  expect(page.getByRole('button', { name, exact })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

/** The host's country picker, apart from the Countries in play toggles that share its names. */
const countryPicker = (page: Page) =>
  page.getByRole('group', { name: 'Country', exact: true });

test.describe('Scenario: New game page', () => {
  test('sets up a game, creates it, and remembers the settings', async ({
    browser,
  }) => {
    const recorder = new ScenarioRecorder('new_game');
    let page: Page | null = null;
    try {
      page = await hostPage(browser, false);
      recorder.attachListeners(page);

      // 1. Host game in the lobby opens the page, with a suggested name and classic rules.
      await page.goto('/');
      await page.getByRole('button', { name: 'Host game' }).click();
      await expect(page).toHaveURL(/\/new$/);
      const name = page.getByLabel('Game name');
      await expect(name).toHaveValue(/^Talleyrand's /);
      const glance = page.getByTestId('new-game-glance');
      await expect(glance).toContainText('Classic rules');
      await expect(glance).toContainText('Public');
      await recorder.recordStep(page, '01_new_game_defaults');

      // 2. The essentials: name, country and a press rule, each shown in the preview.
      const gameName = `Congress ${stamp}`;
      await name.fill(gameName);
      await countryPicker(page)
        .getByRole('button', { name: 'Austria' })
        .click();
      await expect(glance).toContainText('Austria');
      const mine = page.locator(
        '[data-testid="new-game-preview"] [data-testid="mini-map-unit"][data-mine="true"]',
      );
      await expect(mine).toHaveCount(3);
      await expect(
        page.locator(
          '[data-testid="new-game-preview"] [data-testid="mini-map-unit"]',
        ),
      ).toHaveCount(22);
      await page.getByRole('button', { name: 'Public only' }).click();
      await expect(glance).toContainText('Public press only');
      await recorder.recordStep(page, '02_new_game_essentials');

      // 2b. Italy and Germany sit out: the preview drops their pieces, the host's own country
      // stays locked in play.
      await expect(page.getByTestId('country-in-play-AUSTRIA')).toBeDisabled();
      await page.getByTestId('country-in-play-ITALY').click();
      await page.getByTestId('country-in-play-GERMANY').click();
      await expect(page.getByTestId('country-in-play-ITALY')).toHaveAttribute(
        'aria-pressed',
        'false',
      );
      await expect(glance).toContainText('5 countries');
      await expect(
        page.locator(
          '[data-testid="new-game-preview"] [data-testid="mini-map-unit"]',
        ),
      ).toHaveCount(16);
      await page.getByTestId('country-in-play-ITALY').scrollIntoViewIfNeeded();
      await recorder.recordStep(page, '02b_countries_in_play');

      // 3. A private game waits for its passcode.
      await page.getByRole('button', { name: 'Private', exact: true }).click();
      await expect(page.getByTestId('new-game-create')).toBeDisabled();
      await expect(page.getByTestId('new-game-problem')).toHaveText(
        'A private game needs a passcode.',
      );
      await recorder.recordStep(page, '03_private_needs_passcode');
      await page.getByRole('button', { name: 'Public', exact: true }).click();

      // 4. Create opens the board, with the rule in force on the server and in press.
      await page.getByTestId('new-game-create').click();
      await page.waitForURL(/\/game\/mp_/, { timeout: 15000 });
      await page.waitForSelector('[data-testid="unit-token"]', {
        timeout: 15000,
      });
      const gameId = new URL(page.url()).pathname.split('/').pop()!;
      const loaded = await api(HOST, `/api/game?game_id=${gameId}`);
      expect(loaded.state.rules.press).toBe('public');
      expect([...loaded.state.rules.inactive_powers].sort()).toEqual([
        'GERMANY',
        'ITALY',
      ]);
      // They start with no units, and nobody can take their seat.
      expect(
        loaded.state.units.filter((u: { power: string }) =>
          ['ITALY', 'GERMANY'].includes(u.power),
        ),
      ).toEqual([]);
      await expect(
        page.locator(
          '[data-testid="unit-token"][data-unit-power="ITALY"], [data-testid="unit-token"][data-unit-power="GERMANY"]',
        ),
      ).toHaveCount(0);
      await expect(page.locator('[data-testid="unit-token"]')).toHaveCount(16);
      // The standings list only the countries in play.
      await expect(
        page.locator('[data-testid="power-standing-card"]'),
      ).toHaveCount(5);
      expect(loaded.summary.name).toBe(gameName);
      expect(loaded.summary.participants.AUSTRIA).toBeTruthy();
      await expect(page.getByTestId('press-rule-note')).toContainText(
        'Public press only',
      );
      await recorder.recordStep(page, '04_created_board_public_press');

      // 5. The next game starts from these settings, with a new name; Reset forgets them.
      await page.goto('/new');
      await expect(
        countryPicker(page).getByRole('button', { name: 'Austria' }),
      ).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByTestId('country-in-play-ITALY')).toHaveAttribute(
        'aria-pressed',
        'false',
      );
      await pressed(page, 'Public only');
      await expect(page.getByLabel('Game name')).not.toHaveValue(gameName);
      await recorder.recordStep(page, '05_remembered_settings');
      await page.getByTestId('new-game-reset').click();
      await expect(
        countryPicker(page).getByRole('button', { name: 'France' }),
      ).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByTestId('country-in-play-ITALY')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await pressed(page, 'Full press');
      await expect(page.getByTestId('new-game-glance')).toContainText(
        'Classic rules',
      );
      await recorder.recordStep(page, '06_reset_to_defaults');

      // 6. On a phone the starting board leads the page and Create stays in reach.
      const phone = await hostPage(browser, true);
      page = phone;
      recorder.attachListeners(phone);
      await phone.goto('/new');
      await expect(phone.getByTestId('new-game-page')).toBeVisible({
        timeout: 15000,
      });
      const layout = await phone.evaluate(() => {
        const rect = (id: string) =>
          document
            .querySelector(`[data-testid="${id}"]`)!
            .getBoundingClientRect();
        return {
          previewFirst:
            rect('new-game-preview').top < rect('new-game-basics').top,
          createBottom: rect('new-game-create').bottom,
          innerHeight: window.innerHeight,
          sideways:
            document.documentElement.scrollWidth >
            document.documentElement.clientWidth,
        };
      });
      expect(layout.previewFirst).toBe(true);
      expect(layout.createBottom).toBeLessThanOrEqual(layout.innerHeight);
      expect(layout.sideways).toBe(false);
      await recorder.recordStep(phone, '07_phone_preview_first');
      await phone.getByTestId('new-game-variants').scrollIntoViewIfNeeded();
      await expect(phone.getByTestId('new-game-create')).toBeInViewport();
      await recorder.recordStep(phone, '08_phone_variants_create_bar');

      recorder.finalize('PASSED');
    } catch (err) {
      if (page) await recorder.recordStep(page, 'error_state').catch(() => {});
      recorder.finalize('FAILED');
      throw err;
    }
  });
});
