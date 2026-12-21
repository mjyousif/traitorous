import type { Browser, Page } from '@playwright/test';
import { DEFAULT_E2E_API_URL } from './helpers';

/**
 * Multiplayer matches for specs that need a seat: Finalize, Clear All and the order check
 * live only in a match, since a sandbox orders every power and just resolves the phase.
 */
export interface Player {
  id: string;
  email: string;
  name: string;
  power: string;
}

/** The unsigned token the app sends for a local demo sign-in (see lib/supabase.ts). */
export function demoHeaders(player: Player): Record<string, string> {
  const encode = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString('base64');
  const token = `${encode({ alg: 'none', typ: 'JWT' })}.${encode({ sub: player.id, email: player.email, exp: Math.floor(Date.now() / 1000) + 3600 })}.`;
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

/** Calls the API as a signed-in player: GET without a body, POST with one. */
export async function api(player: Player, path: string, body?: object) {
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
 * A match hosted by `host`, with each of `others` seated. Returns its game id. `options` adds
 * fields of the create request, such as `clock` (the pace, which starts at Start).
 */
export async function createMatch(
  name: string,
  host: Player,
  others: Player[],
  options: Record<string, unknown> = {},
): Promise<string> {
  const created = await api(host, '/api/games', {
    name,
    creator_power: host.power,
    user_id: host.id,
    email: host.email,
    display_name: host.name,
    ...options,
  });
  for (const player of others) {
    await api(player, `/api/games/${created.game_id}/join`, {
      power: player.power,
      user_id: player.id,
      email: player.email,
      display_name: player.name,
    });
  }
  // A new match waits in its waiting room until the host starts it.
  if (others.length > 0) {
    await api(host, `/api/games/${created.game_id}/start`, {});
  }
  return created.game_id;
}

/** Signs a page in as a local demo player (before it loads). */
export async function signInAs(page: Page, player: Player) {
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
  }, player);
}

/** Opens a match by its link as a signed-in player, on `page`. */
export async function openMatch(page: Page, player: Player, gameId: string) {
  await signInAs(page, player);
  await page.goto(`/game/${gameId}`);
  await page.waitForSelector('[data-testid="unit-token"]', { timeout: 15000 });
}

/** Opens a match as a signed-in player, in a desktop or phone browser of their own. */
export async function openMatchIn(
  browser: Browser,
  player: Player,
  gameId: string,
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
  const page = await context.newPage();
  await openMatch(page, player, gameId);
  return page;
}

/** Sets one of the player's own units' orders, as if they had made it. */
export async function postSeatOrder(
  player: Player,
  gameId: string,
  order: Record<string, unknown>,
) {
  await api(player, `/api/order?game_id=${gameId}`, {
    order: { is_explicit: true, power: player.power, ...order },
  });
}
