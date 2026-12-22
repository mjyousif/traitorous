// @scenario stats
// @description The public Statistics page (/stats): three multiplayer matches are won through the API, then Statistics is opened from the account menu and checked on desktop (country results, common moves, hot spots, the hot spots heatmap with each measure, the alliances/rivalries matrix, openings locked until 300 games) and on the phone layout.
import { type Browser, expect, type Page, test } from './fixtures';
import { DEFAULT_E2E_API_URL, ScenarioRecorder } from './helpers';

// A run's own players: a reused local server still holds the games of earlier runs.
const RUN_TAG = Date.now().toString(36);

interface Player {
  id: string;
  email: string;
  name: string;
}

const HOST: Player = {
  id: `local_stats_host_${RUN_TAG}`,
  email: 'stats.host@example.com',
  name: 'Statistician',
};
const BOB: Player = {
  id: `local_stats_bob_${RUN_TAG}`,
  email: 'stats.bob@example.com',
  name: 'Bob',
};

/** The unsigned token the app sends for a local demo sign-in (see lib/supabase.ts). */
function demoHeaders(player: Player): Record<string, string> {
  const encode = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString('base64');
  const token = `${encode({ alg: 'none', typ: 'JWT' })}.${encode({ sub: player.id, email: player.email, exp: Math.floor(Date.now() / 1000) + 3600 })}.`;
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

async function api(player: Player, path: string, body?: object) {
  const res = await fetch(`${DEFAULT_E2E_API_URL}${path}`, {
    method: 'POST',
    headers: demoHeaders(player),
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok)
    throw new Error(`${path} failed (${res.status}): ${await res.text()}`);
  return res.json();
}

/** A real two-player match that France wins in Fall 1907 by taking Tunis for its 18th centre. */
async function winMatch(n: number): Promise<string> {
  const game = await api(HOST, '/api/games', {
    name: `Stats Match ${n}`,
    creator_power: 'FRANCE',
  });
  const gameId = game.game_id as string;
  await api(BOB, `/api/games/${gameId}/join`, { power: 'GERMANY' });
  // A new match waits in its waiting room until the host starts it.
  await api(HOST, `/api/games/${gameId}/start`, {});

  const state = await api(HOST, `/api/admin/set-turn?game_id=${gameId}`, {
    season: 'Fall',
    year: 1907,
    phase: 'Movement',
  });
  const provinces = state.provinces as
    | Record<string, { is_supply_center: boolean }>
    | undefined;
  const bootstrap =
    provinces ??
    (
      await (
        await fetch(`${DEFAULT_E2E_API_URL}/api/game?game_id=${gameId}`, {
          headers: demoHeaders(HOST),
        })
      ).json()
    ).provinces;
  const centers = Object.keys(bootstrap)
    .filter(
      (id) => bootstrap[id]?.is_supply_center && id !== 'TUN' && id !== 'PAR',
    )
    .sort()
    .slice(0, 16);
  const ownership: Record<string, string> = { PAR: 'FRANCE' };
  for (const sc of centers) ownership[sc] = 'FRANCE';

  await api(HOST, `/api/admin/board-edit?game_id=${gameId}`, {
    expected_revision: state.board_revision ?? state.state_revision,
    expected_season: state.season,
    expected_year: state.year,
    expected_phase: state.phase,
    units: [
      { id: 'FRA_F_ION', power: 'FRANCE', unit_type: 'F', province: 'ION' },
      { id: 'FRA_A_PAR', power: 'FRANCE', unit_type: 'A', province: 'PAR' },
      { id: 'GER_A_MUN', power: 'GERMANY', unit_type: 'A', province: 'MUN' },
    ],
    ownership,
    orders: {
      FRA_F_ION: {
        unit_id: 'FRA_F_ION',
        power: 'FRANCE',
        unit_type: 'F',
        origin: 'ION',
        order_type: 'MOVE',
        target: 'TUN',
        is_explicit: true,
      },
    },
  });
  const resolved = await api(
    HOST,
    `/api/adjudicate?game_id=${gameId}&turn=${encodeURIComponent('Fall 1907 Movement')}`,
  );
  expect(resolved.winner).toBe('FRANCE');
  return gameId;
}

/** Signs a page in as the local demo host (the account menu is for signed-in players). */
async function signInAsHost(page: Page) {
  await page.context().addInitScript((user) => {
    localStorage.setItem(
      'traitorous_local_auth_user',
      JSON.stringify({
        id: user.id,
        email: user.email,
        displayName: user.name,
        isLocalDemo: true,
      }),
    );
  }, HOST);
}

async function openStatsFromMenu(page: Page) {
  await page.getByTestId('account-menu-trigger').first().click();
  const item = page.getByTestId('account-menu-stats');
  await expect(item).toBeVisible();
  await item.click();
  await expect(page).toHaveURL(/\/stats$/);
  await expect(page.getByTestId('global-stats-page')).toBeVisible();
}

async function phonePage(browser: Browser): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  return context.newPage();
}

test.describe('Scenario: Public Statistics page', () => {
  test('wins three matches, then reads them on /stats on desktop and phone', async ({
    page,
    browser,
  }) => {
    test.setTimeout(90000);
    const recorder = new ScenarioRecorder('stats');
    recorder.attachListeners(page);

    try {
      const games: string[] = [];
      for (let n = 1; n <= 3; n += 1) games.push(await winMatch(n));

      // The endpoint itself: anyone may read it, and it names no game.
      const raw = await fetch(`${DEFAULT_E2E_API_URL}/api/stats/global`);
      expect(raw.ok).toBe(true);
      const text = await raw.text();
      for (const gameId of games) expect(text).not.toContain(gameId);
      expect(text).not.toContain(HOST.name);

      // 1. Desktop: open Statistics from the account menu.
      await signInAsHost(page);
      await page.goto('/');
      await openStatsFromMenu(page);
      const totals = page.getByTestId('global-stats-totals');
      await expect(totals).toBeVisible({ timeout: 15000 });
      const finished = Number(
        (await totals.locator('span').first().textContent()) ?? '0',
      );
      expect(finished).toBeGreaterThanOrEqual(3);
      const france = page.getByTestId('global-country-france');
      await expect(france).toBeVisible();
      await recorder.recordStep(page, '01_desktop_stats_top');

      // 2. Hot spots and the alliances matrix, switched to rivalries.
      await page.getByTestId('global-stats-hot-spots').scrollIntoViewIfNeeded();
      await recorder.recordStep(page, '02_desktop_moves_and_hot_spots');

      // 2b. The heatmap: each match ended with France taking Tunis, so Tunis is the hottest
      // capture, and every measure can be shown. With zero bounces, Tunis stays grey (not blue).
      const heatmap = page.getByTestId('province-heatmap');
      await expect(heatmap).toBeVisible();
      const tunis = heatmap.locator('[data-province-id="TUN"]');
      await expect(page.getByTestId('heatmap-measure-bounces')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(page.getByTestId('heatmap-legend')).toContainText(
        'No bounces yet.',
      );
      const tunisBouncesFill = await tunis.evaluate(
        (el) => getComputedStyle(el).fill,
      );
      await heatmap.scrollIntoViewIfNeeded();
      await recorder.recordStep(page, '02a_desktop_heatmap_bounces');

      for (const measure of ['dislodgements', 'bounces', 'captures']) {
        await page.getByTestId(`heatmap-measure-${measure}`).click();
        await expect(
          page.getByTestId(`heatmap-measure-${measure}`),
        ).toHaveAttribute('aria-pressed', 'true');
      }
      await expect(tunis).toHaveCSS('fill', /.+/);
      const tunisCapturesFill = await tunis.evaluate(
        (el) => getComputedStyle(el).fill,
      );
      expect(tunisCapturesFill).not.toBe(tunisBouncesFill);
      await tunis.hover();
      await expect(page.getByTestId('heatmap-readout')).toContainText(
        /Tunis: [\d.]+ per game \(\d+ captures over \d+ games\)/,
      );
      await heatmap.scrollIntoViewIfNeeded();
      await recorder.recordStep(page, '02b_desktop_heatmap_captures');
      await page.getByTestId('global-matrix-attacks').click();
      await page.getByTestId('global-stats-openings').scrollIntoViewIfNeeded();
      await expect(page.getByTestId('global-openings-locked')).toContainText(
        'Openings unlock at 300 finished games',
      );
      await recorder.recordStep(page, '03_desktop_rivalries_and_openings');

      // 3. Back to the lobby via the top bar, then Back in the browser returns to /stats.
      await page.getByTestId('lobby-tab-games').click();
      await expect(page).toHaveURL(/\/games$/);
      await page.goBack();
      await expect(page.getByTestId('global-stats-page')).toBeVisible();

      // 4. Phone: the same page through the account menu.
      const phone = await phonePage(browser);
      recorder.attachListeners(phone);
      await signInAsHost(phone);
      await phone.goto('/');
      await openStatsFromMenu(phone);
      await expect(phone.getByTestId('global-stats-totals')).toBeVisible({
        timeout: 15000,
      });
      await expect(phone.getByTestId('compact-back-lobby-btn')).toBeVisible();
      await expect(phone.getByTestId('stats-back-lobby-btn')).toHaveCount(0);
      await recorder.recordStep(phone, '04_phone_stats_top');
      // Scroll the Country Results table horizontally to verify the right-edge columns & sticky Country column.
      const countriesTable = phone
        .getByTestId('global-stats-countries')
        .locator('table');
      const scrolled = await countriesTable.evaluate((table) => {
        const scroller = table.parentElement;
        if (!scroller) return { overflows: false, scrollLeft: 0 };
        const overflows = scroller.scrollWidth > scroller.clientWidth + 2;
        scroller.scrollLeft = scroller.scrollWidth;
        scroller.dispatchEvent(new Event('scroll'));
        return { overflows, scrollLeft: scroller.scrollLeft };
      });
      expect(scrolled.overflows).toBe(true);
      expect(scrolled.scrollLeft).toBeGreaterThan(0);
      await recorder.recordStep(phone, '04b_phone_countries_scrolled');
      await phone
        .getByTestId('global-stats-hot-spots')
        .scrollIntoViewIfNeeded();
      await recorder.recordStep(phone, '05_phone_hot_spots');
      // Phone: check the zero-bounces state too, then tap Tunis on captures.
      await phone
        .getByTestId('province-heatmap')
        .scrollIntoViewIfNeeded();
      await expect(phone.getByTestId('heatmap-legend')).toContainText(
        'No bounces yet.',
      );
      await recorder.recordStep(phone, '05a_phone_heatmap_bounces');
      // Tapping a province reads it out on the phone too.
      await phone.getByTestId('heatmap-measure-captures').tap();
      await phone
        .getByTestId('province-heatmap')
        .locator('[data-province-id="TUN"]')
        .tap();
      await expect(phone.getByTestId('heatmap-readout')).toContainText('Tunis');
      await recorder.recordStep(phone, '05b_phone_heatmap_tap');
      await phone
        .getByTestId('global-stats-alliances')
        .scrollIntoViewIfNeeded();
      await recorder.recordStep(phone, '06_phone_alliances');
      await phone.close();
      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    }
  });
});
