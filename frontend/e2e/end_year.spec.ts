// @scenario end_year
// @description A game with an end year and quiet phases, on desktop and phone: both options on /new, the final year in the lobby, the waiting room and the standings, press closed during builds and open again with the next orders, and the Game Over modal when the end year decides the game by a win and by a tie.
import { type Browser, expect, type Page, test } from './fixtures';
import { ScenarioRecorder } from './helpers';
import {
  api,
  createMatch,
  openMatchIn,
  type Player,
  postSeatOrder,
  signInAs,
} from './match';

const stamp = Date.now().toString(36);
const player = (name: string, power: string): Player => ({
  id: `local_end_year_${name.toLowerCase()}_${stamp}`,
  email: `${name.toLowerCase()}.${stamp}@e2e.test`,
  name,
  power,
});
const HOST = player('Talleyrand', 'FRANCE');
const RIVAL = player('Metternich', 'GERMANY');
const NEWCOMER = player('Castlereagh', 'ENGLAND');

const VIEWS = [
  { view: 'desktop', phone: false },
  { view: 'phone', phone: true },
] as const;

async function signedIn(
  browser: Browser,
  phone: boolean,
  as = HOST,
): Promise<Page> {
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
  await signInAs(page, as);
  return page;
}

const resolve = (gameId: string) =>
  api(HOST, `/api/adjudicate?game_id=${gameId}`, {});

const march = (gameId: string, id: string, origin: string, target: string) =>
  postSeatOrder(HOST, gameId, {
    unit_id: id,
    unit_type: 'A',
    origin,
    order_type: 'MOVE',
    target,
  });

test.describe('Scenario: End year and quiet phases', () => {
  for (const { view, phone } of VIEWS) {
    test(`plays a game with both rules (${view})`, async ({ browser }) => {
      test.setTimeout(90000);
      const recorder = new ScenarioRecorder('end_year');
      const shot = (page: Page, step: string) =>
        recorder.recordStep(page, `${view}_${step}`);
      try {
        // 1. Both options on the new game page, then the waiting room and the lobby.
        const page = await signedIn(browser, phone);
        recorder.attachListeners(page);
        await page.goto('/new');
        await page.getByRole('tab', { name: 'Variants' }).click();
        await page.getByTestId('press-rule-quiet').click();
        await page.getByTestId('end-year-set').click();
        await expect(page.getByTestId('end-year-select')).toContainText('1907');
        await expect(page.getByTestId('new-game-glance')).toContainText(
          'Quiet phases, Ends in 1907',
        );
        await page.getByTestId('end-year-select').scrollIntoViewIfNeeded();
        await shot(page, '01_new_game_options');
        await page.getByTestId('new-game-create').click();
        await expect(page.getByTestId('waiting-room-glance')).toContainText(
          'Ends in 1907',
        );
        await page.getByTestId('waiting-room-glance').scrollIntoViewIfNeeded();
        await shot(page, '02_waiting_room');

        // 2. A match under way that ends in 1902, listed in the lobby.
        const gameId = await createMatch(
          `Short war ${view} ${stamp}`,
          HOST,
          [RIVAL],
          { rules: { press: 'quiet', end_year: 1902 } },
        );
        await page.goto('/');
        await expect(
          page.getByText('Ends in 1902').filter({ visible: true }).first(),
        ).toBeVisible();
        await shot(page, '03_lobby');
        const newcomer = await signedIn(browser, phone, NEWCOMER);
        await newcomer.goto('/');
        await newcomer.getByText('Join Game', { exact: true }).click();
        await expect(
          newcomer.getByTestId(`browser-row-${gameId}`),
        ).toContainText('Ends in 1902');
        await newcomer
          .getByTestId(`browser-row-${gameId}`)
          .scrollIntoViewIfNeeded();
        await shot(newcomer, '03b_open_games');

        // 3. Order turns are open to press, and the standings name the final year.
        const board = await openMatchIn(browser, HOST, gameId, phone);
        recorder.attachListeners(board);
        if (phone) await board.getByTestId('compact-tools-toggle').click();
        await expect(
          board.getByTestId('end-year-note').filter({ visible: true }),
        ).toContainText('Final year: 1902');
        await shot(board, '04_final_year_in_game');
        if (phone) await board.getByTestId('drawer-open-press-btn').click();
        const input = board
          .getByTestId('press-input')
          .filter({ visible: true });
        await expect(input).toBeEnabled();
        await shot(board, '05_press_open');

        // 4. France takes Spain, so builds are due and press closes.
        await march(gameId, 'FRA_A_MAR', 'MAR', 'SPA');
        await resolve(gameId);
        await resolve(gameId);
        await expect(input).toBeDisabled();
        await expect(
          board.getByTestId('press-destination').filter({ visible: true }),
        ).toContainText('It reopens with the Spring 1902 orders.');
        await shot(board, '06_press_quiet_in_builds');

        // 5. The next order turn opens it again; the end year's Fall ends the game.
        await resolve(gameId);
        await expect(input).toBeEnabled();
        await resolve(gameId);
        await resolve(gameId);
        const modal = board.getByTestId('game-over-modal');
        await expect(modal).toContainText(
          'The game reached its end year, 1902. You had the most, with 4 supply centers.',
        );
        await shot(board, '07_won_at_end_year');

        // 6. Nobody moves in the other game, so France and Germany tie.
        const tied = await createMatch(
          `Stalemate ${view} ${stamp}`,
          HOST,
          [RIVAL],
          { rules: { end_year: 1901 } },
        );
        await resolve(tied);
        const tie = await openMatchIn(browser, HOST, tied, phone);
        await resolve(tied);
        await expect(tie.getByTestId('game-over-modal')).toContainText(
          'France and Germany tied for the most supply centers and share the draw.',
        );
        await shot(tie, '08_tied_at_end_year');
        recorder.finalize('PASSED');
      } catch (err) {
        recorder.finalize('FAILED');
        throw err;
      }
    });
  }
});
