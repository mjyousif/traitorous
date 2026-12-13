// @scenario lobby_home
// @description Homepage for a player with games: the map hero of the game that needs them, the other-games strip, the ⋯ leave menu, a second player who gets no board and no private game, and a fresh load that goes from placeholders to the real lobby without flashing the sign-in page; and a new player's lobby on a phone, with New sandbox above the fold and the Join with code dialog.
import { type BrowserContext, expect, type Page, test } from './fixtures';
import {
  DEFAULT_E2E_API_URL,
  expectNoSidewaysScroll,
  expectNothingPastSideEdges,
  PHONE,
  ScenarioRecorder,
} from './helpers';
import { signInAs } from './match';

interface DemoUser {
  id: string;
  email: string;
  displayName: string;
}

const stamp = Date.now().toString(36);
const HOST: DemoUser = {
  id: `local_hero_host_${stamp}`,
  email: `hero.host.${stamp}@e2e.test`,
  displayName: 'Metternich',
};
const RIVAL: DemoUser = {
  id: `local_hero_rival_${stamp}`,
  email: `hero.rival.${stamp}@e2e.test`,
  displayName: 'Castlereagh',
};

/** The unsigned token the local demo sign-in sends; the dev backend accepts it. */
function authHeaders(user: DemoUser): Record<string, string> {
  const part = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString('base64');
  const token = `${part({ alg: 'none', typ: 'JWT' })}.${part({ sub: user.id, email: user.email, exp: Math.floor(Date.now() / 1000) + 3600 })}.`;
  return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
}

async function api<T>(user: DemoUser, path: string, body?: object): Promise<T> {
  const res = await fetch(`${DEFAULT_E2E_API_URL}${path}`, {
    method: 'POST',
    headers: authHeaders(user),
    body: body ? JSON.stringify(body) : undefined,
  });
  expect(res.ok, `${path} -> ${res.status}`).toBe(true);
  return res.json() as Promise<T>;
}

/** Signs a browser context in as a local demo account before any page script runs. */
async function signIn(context: BrowserContext, user: DemoUser) {
  await context.addInitScript((stored) => {
    localStorage.setItem('traitorous_local_auth_user', JSON.stringify(stored));
  }, { ...user, isLocalDemo: true, needsUsernameSetup: false });
}

/**
 * Records every `data-testid` that enters the page from its first paint, so a screen shown
 * for a single frame is still caught. Read it back with `seenTestIds`.
 */
async function watchTestIds(context: BrowserContext) {
  await context.addInitScript(() => {
    const seen = new Set<string>();
    (window as unknown as { __seenTestIds: Set<string> }).__seenTestIds = seen;
    const note = (node: Node) => {
      if (!(node instanceof Element)) return;
      const own = node.getAttribute('data-testid');
      if (own) seen.add(own);
      for (const el of node.querySelectorAll('[data-testid]')) {
        seen.add(el.getAttribute('data-testid')!);
      }
    };
    new MutationObserver((records) => {
      for (const r of records) r.addedNodes.forEach(note);
    }).observe(document, { childList: true, subtree: true });
  });
}

async function seenTestIds(page: Page): Promise<string[]> {
  return page.evaluate(() => [
    ...(window as unknown as { __seenTestIds: Set<string> }).__seenTestIds,
  ]);
}

test.describe('Scenario: Homepage map hero', () => {
  test('features the game that needs the player, and shows a rival no board', async ({ browser }) => {
    const recorder = new ScenarioRecorder('lobby_home');

    // The host has a public match already played a turn, and a private campaign.
    const played = await api<{ game_id: string }>(HOST, '/api/games', {
      name: `Hero Table ${stamp}`,
      creator_power: 'FRANCE',
      display_name: HOST.displayName,
    });
    await api(RIVAL, `/api/games/${played.game_id}/join`, {
      power: 'GERMANY',
      display_name: RIVAL.displayName,
    });
    await api(HOST, `/api/games/${played.game_id}/start`, {});
    await api(HOST, `/api/adjudicate?game_id=${played.game_id}`);
    const secret = await api<{ game_id: string }>(HOST, '/api/games', {
      name: `Hero Cabal ${stamp}`,
      creator_power: 'ITALY',
      display_name: HOST.displayName,
      is_private: true,
      passcode: 'e2e-passcode',
    });

    const hostContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const rivalContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    try {
      // 1. The host's homepage opens on the map hero, not the banner.
      await signIn(hostContext, HOST);
      const page = await hostContext.newPage();
      recorder.attachListeners(page);
      await page.goto('/');
      const hero = page.getByTestId('featured-game-hero');
      await expect(hero).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('lobby-hero')).toHaveCount(0);
      await expect(hero).toHaveAttribute('data-urgency', 'your-move');
      await expect(hero.getByTestId('hero-status')).toHaveText('Your move');

      // The hero draws the board: owned provinces are coloured and the host's units are ringed.
      const heroMap = hero.getByTestId('mini-map');
      await expect(heroMap).toHaveAttribute('data-has-board', 'true');
      expect(await heroMap.locator('[data-owner]').count()).toBeGreaterThan(20);
      // Land that is not a supply center shows who controls it: Burgundy is still French home
      // land, and Spain belongs to nobody.
      await expect(heroMap.locator('[data-province-id="BUR"]')).toHaveAttribute('data-owner', 'FRANCE');
      await expect(heroMap.locator('[data-province-id="UKR"]')).toHaveAttribute('data-owner', 'RUSSIA');
      expect(await heroMap.locator('[data-province-id="SPA"]').getAttribute('data-owner')).toBeNull();
      expect(await heroMap.locator('[data-testid="mini-map-unit"]').count()).toBe(22);
      expect(await heroMap.locator('[data-mine="true"]').count()).toBe(3);
      // Impassable land (Iceland, Ireland, Switzerland) is drawn apart from neutral provinces.
      await expect(heroMap.locator('[data-impassable-id="ireland"]').first()).toBeAttached();
      expect(await heroMap.locator('[data-province-id="SWI"]').count()).toBe(0);
      // The seas are outlined, and fleets are pentagons while armies are circles.
      expect(await heroMap.locator('[data-sea="true"]').count()).toBe(19);
      expect(await heroMap.locator('polygon[data-testid="mini-map-unit"]').count()).toBeGreaterThan(0);
      expect(await heroMap.locator('circle[data-testid="mini-map-unit"]').count()).toBeGreaterThan(0);

      // Both games wait on the host. The one that has resolved a turn takes the hero, and the
      // private campaign nobody has joined yet is still in its waiting room, in the strip.
      await expect(hero.getByTestId('hero-game-name')).toHaveText(`Hero Table ${stamp}`);
      await expect(hero.getByTestId('hero-seat')).toContainText('You are France · 3 centers');
      const strip = page.getByTestId('other-games-strip');
      await expect(strip.getByTestId('my-game-card')).toHaveCount(1);
      await expect(strip.getByTestId('my-game-name')).toHaveText(`Hero Cabal ${stamp}`);
      await expect(strip.getByTestId('my-game-status')).toHaveText('Not started');
      await expect(strip.getByTestId('mini-map')).toHaveAttribute('data-has-board', 'true');
      await recorder.recordStep(page, '01_host_map_hero');

      // The hero keeps its height in the lobby's flex column, so nothing below covers its
      // buttons (it once shrank to its border and the strip took every click).
      const heroLayout = await page.evaluate(() => {
        const heroBox = document
          .querySelector('[data-testid="featured-game-hero"]')!
          .getBoundingClientRect();
        const btn = document.querySelector('[data-testid="hero-enter-btn"]')!;
        const r = btn.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return { height: heroBox.height, buttonOnTop: !!hit && btn.contains(hit) };
      });
      expect(heroLayout.height).toBeGreaterThan(300);
      expect(heroLayout.buttonOnTop).toBe(true);

      // 2. Leaving sits behind the ⋯ menu and only opens the surrender dialog.
      await hero.getByTestId('game-actions-btn').click();
      await expect(hero.getByRole('menu')).toBeVisible();
      await recorder.recordStep(page, '02_leave_behind_menu');
      await page.keyboard.press('Escape');
      await expect(hero.getByRole('menu')).toHaveCount(0);

      // 3. The hero's button enters the game.
      await hero.getByTestId('hero-enter-btn').click();
      await page.waitForSelector('[data-testid="unit-token"]', { timeout: 15000 });
      await recorder.recordStep(page, '03_entered_from_hero');

      // 4. The rival sees the public match they are in, never the private one, and the public
      //    lobby list they are sent carries no board.
      await signIn(rivalContext, RIVAL);
      const rivalPage = await rivalContext.newPage();
      const lobbyList = rivalPage.waitForResponse(
        (res) => new URL(res.url()).pathname === '/api/games' && res.request().method() === 'GET',
      );
      await rivalPage.goto('/');
      const listed = (await (await lobbyList).json()) as Array<{
        game_id: string;
        board: unknown;
      }>;
      expect(listed.some((g) => g.game_id === played.game_id)).toBe(true);
      expect(listed.some((g) => g.game_id === secret.game_id)).toBe(false);
      expect(listed.every((g) => g.board === null || g.board === undefined)).toBe(true);

      const rivalHero = rivalPage.getByTestId('featured-game-hero');
      await expect(rivalHero).toBeVisible({ timeout: 15000 });
      await expect(rivalHero.getByTestId('hero-game-name')).toHaveText(`Hero Table ${stamp}`);
      await expect(rivalHero.getByTestId('hero-seat')).toContainText('You are Germany');
      await expect(rivalPage.getByText(`Hero Cabal ${stamp}`)).toHaveCount(0);
      await recorder.recordStep(rivalPage, '04_rival_sees_only_their_game');

      // 5. On a phone the hero stacks the map over the panel and never scrolls sideways.
      await page.goto('/');
      await page.setViewportSize({ width: 390, height: 844 });
      const phoneHero = page.getByTestId('featured-game-hero');
      await expect(phoneHero).toBeVisible({ timeout: 15000 });
      const phoneMap = await phoneHero.getByTestId('mini-map').boundingBox();
      expect(phoneMap && phoneMap.width > 300 && phoneMap.height > 250).toBe(true);
      const widths = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        inner: window.innerWidth,
      }));
      expect(widths.scroll).toBe(widths.inner);
      // The footer's version badge carries the full build hash, as CI stamps it, and still
      // fits (#712).
      await expectNothingPastSideEdges(page, 'lobby-footer');
      await recorder.recordStep(page, '05_phone_map_hero');

      // 6-9. A fresh load goes straight from placeholders to the real lobby (#715): the sign-in
      //      page and the new-player layout never render, not even for a frame, while the auth
      //      read and the player's games are still on their way. Held open to screenshot it.
      const freshContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
      try {
        await signIn(freshContext, HOST);
        await watchTestIds(freshContext);
        const fresh = await freshContext.newPage();
        recorder.attachListeners(fresh);
        for (const [step, loadedStep, viewport] of [
          ['06_phone_games_placeholder', '07_phone_games_loaded', { width: 390, height: 844 }],
          ['08_desktop_games_placeholder', '09_desktop_games_loaded', { width: 1440, height: 900 }],
        ] as const) {
          await fresh.setViewportSize(viewport);
          let release!: () => void;
          const held = new Promise<void>((resolve) => {
            release = resolve;
          });
          await fresh.route('**/api/games/mine', async (route) => {
            await held;
            await route.continue();
          });
          await fresh.goto('/');
          const placeholder = fresh.getByTestId('hero-placeholder');
          await expect(placeholder).toBeVisible({ timeout: 15000 });
          await expect(fresh.getByTestId('other-games-placeholder')).toBeVisible();
          await expect(fresh.getByTestId('lobby-action-row')).toBeVisible();
          const placeholderHeight = (await placeholder.boundingBox())!.height;
          await recorder.recordStep(fresh, step);

          release();
          const realHero = fresh.getByTestId('featured-game-hero');
          await expect(realHero).toBeVisible({ timeout: 15000 });
          await expect(fresh.getByTestId('hero-placeholder')).toHaveCount(0);
          // Same box, so the real hero takes the placeholder's place without the page jumping.
          expect(Math.abs((await realHero.boundingBox())!.height - placeholderHeight)).toBeLessThan(2);
          expect(await seenTestIds(fresh)).not.toEqual(
            expect.arrayContaining(['guest-landing']),
          );
          expect(await seenTestIds(fresh)).not.toEqual(expect.arrayContaining(['lobby-hero']));
          await recorder.recordStep(fresh, loadedStep);
          await fresh.unroute('**/api/games/mine');
        }

        // A refresh of a loaded lobby keeps it: no placeholder comes back.
        await fresh.evaluate(() =>
          (window as unknown as { __seenTestIds: Set<string> }).__seenTestIds.clear(),
        );
        const refreshed = fresh.waitForResponse((res) => res.url().endsWith('/api/games/mine'));
        await fresh.getByRole('button', { name: /Refresh/ }).click();
        await refreshed;
        await expect(fresh.getByTestId('featured-game-hero')).toBeVisible();
        expect(await seenTestIds(fresh)).not.toEqual(expect.arrayContaining(['hero-placeholder']));

        // 10. A deep link to the game, opened in a fresh tab, never flashes the sign-in page.
        const deep = await freshContext.newPage();
        recorder.attachListeners(deep);
        await deep.goto(`/game/${played.game_id}`);
        await deep.waitForSelector('[data-testid="unit-token"]', { timeout: 15000 });
        expect(await seenTestIds(deep)).not.toEqual(expect.arrayContaining(['guest-landing']));
        await recorder.recordStep(deep, '10_deep_link_no_sign_in_flash');
      } finally {
        await freshContext.close();
      }

      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    } finally {
      await hostContext.close();
      await rivalContext.close();
    }
  });

  test('does not show Your move when the player has nothing to do in Winter (#782)', async ({ browser }) => {
    const recorder = new ScenarioRecorder('lobby_home_required_powers');
    const eqHost: DemoUser = {
      id: `local_eq_host_${stamp}`,
      email: `eq.host.${stamp}@e2e.test`,
      displayName: 'Talleyrand',
    };
    const eqRival: DemoUser = {
      id: `local_eq_rival_${stamp}`,
      email: `eq.rival.${stamp}@e2e.test`,
      displayName: 'Bismarck',
    };

    // Match A: Germany takes Denmark in 1901 while France stays at 3/3 centers, so Winter 1901
    // Adjustments requires only Germany to act.
    const winterEq = await api<{ game_id: string }>(eqHost, '/api/games', {
      name: `Winter Eq ${stamp}`,
      creator_power: 'FRANCE',
      display_name: eqHost.displayName,
    });
    await api(eqRival, `/api/games/${winterEq.game_id}/join`, {
      power: 'GERMANY',
      display_name: eqRival.displayName,
    });
    await api(eqHost, `/api/games/${winterEq.game_id}/start`, {});
    await api(eqRival, `/api/order?game_id=${winterEq.game_id}`, {
      order: {
        unit_id: 'GER_F_KIE',
        power: 'GERMANY',
        unit_type: 'F',
        origin: 'KIE',
        order_type: 'MOVE',
        target: 'DEN',
        is_explicit: true,
      },
    });
    await api(eqHost, `/api/adjudicate?game_id=${winterEq.game_id}`);
    await api(eqHost, `/api/adjudicate?game_id=${winterEq.game_id}`);

    // Match B: Spring 1901 Movement where both France and Germany must act.
    const springDue = await api<{ game_id: string }>(eqHost, '/api/games', {
      name: `Spring Due ${stamp}`,
      creator_power: 'FRANCE',
      display_name: eqHost.displayName,
    });
    await api(eqRival, `/api/games/${springDue.game_id}/join`, {
      power: 'GERMANY',
      display_name: eqRival.displayName,
    });
    await api(eqHost, `/api/games/${springDue.game_id}/start`, {});

    const hostContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const rivalContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    try {
      // France sees Spring Due as Hero ("Your move", "0 of 2 finalized") and Winter Eq in the
      // strip ("Waiting on others", "Winter 1901 · Adjustments").
      await signIn(hostContext, eqHost);
      const hostPage = await hostContext.newPage();
      recorder.attachListeners(hostPage);
      await hostPage.goto('/');
      const hostHero = hostPage.getByTestId('featured-game-hero');
      await expect(hostHero).toBeVisible({ timeout: 15000 });
      await expect(hostHero).toHaveAttribute('data-urgency', 'your-move');
      await expect(hostHero.getByTestId('hero-game-name')).toHaveText(`Spring Due ${stamp}`);
      await expect(hostHero.getByTestId('hero-status')).toHaveText('Your move');
      await expect(hostHero.getByTestId('hero-progress')).toContainText('0 of 2 finalized');

      const hostCard = hostPage.getByTestId('other-games-strip').getByTestId('my-game-card');
      await expect(hostCard).toHaveCount(1);
      await expect(hostCard).toHaveAttribute('data-urgency', 'waiting');
      await expect(hostCard.getByTestId('my-game-name')).toHaveText(`Winter Eq ${stamp}`);
      await expect(hostCard.getByTestId('my-game-status')).toHaveText('Waiting on others');
      await expect(hostCard).toContainText('Winter 1901 · Adjustments');
      await recorder.recordStep(hostPage, '11_desktop_host_equilibrium_waiting');

      await hostPage.setViewportSize({ width: 390, height: 844 });
      await expect(hostHero).toHaveAttribute('data-urgency', 'your-move');
      await expectNoSidewaysScroll(hostPage);
      await recorder.recordStep(hostPage, '12_phone_host_equilibrium_waiting');

      // Germany must build in Winter Eq, so Winter Eq is their Hero ("Your move", "0 of 1 finalized").
      await signIn(rivalContext, eqRival);
      const rivalPage = await rivalContext.newPage();
      recorder.attachListeners(rivalPage);
      await rivalPage.goto('/');
      const rivalHero = rivalPage.getByTestId('featured-game-hero');
      await expect(rivalHero).toBeVisible({ timeout: 15000 });
      await expect(rivalHero).toHaveAttribute('data-urgency', 'your-move');
      await expect(rivalHero.getByTestId('hero-game-name')).toHaveText(`Winter Eq ${stamp}`);
      await expect(rivalHero.getByTestId('hero-status')).toHaveText('Your move');
      await expect(rivalHero.getByTestId('hero-progress')).toContainText('0 of 1 finalized');
      await expect(rivalHero).toContainText('Winter 1901 · Adjustments');
      await recorder.recordStep(rivalPage, '13_desktop_rival_winter_your_move');

      await rivalPage.setViewportSize({ width: 390, height: 844 });
      await expect(rivalHero).toHaveAttribute('data-urgency', 'your-move');
      await expectNoSidewaysScroll(rivalPage);
      await recorder.recordStep(rivalPage, '14_phone_rival_winter_your_move');

      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    } finally {
      await hostContext.close();
      await rivalContext.close();
    }
  });
});

test.describe('On a phone', () => {
  // Touch, so taps arrive as touch pointer events the way they do on a real phone.
  test.use(PHONE);

  test('a new player\'s lobby and Join with code fit the phone', async ({ page }) => {
    const recorder = new ScenarioRecorder('lobby_home_newcomer_phone');
    recorder.attachListeners(page);

    try {
      // A new player's lobby: the hero and its New sandbox button sit above the fold and
      // above the public game browser. (A guest now sees the guest landing page, #641.)
      await signInAs(page, {
        id: `local_newcomer_${Date.now().toString(36)}`,
        email: 'newcomer@slop.eu',
        name: 'Newcomer',
        power: 'FRANCE',
      });
      await page.goto('/');
      const newSandboxBtn = page.locator('[data-testid="btn-new-sandbox"]');
      await expect(newSandboxBtn).toBeVisible({ timeout: 15000 });
      const lobbyLayout = await page.evaluate(() => {
        const hero = document
          .querySelector('[data-testid="lobby-hero"]')!
          .getBoundingClientRect();
        const browser = document
          .querySelector('[data-testid="game-browser"]')!
          .getBoundingClientRect();
        const cta = document
          .querySelector('[data-testid="btn-new-sandbox"]')!
          .getBoundingClientRect();
        return {
          heroAboveBrowser: hero.top < browser.top,
          ctaBottom: cta.bottom,
          innerHeight: window.innerHeight,
        };
      });
      expect(lobbyLayout.heroAboveBrowser).toBe(true);
      expect(lobbyLayout.ctaBottom).toBeLessThanOrEqual(
        lobbyLayout.innerHeight,
      );
      await expectNoSidewaysScroll(page);
      await recorder.recordStep(page, '00_new_player_lobby');

      await page.getByRole('button', { name: 'Join with code' }).tap();
      await expect(page.getByRole('dialog', { name: 'Join with code' })).toBeVisible();
      await expectNoSidewaysScroll(page);
      await recorder.recordStep(page, '01_join_with_code_dialog');

      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    }
  });
});
