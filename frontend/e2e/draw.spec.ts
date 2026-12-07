// @scenario draw
// @description Coalition draw: France and Germany, holding a majority of supply centres between them, propose and accept a shared draw from the tools pane (desktop and the phone drawer); England sees the proposal read-only, and the game ends with the Draw modal and the DRAW top-bar pill.
import { type Browser, expect, type Page, test } from '@playwright/test';
import { DEFAULT_E2E_API_URL, ScenarioRecorder } from './helpers';

interface Player {
  id: string;
  email: string;
  name: string;
  power: string;
}

const ALICE: Player = {
  id: 'local_draw_alice',
  email: 'draw.alice@example.com',
  name: 'Alice',
  power: 'FRANCE',
};
const BOB: Player = {
  id: 'local_draw_bob',
  email: 'draw.bob@example.com',
  name: 'Bob',
  power: 'GERMANY',
};
const CAROL: Player = {
  id: 'local_draw_carol',
  email: 'draw.carol@example.com',
  name: 'Carol',
  power: 'ENGLAND',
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
    method: body ? 'POST' : 'GET',
    headers: demoHeaders(player),
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok)
    throw new Error(`${path} failed (${res.status}): ${await res.text()}`);
  return res.json();
}

/**
 * A match hosted by Alice (France) with Bob (Germany) and Carol (England), where France and
 * Germany hold nine supply centres each: 18 of 34, just over half.
 */
async function createMatch(name: string): Promise<string> {
  const created = await api(ALICE, '/api/games', {
    name,
    creator_power: ALICE.power,
    user_id: ALICE.id,
    email: ALICE.email,
    display_name: ALICE.name,
  });
  const gameId: string = created.game_id;
  for (const player of [BOB, CAROL]) {
    await api(player, `/api/games/${gameId}/join`, {
      power: player.power,
      user_id: player.id,
      email: player.email,
      display_name: player.name,
    });
  }
  // A new match waits in its waiting room until the host starts it.
  await api(ALICE, `/api/games/${gameId}/start`, {});

  const { state, provinces } = await api(ALICE, `/api/game?game_id=${gameId}`);
  const ownership: Record<string, string> = { ...state.ownership };
  const neutral = Object.keys(provinces)
    .filter((id) => provinces[id].is_supply_center && !ownership[id])
    .sort();
  // Three home centres each, plus six neutral centres each.
  neutral.slice(0, 6).forEach((id) => {
    ownership[id] = 'FRANCE';
  });
  neutral.slice(6, 12).forEach((id) => {
    ownership[id] = 'GERMANY';
  });
  await api(ALICE, `/api/admin/board-edit?game_id=${gameId}`, {
    expected_revision: state.board_revision ?? state.state_revision,
    expected_season: state.season,
    expected_year: state.year,
    expected_phase: state.phase,
    units: state.units,
    ownership,
    summary_lines: ['Set up a coalition majority for the draw scenario.'],
  });
  return gameId;
}

/** Opens the match as a signed-in demo player, in a browser of their own. */
async function openAs(
  browser: Browser,
  player: Player,
  matchName: string,
  phone = false,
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
  await context.addInitScript((user) => {
    localStorage.setItem(
      'traitorous_local_auth_user',
      JSON.stringify({
        id: user.id,
        email: user.email,
        displayName: user.name,
        isLocalDemo: true,
      }),
    );
  }, player);
  const page = await context.newPage();
  await page.goto('/');
  const row = page
    .locator('[data-testid="featured-game-hero"], [data-testid="my-game-row"]')
    .filter({ hasText: matchName });
  await row.getByRole('button', { name: /^Resume as/ }).click();
  await page.waitForSelector('[data-testid="unit-token"]', { timeout: 15000 });
  const ack = page.locator('[data-testid="admin-warning-acknowledge-btn"]');
  if (await ack.isVisible({ timeout: 3000 }).catch(() => false)) {
    await ack.click();
  }
  return page;
}

test.describe('Scenario: Coalition draw', () => {
  test('two powers holding a majority propose and accept a shared draw', async ({
    browser,
  }) => {
    const recorder = new ScenarioRecorder('draw');
    const matchName = `Draw ${Date.now()}`;
    try {
      await createMatch(matchName);
      const alice = await openAs(browser, ALICE, matchName);
      recorder.attachListeners(alice);

      // 1. France picks Germany: 9 + 9 = 18 centres, enough for a draw.
      const section = alice.locator('[data-testid="draw-section"]');
      await section.scrollIntoViewIfNeeded();
      await alice.locator('[data-testid="draw-propose-btn"]').click();
      const submit = alice.locator('[data-testid="draw-submit-btn"]');
      await expect(submit).toBeDisabled();
      await alice.locator('[data-testid="draw-partner-GERMANY"]').check();
      await expect(alice.locator('[data-testid="draw-total"]')).toHaveText(
        '18 of 18 centres',
      );
      await expect(submit).toBeEnabled();
      await recorder.recordStep(alice, '01_france_picks_partner');
      await submit.click();
      await expect(
        alice.locator('[data-testid="draw-pending-pill"]'),
      ).toBeVisible();
      await expect(
        alice.locator('[data-testid="draw-decline-btn"]'),
      ).toHaveText('Withdraw');
      await recorder.recordStep(alice, '02_draw_proposed');

      // 2. England sees the proposal but cannot answer it.
      const carol = await openAs(browser, CAROL, matchName);
      recorder.attachListeners(carol);
      const carolSection = carol.locator('[data-testid="draw-section"]');
      await carolSection.scrollIntoViewIfNeeded();
      await expect(carolSection).toContainText('proposes a draw');
      await expect(
        carol.locator('[data-testid="draw-accept-btn"]'),
      ).toHaveCount(0);
      await recorder.recordStep(carol, '03_england_sees_proposal');

      // 3. Germany, on a phone, accepts from the tools drawer and the game ends.
      const bob = await openAs(browser, BOB, matchName, true);
      recorder.attachListeners(bob);
      await bob.locator('[data-testid="compact-tools-toggle"]').click();
      const accept = bob.locator('[data-testid="draw-accept-btn"]');
      await accept.scrollIntoViewIfNeeded();
      await recorder.recordStep(bob, '04_germany_phone_drawer');
      await accept.click();

      const bobModal = bob.locator('[data-testid="game-over-modal"]');
      await expect(bobModal).toBeVisible({ timeout: 10000 });
      await expect(bobModal).toHaveAttribute('data-result', 'draw');
      await expect(bobModal).toContainText('A Shared Peace Is Signed');
      await recorder.recordStep(bob, '05_germany_draw_modal_phone');

      // 4. France gets the same modal; England is told it was left out.
      const aliceModal = alice.locator('[data-testid="game-over-modal"]');
      await expect(aliceModal).toBeVisible({ timeout: 10000 });
      await expect(aliceModal).toHaveAttribute('data-victory', 'true');
      await recorder.recordStep(alice, '06_france_draw_modal');

      const carolModal = carol.locator('[data-testid="game-over-modal"]');
      await expect(carolModal).toBeVisible({ timeout: 10000 });
      await expect(carolModal).toHaveAttribute('data-victory', 'false');
      await expect(carolModal).toContainText('was not party to the truce');
      await recorder.recordStep(carol, '07_england_draw_modal');

      // 5. Closing the modal leaves the DRAW pill in the top bar.
      await alice.locator('[data-testid="game-over-inspect-btn"]').click();
      const pill = alice.locator('[data-testid="game-over-pill"]');
      await expect(pill).toHaveText('DRAW');
      await expect(pill).toHaveAttribute('data-result', 'draw');
      await expect(alice.locator('[data-testid="draw-section"]')).toHaveCount(
        0,
      );
      await recorder.recordStep(alice, '08_draw_pill');

      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    }
  });
});
