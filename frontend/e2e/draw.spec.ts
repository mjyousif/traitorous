// @scenario draw
// @description Unanimous draw: France proposes a draw from the right sidebar, which lists every power still in the game; England sees who still has to answer, Germany accepts on a phone, and the game ends with the Draw modal and the DRAW top-bar pill only once England accepts too.
import { type Browser, expect, type Page, test } from './fixtures';
import { DEFAULT_E2E_API_URL, ScenarioRecorder } from './helpers';

// A run's own players: a reused local server still holds the games of earlier runs.
const RUN_TAG = Date.now().toString(36);

interface Player {
  id: string;
  email: string;
  name: string;
  power: string;
}

const ALICE: Player = {
  id: `local_draw_alice_${RUN_TAG}`,
  email: 'draw.alice@example.com',
  name: 'Alice',
  power: 'FRANCE',
};
const BOB: Player = {
  id: `local_draw_bob_${RUN_TAG}`,
  email: 'draw.bob@example.com',
  name: 'Bob',
  power: 'GERMANY',
};
const CAROL: Player = {
  id: `local_draw_carol_${RUN_TAG}`,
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

/** A match hosted by Alice (France) with Bob (Germany) and Carol (England). */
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

test.describe('Scenario: Unanimous draw', () => {
  test('a draw ends the game only once every remaining power accepts', async ({
    browser,
  }) => {
    const recorder = new ScenarioRecorder('draw');
    const matchName = `Draw ${Date.now()}`;
    try {
      await createMatch(matchName);
      const alice = await openAs(browser, ALICE, matchName);
      recorder.attachListeners(alice);

      // 1. France opens the draw panel: every seated power has to agree.
      await alice.locator('[data-testid="draw-propose-btn"]').click();
      const section = alice.locator('[data-testid="draw-section"]');
      for (const power of ['FRANCE', 'GERMANY', 'ENGLAND']) {
        await expect(
          section.locator(`[data-testid="draw-member-${power}"]`),
        ).toBeVisible();
      }
      await expect(
        alice.locator('[data-testid="draw-description"]'),
      ).toContainText('every power still in the game');
      await recorder.recordStep(alice, '01_france_sees_every_power');
      await alice.locator('[data-testid="draw-submit-btn"]').click();
      await expect(
        alice.locator('[data-testid="draw-decline-btn"]'),
      ).toHaveText('Withdraw');
      await expect(alice.locator('[data-testid="draw-waiting"]')).toHaveText(
        /Waiting on .+ and .+/,
      );
      await recorder.recordStep(alice, '02_draw_proposed');

      // 2. Germany, on a phone, accepts. The game goes on: England has not answered.
      const bob = await openAs(browser, BOB, matchName, true);
      recorder.attachListeners(bob);
      await expect(
        bob.locator('[data-testid="draw-propose-btn"]'),
      ).toHaveAttribute('data-proposed', 'true');
      await bob.locator('[data-testid="draw-propose-btn"]').click();
      // Raise the sheet to its full height so the footer's buttons are on screen.
      const handle = bob.getByTestId('bottom-sheet-handle');
      const sheet = bob.locator('[data-snap]').first();
      for (let i = 0; i < 2; i += 1) {
        const snap = await sheet.getAttribute('data-snap');
        if (snap === 'full') break;
        await handle.tap();
        await expect(sheet).not.toHaveAttribute('data-snap', snap ?? '');
      }
      const bobAccept = bob.locator('[data-testid="draw-accept-btn"]');
      await expect(bobAccept).toBeVisible();
      await recorder.recordStep(bob, '03_germany_phone_proposal');
      await bobAccept.click();
      await expect(bobAccept).toHaveCount(0);
      await expect(bob.locator('[data-testid="game-over-modal"]')).toHaveCount(
        0,
      );

      // 3. England sees who still has to answer and accepts: the game ends in a draw.
      const carol = await openAs(browser, CAROL, matchName);
      recorder.attachListeners(carol);
      await expect(
        carol.locator('[data-testid="draw-propose-btn"]'),
      ).toHaveAttribute('data-proposed', 'true');
      await carol.locator('[data-testid="draw-propose-btn"]').click();
      await expect(carol.locator('[data-testid="draw-waiting"]')).toHaveText(
        /^Waiting on [^,]+$/,
      );
      await expect(
        carol.locator('[data-testid="draw-member-ENGLAND"]'),
      ).not.toHaveAttribute('data-accepted', 'true');
      await recorder.recordStep(carol, '04_england_last_to_answer');
      await carol.locator('[data-testid="draw-accept-btn"]').click();

      for (const [page, step] of [
        [carol, '05_england_draw_modal'],
        [bob, '06_germany_draw_modal_phone'],
        [alice, '07_france_draw_modal'],
      ] as const) {
        const modal = page.locator('[data-testid="game-over-modal"]');
        await expect(modal).toBeVisible({ timeout: 10000 });
        await expect(modal).toHaveAttribute('data-result', 'draw');
        await expect(modal).toContainText('A Shared Peace Is Signed');
        await recorder.recordStep(page, step);
      }

      // 4. Closing the modal leaves the DRAW pill in the top bar.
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
