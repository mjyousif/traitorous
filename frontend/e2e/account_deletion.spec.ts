// @scenario account_deletion
// @description Account Settings' Delete Account card: typed DELETE confirmation, deletion, back to the lobby signed out; the other player's live match carries on. Desktop and phone.
import { expect, type Page, test } from '@playwright/test';
import { DEFAULT_E2E_API_URL, ScenarioRecorder } from './helpers';

function player(tag: string, displayName: string) {
  return {
    id: `local_${tag}_${Date.now().toString(36)}`,
    email: `${tag}@diplomacy.test`,
    displayName,
    isLocalDemo: true,
    needsUsernameSetup: false,
  };
}

type Player = ReturnType<typeof player>;

function demoHeaders(user: Player): Record<string, string> {
  const encode = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString('base64');
  const token = `${encode({ alg: 'none', typ: 'JWT' })}.${encode({ sub: user.id, email: user.email, exp: Math.floor(Date.now() / 1000) + 3600 })}.`;
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

async function api(path: string, user: Player, init: RequestInit = {}) {
  return fetch(`${DEFAULT_E2E_API_URL}${path}`, {
    ...init,
    headers: demoHeaders(user),
  });
}

/** A live match hosted by `host` (France) with `rival` holding England. */
async function liveMatch(host: Player, rival: Player): Promise<string> {
  const created = await api('/api/games', host, {
    method: 'POST',
    body: JSON.stringify({
      name: `Doomed Envoy ${Date.now().toString(36)}`,
      creator_power: 'FRANCE',
      display_name: host.displayName,
    }),
  });
  expect(created.ok).toBe(true);
  const gameId = (await created.json()).game_id as string;
  const joined = await api(`/api/games/${gameId}/join`, rival, {
    method: 'POST',
    body: JSON.stringify({ power: 'ENGLAND', display_name: rival.displayName }),
  });
  expect(joined.ok).toBe(true);
  // A new match waits in its waiting room until the host starts it.
  const started = await api(`/api/games/${gameId}/start`, host, {
    method: 'POST',
  });
  expect(started.ok).toBe(true);
  return gameId;
}

async function openSettingsAs(page: Page, user: Player) {
  await page.context().addInitScript((stored) => {
    if (sessionStorage.getItem('e2e_signed_in')) return;
    sessionStorage.setItem('e2e_signed_in', '1');
    localStorage.setItem('traitorous_local_auth_user', JSON.stringify(stored));
  }, user);
  await page.goto('/settings');
  await expect(page.getByTestId('account-settings-page')).toBeVisible();
}

test.describe('Account deletion', () => {
  test('deletes the account after a typed DELETE and leaves the rival match running', async ({
    page,
  }) => {
    const rec = new ScenarioRecorder('account_deletion');
    rec.attachListeners(page);
    try {
      const doomed = player('doomed', 'Fouche');
      const rival = player('rival', 'Castlereagh');
      const gameId = await liveMatch(doomed, rival);

      await openSettingsAs(page, doomed);
      const card = page.getByTestId('delete-account-section');
      await card.scrollIntoViewIfNeeded();
      await expect(card).toContainText('This cannot be undone');
      await rec.recordStep(page, 'delete_card_closed');

      await page.getByTestId('delete-account-open-btn').click();
      const submit = page.getByTestId('delete-account-submit-btn');
      await expect(page.getByTestId('delete-account-confirm')).toContainText(
        'Civil Disorder',
      );
      await expect(submit).toBeDisabled();
      await page.getByTestId('delete-account-confirm').scrollIntoViewIfNeeded();
      await rec.recordStep(page, 'confirm_panel_disabled');

      await page.getByTestId('delete-account-confirm-input').fill('DELETE');
      await expect(submit).toBeEnabled();
      await rec.recordStep(page, 'confirm_typed_enabled');

      await submit.click();
      await expect(
        page.getByText('Your account has been deleted.'),
      ).toBeVisible();
      await expect(page.getByTestId('account-settings-page')).toHaveCount(0);
      await expect(page.getByTestId('guest-landing')).toBeVisible();
      await expect(page.getByTestId('account-menu-trigger')).toHaveCount(0);
      await rec.recordStep(page, 'deleted_back_in_lobby_signed_out');

      // The deleted account's token is refused from now on.
      expect((await api('/api/games/mine', doomed)).status).toBe(401);
      // The rival still has the match, now without France's player.
      const mine = await api('/api/games/mine', rival);
      expect(mine.ok).toBe(true);
      const games = (await mine.json()) as Array<{
        game_id: string;
        participants: Record<string, unknown>;
      }>;
      const match = games.find((g) => g.game_id === gameId);
      expect(match).toBeTruthy();
      expect(Object.keys(match?.participants ?? {})).toEqual(['ENGLAND']);

      rec.finalize('PASSED');
    } catch (err) {
      rec.finalize('FAILED');
      throw err;
    }
  });

  test('shows the confirmation on a phone', async ({ page }) => {
    const rec = new ScenarioRecorder('account_deletion_mobile');
    rec.attachListeners(page);
    try {
      await page.setViewportSize({ width: 390, height: 844 });
      await openSettingsAs(page, player('phone', 'Metternich'));
      await page.getByTestId('delete-account-open-btn').click();
      await page.getByTestId('delete-account-confirm-input').fill('DELETE');
      await page
        .getByTestId('delete-account-submit-btn')
        .scrollIntoViewIfNeeded();
      await expect(page.getByTestId('delete-account-submit-btn')).toBeEnabled();
      await rec.recordStep(page, 'mobile_confirm_panel');
      rec.finalize('PASSED');
    } catch (err) {
      rec.finalize('FAILED');
      throw err;
    }
  });
});
