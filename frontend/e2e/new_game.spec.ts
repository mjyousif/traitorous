// @scenario new_game
// @description The new game page at /new and its waiting room: the essentials, the starting-board preview and At a glance, countries left out of play, a press rule, the pace (live vote lengths, and a long-term clock that runs from Start with +1 Day and Pause), a random draw (the pool, Start dealing the countries out and the note of what each player drew), players picking their starting forces in a Setup turn (a fleet, a waive, and an undecided country getting its usual units), creating the game into the waiting room (only the countries in play) where the host picks a country, a second player joining live, the seated players' chat and its carry-over into press, the host's Start, remembered settings and Reset, and the phone layout with the preview first.
import { type Browser, expect, type Page, test } from './fixtures';
import { DEFAULT_E2E_API_URL, ScenarioRecorder } from './helpers';
import { api, type Player, signInAs } from './match';

const stamp = Date.now().toString(36);
const HOST: Player = {
  id: `local_new_game_host_${stamp}`,
  email: `new.game.host.${stamp}@e2e.test`,
  name: 'Talleyrand',
  power: 'AUSTRIA',
};
const RIVAL: Player = {
  id: `local_new_game_rival_${stamp}`,
  email: `new.game.rival.${stamp}@e2e.test`,
  name: 'Metternich',
  power: 'RUSSIA',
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

      // 2. The essentials: a name and a press rule, each shown in the preview. Nobody picks a
      //    country here, the host included: that is done in the waiting room.
      const gameName = `Congress ${stamp}`;
      await name.fill(gameName);
      await expect(glance).toContainText('Picked in the waiting room');
      await expect(
        page.getByRole('group', { name: 'Country', exact: true }),
      ).toHaveCount(0);
      await expect(
        page.locator(
          '[data-testid="new-game-preview"] [data-testid="mini-map-unit"]',
        ),
      ).toHaveCount(22);
      await page.getByRole('button', { name: 'Public only' }).click();
      await expect(glance).toContainText('Public press only');
      await recorder.recordStep(page, '02_new_game_essentials');

      // 2b. Italy and Germany sit out: the preview drops their pieces.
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

      // 2c. The pace: long-term by default. Live takes exactly three vote lengths.
      await expect(page.getByTestId('new-game-glance-pace')).toContainText(
        'Long-term',
      );
      await page.getByTestId('pace-live').click();
      await expect(page.getByTestId('new-game-glance-pace')).toContainText(
        'Live',
      );
      await expect(page.getByTestId('pace-vote-45')).toBeDisabled();
      await page.getByTestId('pace-vote-15').click();
      await expect(page.getByTestId('new-game-create')).toBeDisabled();
      await page.getByTestId('pace-vote-45').click();
      await expect(page.getByTestId('new-game-glance-pace')).toContainText(
        '20 min, 30 min, 45 min',
      );
      await page.getByTestId('new-game-pace').scrollIntoViewIfNeeded();
      await recorder.recordStep(page, '02c_pace_live');
      // This game is long-term, its orders running two days.
      await page.getByTestId('pace-long').click();
      await page.getByTestId('pace-long-orders').selectOption('2');
      await expect(page.getByTestId('new-game-glance-pace')).toContainText(
        'Orders 2 days, Retreats 1 day, Builds 1 day',
      );
      await recorder.recordStep(page, '02d_pace_long_term');

      // 3. A private game waits for its passcode.
      await page.getByRole('button', { name: 'Private', exact: true }).click();
      await expect(page.getByTestId('new-game-create')).toBeDisabled();
      await expect(page.getByTestId('new-game-problem')).toHaveText(
        'A private game needs a passcode.',
      );
      await recorder.recordStep(page, '03_private_needs_passcode');
      await page.getByRole('button', { name: 'Public', exact: true }).click();

      // 4. Create opens the waiting room with the host in no seat yet: they pick a country there
      //    like everyone else. Then the link to invite with, and Start waiting for a second player.
      await page.getByTestId('new-game-create').click();
      await page.waitForURL(/\/game\/mp_/, { timeout: 15000 });
      const room = page.getByTestId('waiting-room');
      await expect(room).toBeVisible({ timeout: 15000 });
      const gameId = new URL(page.url()).pathname.split('/').pop()!;
      await expect(room).toContainText(
        'Pick your country, invite your players, then start the game.',
      );
      await expect(page.getByTestId('waiting-room-chat')).toHaveCount(0);
      await recorder.recordStep(page, '03b_waiting_room_pick_country');
      await room.getByTestId('waiting-room-claim-AUSTRIA').click();
      await expect(room.getByTestId('waiting-room-seat-AUSTRIA')).toContainText(
        'Host',
      );
      await expect(room.getByTestId('waiting-room-link')).toContainText(
        `/game/${gameId}`,
      );
      await expect(page.getByTestId('waiting-room-start')).toBeDisabled();
      await expect(page.getByTestId('waiting-room-start-problem')).toHaveText(
        'A game needs at least two players to start.',
      );
      const loaded = await api(HOST, `/api/game?game_id=${gameId}`);
      expect(loaded.summary.status).toBe('pregame');
      expect(loaded.state.rules.press).toBe('public');
      expect(loaded.state.rules.start_unlock).toBe('two_players');
      expect([...loaded.state.rules.inactive_powers].sort()).toEqual([
        'GERMANY',
        'ITALY',
      ]);
      expect(loaded.summary.name).toBe(gameName);
      // The pace is set, but no clock runs before Start.
      expect(loaded.state.timer_settings.mode).toBe('long');
      expect(loaded.state.timer_settings.movement_minutes).toBe(2 * 24 * 60);
      expect(loaded.state.timer).toBeNull();
      await expect(page.getByTestId('waiting-room-pace')).toContainText(
        'Long-term',
      );
      // The waiting room offers only the countries in play.
      await expect(room.getByTestId('waiting-room-seat-ITALY')).toHaveCount(0);
      await expect(room.getByTestId('waiting-room-seat-GERMANY')).toHaveCount(
        0,
      );
      await recorder.recordStep(page, '04_waiting_room_host_alone');

      // 5. A second player's seat appears live; the host can start, and the board opens with
      //    the rule in force on the server and in press.
      await api(RIVAL, `/api/games/${gameId}/join`, {
        power: RIVAL.power,
        display_name: RIVAL.name,
      });
      await expect(room.getByTestId('waiting-room-seat-RUSSIA')).toContainText(
        'Metternich',
      );
      await expect(page.getByTestId('waiting-room-start')).toBeEnabled();
      await expect(
        room.getByTestId('waiting-room-remove-RUSSIA'),
      ).toBeVisible();
      await recorder.recordStep(page, '05_waiting_room_ready');

      // 5b. The seated players chat: the rival's message arrives live, the host answers, and
      //     someone without a seat is refused the chat.
      const chat = page.getByTestId('waiting-room-chat');
      await expect(chat.getByTestId('press-destination')).toContainText(
        'Kept as public press.',
      );
      await api(RIVAL, `/api/press?game_id=${gameId}`, {
        power: RIVAL.power,
        body: 'Ready when you are.',
      });
      await expect(chat.getByTestId('press-message')).toContainText(
        'Ready when you are.',
      );
      await expect(chat.getByTestId('press-message')).toContainText(
        'Metternich',
      );
      await chat.getByTestId('press-input').fill('Good luck, Metternich.');
      await chat.getByTestId('press-send').click();
      await expect(chat.getByTestId('press-message')).toHaveCount(2);
      await expect(chat.getByTestId('press-anonymous')).toHaveCount(0);
      const outsider = await fetch(
        `${DEFAULT_E2E_API_URL}/api/press?game_id=${gameId}`,
      ).then((r) => r.status);
      expect(outsider).toBe(403);
      await recorder.recordStep(page, '05b_waiting_room_chat');

      await page.getByTestId('waiting-room-start').click();
      await page.waitForSelector('[data-testid="unit-token"]', {
        timeout: 15000,
      });
      const started = await api(HOST, `/api/game?game_id=${gameId}`);
      // Italy and Germany start with no units, and nobody can take their seat.
      expect(
        started.state.units.filter((u: { power: string }) =>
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
      expect(started.summary.participants.AUSTRIA).toBeTruthy();
      await expect(page.getByTestId('press-rule-note')).toContainText(
        'Public press only',
      );
      // The chat carries over as the game's public press, under its own divider.
      const press = page.locator('[data-testid="press-message"]:visible');
      await expect(press).toHaveCount(2, { timeout: 10000 });
      await expect(press.first()).toContainText('Ready when you are.');
      await expect(
        page.getByText('Waiting room', { exact: true }).first(),
      ).toBeVisible();
      await recorder.recordStep(page, '06_started_board_public_press');

      // 6b. The long-term clock started with the game: two days, no vote, and the players
      //     can ask for another day or a pause.
      expect(started.state.timer.stage).toBe('running');
      expect(started.state.timer.minutes).toBe(2 * 24 * 60);
      await page.getByTestId('top-bar-timer-trigger').click();
      await expect(page.getByTestId('btn-timer-extend')).toContainText(
        '1 Day (0/2)',
      );
      await page.getByTestId('btn-timer-pause').click();
      await expect(page.getByTestId('btn-timer-pause')).toContainText(
        'Pause (1/2)',
      );
      await recorder.recordStep(page, '06b_long_term_clock');

      // 7. The next game starts from these settings, with a new name; Reset forgets them.
      await page.goto('/new');
      await expect(page.getByTestId('country-in-play-ITALY')).toHaveAttribute(
        'aria-pressed',
        'false',
      );
      await pressed(page, 'Public only');
      await expect(page.getByTestId('pace-long-orders')).toHaveValue('2');
      await expect(page.getByLabel('Game name')).not.toHaveValue(gameName);
      await recorder.recordStep(page, '07_remembered_settings');
      await page.getByTestId('new-game-reset').click();
      await expect(page.getByTestId('country-in-play-ITALY')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await pressed(page, 'Full press');
      await expect(page.getByTestId('pace-long-orders')).toHaveValue('3');
      await expect(page.getByTestId('new-game-glance')).toContainText(
        'Classic rules',
      );
      await recorder.recordStep(page, '08_reset_to_defaults');

      // 8b. A random draw: Start waits for a full pool. Five countries sit out, so two players
      //     fill it.
      await page.getByTestId('assignment-random').click();
      await expect(page.getByTestId('start-unlock')).toHaveCount(0);
      for (const out of ['ITALY', 'GERMANY', 'AUSTRIA', 'RUSSIA', 'TURKEY']) {
        await page.getByTestId(`country-in-play-${out}`).click();
      }
      const drawGlance = page.getByTestId('new-game-glance');
      await expect(drawGlance).toContainText('Drawn at Start');
      await expect(drawGlance).toContainText('Random draw');
      await page.getByLabel('Game name').fill(`Lottery ${stamp}`);
      await page.getByTestId('assignment').scrollIntoViewIfNeeded();
      await recorder.recordStep(page, '08b_random_draw_page');

      await page.getByTestId('new-game-create').click();
      await page.waitForURL(/\/game\/mp_/, { timeout: 15000 });
      const pool = page.getByTestId('waiting-room-pool');
      await expect(pool).toBeVisible({ timeout: 15000 });
      const drawId = new URL(page.url()).pathname.split('/').pop()!;
      // The host signs up to the pool like everyone else.
      await expect(pool.getByTestId('waiting-room-pool-player')).toHaveCount(0);
      await page.getByTestId('waiting-room-sign-up').click();
      await expect(pool.getByTestId('waiting-room-pool-player')).toHaveCount(1);
      await expect(pool.getByTestId('waiting-room-pool-open')).toHaveCount(1);
      await expect(page.getByTestId('waiting-room-start-problem')).toHaveText(
        'The draw needs a full pool (1 of 2 signed up).',
      );
      // The rival signs up without naming a country, and says hello from the pool.
      await api(RIVAL, `/api/games/${drawId}/join`, {
        display_name: RIVAL.name,
      });
      await expect(pool.getByTestId('waiting-room-pool-player')).toHaveCount(2);
      const rivalPlace = (await api(RIVAL, `/api/game?game_id=${drawId}`))
        .summary.participants;
      const placeOf = (id: string) =>
        Object.keys(rivalPlace).find((p) => rivalPlace[p].user_id === id);
      await api(RIVAL, `/api/press?game_id=${drawId}`, {
        power: placeOf(RIVAL.id) ?? 'ENGLAND',
        body: 'May the draw be kind.',
      });
      const poolChat = page.getByTestId('waiting-room-chat');
      await expect(poolChat.getByTestId('press-author')).toHaveText(
        'Metternich',
      );
      await expect(page.getByTestId('waiting-room-start')).toBeEnabled();
      await recorder.recordStep(page, '08c_random_draw_pool_full');

      // 8d. Start deals the two countries out; the board opens on the host's with a note.
      await page.getByTestId('waiting-room-start').click();
      await page.waitForSelector('[data-testid="unit-token"]', {
        timeout: 15000,
      });
      const drawn = await api(HOST, `/api/game?game_id=${drawId}`);
      expect(Object.keys(drawn.summary.participants).sort()).toEqual([
        'ENGLAND',
        'FRANCE',
      ]);
      const hostDrew = Object.keys(drawn.summary.participants).find(
        (p) => drawn.summary.participants[p].user_id === HOST.id,
      )!;
      const drewName = hostDrew === 'FRANCE' ? 'France' : 'England';
      await expect(page.getByTestId('toast-banner')).toContainText(
        `You drew ${drewName}.`,
      );
      // The pool's message is still signed by its player, with no country.
      const drawPress = page.locator('[data-testid="press-message"]:visible');
      await expect(drawPress.getByTestId('press-author')).toHaveText(
        'Metternich',
      );
      // The five countries that sit out tint none of their home land (#750).
      for (const prov of ['FIN', 'UKR', 'PRU', 'BOH', 'PIE', 'ARM']) {
        await expect(
          page.locator(
            `[data-testid="province-path"][data-province-id="${prov}"]`,
          ),
        ).not.toHaveAttribute('data-owner');
      }
      await expect(
        page.locator('[data-testid="province-path"][data-province-id="BUR"]'),
      ).toHaveAttribute('data-owner', 'FRANCE');
      await recorder.recordStep(page, '08d_random_draw_started');

      // 8e. Starting forces (#293): the game opens on an empty board in a Setup turn, where each
      //     player builds their own units. France and England play.
      await page.goto('/new');
      await page.getByTestId('new-game-reset').click();
      await page.getByTestId('starting-forces-choose').click();
      for (const out of ['ITALY', 'GERMANY', 'AUSTRIA', 'RUSSIA', 'TURKEY']) {
        await page.getByTestId(`country-in-play-${out}`).click();
      }
      await expect(page.getByTestId('new-game-glance')).toContainText(
        'Players pick starting units',
      );
      await page.getByLabel('Game name').fill(`Muster ${stamp}`);
      await page.getByTestId('new-game-create').click();
      await page.waitForURL(/\/game\/mp_/, { timeout: 15000 });
      const setupId = new URL(page.url()).pathname.split('/').pop()!;
      await page.getByTestId('waiting-room-claim-FRANCE').click();
      await api(RIVAL, `/api/games/${setupId}/join`, {
        power: 'ENGLAND',
        display_name: RIVAL.name,
      });
      await expect(page.getByTestId('waiting-room-start')).toBeEnabled({
        timeout: 15000,
      });
      await page.getByTestId('waiting-room-start').click();
      const setupBox = page.locator(
        '[data-testid="macro-phase-context-box"][data-phase="setup"]:visible',
      );
      await expect(setupBox).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('turn-chronicle-pill')).toContainText(
        'Setup',
      );
      await expect(page.getByTestId('unit-token')).toHaveCount(0);
      // Fleets in Marseilles and Brest; Paris stays empty.
      const slot = (home: string) =>
        page.locator(
          `[data-testid="build-macro-card"][data-home-province="${home}"]:visible`,
        );
      await slot('MAR').getByTestId('btn-build-fleet').click();
      await slot('BRE').getByTestId('btn-build-fleet').click();
      await slot('PAR').getByTestId('btn-build-waive').click();
      await expect(setupBox).toContainText('(2/3 assigned)');
      await recorder.recordStep(page, '08e_setup_turn_picks');

      // 8f. The rival leaves every centre undecided, so England gets its usual units; both
      //     finalize and the picks are revealed together in Spring 1901.
      await api(RIVAL, `/api/finalize?game_id=${setupId}`, {
        power: 'ENGLAND',
        force: true,
      });
      await page.getByTestId('btn-finalize-orders').click();
      await expect(page.getByTestId('turn-chronicle-pill')).toContainText(
        'Spring 1901',
        { timeout: 15000 },
      );
      const setupBoard = (await api(HOST, `/api/game?game_id=${setupId}`))
        .state;
      const placed = Object.fromEntries(
        setupBoard.units.map((u: { province: string; unit_type: string }) => [
          u.province,
          u.unit_type,
        ]),
      );
      expect(placed).toEqual({
        MAR: 'F',
        BRE: 'F',
        LON: 'F',
        EDI: 'F',
        LVP: 'A',
      });
      await recorder.recordStep(page, '08f_setup_revealed');

      // 8. On a phone the starting board leads the page and Create stays in reach.
      const phone = await hostPage(browser, true);
      page = phone;
      recorder.attachListeners(phone);
      // The two-country draw on a phone: the countries that sit out tint nothing (#750).
      await phone.goto(`/game/${drawId}`);
      await phone.waitForSelector('[data-testid="unit-token"]', {
        timeout: 15000,
      });
      await expect(
        phone.locator('[data-testid="province-path"][data-province-id="UKR"]'),
      ).not.toHaveAttribute('data-owner');
      await expect(
        phone.locator('[data-testid="province-path"][data-province-id="BUR"]'),
      ).toHaveAttribute('data-owner', 'FRANCE');
      await recorder.recordStep(phone, '09_phone_random_draw_board');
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
      await recorder.recordStep(phone, '09_phone_preview_first');
      await phone.getByTestId('pace-live').click();
      await phone.getByTestId('new-game-pace').scrollIntoViewIfNeeded();
      await recorder.recordStep(phone, '09b_phone_pace_live');
      await phone.getByTestId('new-game-variants').scrollIntoViewIfNeeded();
      await expect(phone.getByTestId('new-game-create')).toBeInViewport();
      await recorder.recordStep(phone, '10_phone_variants_create_bar');

      // 9. A waiting room on a phone: one column, the board first, Start in reach.
      const waiting = await api(HOST, '/api/games', {
        name: `Phone Room ${stamp}`,
        creator_power: HOST.power,
      });
      await phone.goto(`/game/${waiting.game_id}`);
      await expect(phone.getByTestId('waiting-room')).toBeVisible({
        timeout: 15000,
      });
      const roomLayout = await phone.evaluate(() => {
        const rect = (id: string) =>
          document
            .querySelector(`[data-testid="${id}"]`)!
            .getBoundingClientRect();
        return {
          boardFirst:
            rect('waiting-room-preview').top < rect('waiting-room-players').top,
          startBottom: rect('waiting-room-start').bottom,
          innerHeight: window.innerHeight,
          sideways:
            document.documentElement.scrollWidth >
            document.documentElement.clientWidth,
        };
      });
      expect(roomLayout.boardFirst).toBe(true);
      expect(roomLayout.startBottom).toBeLessThanOrEqual(
        roomLayout.innerHeight,
      );
      expect(roomLayout.sideways).toBe(false);
      await recorder.recordStep(phone, '11_phone_waiting_room');
      await phone.getByTestId('waiting-room-invite').scrollIntoViewIfNeeded();
      await recorder.recordStep(phone, '12_phone_waiting_room_invite');

      recorder.finalize('PASSED');
    } catch (err) {
      if (page) await recorder.recordStep(page, 'error_state').catch(() => {});
      recorder.finalize('FAILED');
      throw err;
    }
  });
});
