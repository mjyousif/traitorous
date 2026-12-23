import type { Page } from '@playwright/test';
import { DEFAULT_E2E_API_URL, seedScenario } from './helpers';
import { demoHeaders, type Player, signInAs } from './match';

/**
 * A board of a spec's own: a saved sandbox, made the way the lobby's New sandbox makes one, for
 * a new demo player. There is no shared board to start from, so every spec that orders every
 * nation from one list makes one of these.
 *
 * The owner's id is not an account's UUID, so the sandbox stays open to calls without a token,
 * like a guest's: `seedScenario`, `spawnUnit`, `postOrder` and `resolvePhase` need no sign-in.
 */
export interface SandboxBoard {
  gameId: string;
  owner: Player;
}

let made = 0;

/** Makes a sandbox and seeds `scenarioId` on it, with `activePower` to play. */
export async function createSandbox(
  scenarioId = 'standard_1901',
  activePower = 'FRANCE',
): Promise<SandboxBoard> {
  made += 1;
  const owner: Player = {
    // Workers each count from 1, so the worker's index keeps two of them from making one id.
    id: `local_sandbox_${Date.now().toString(36)}_${process.env.TEST_WORKER_INDEX ?? 0}_${made}`,
    email: 'sandbox@diplomacy.test',
    name: 'Kaunitz',
    power: activePower,
  };
  const res = await fetch(`${DEFAULT_E2E_API_URL}/api/games/new-sandbox`, {
    method: 'POST',
    headers: demoHeaders(owner),
    body: JSON.stringify({ name: `Study ${made}`, display_name: owner.name }),
  });
  if (!res.ok) {
    throw new Error(`New sandbox failed (${res.status}): ${await res.text()}`);
  }
  const { game_id: gameId } = await res.json();
  await seedScenario(scenarioId, gameId, activePower);
  return { gameId, owner };
}

/**
 * Opens the sandbox the way its owner does: signed in, from the lobby's Sandboxes tab (the
 * owner has no other game). A sandbox has no address of its own, so a reload lands on the lobby and
 * needs this again.
 */
export async function openSandbox(page: Page, board: SandboxBoard) {
  await signInAs(page, board.owner);
  await page.goto('/sandboxes');
  await page.getByRole('button', { name: 'Open sandbox' }).click();
}
