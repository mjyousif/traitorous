// @scenario account_export
// @description Account Settings' Your Data card (#693): Download My Data saves one JSON file holding the player's own seat and press, never the rival's account or private thread. Desktop and phone.
import { readFile } from 'node:fs/promises';
import { expect, type Page, test } from './fixtures';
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

/** A live match hosted by `host` (France) with `rival` (England) and `third` (Germany). */
async function liveMatch(
  host: Player,
  rival: Player,
  third: Player,
): Promise<string> {
  const created = await api('/api/games', host, {
    method: 'POST',
    body: JSON.stringify({
      name: `Archive Test ${Date.now().toString(36)}`,
      creator_power: 'FRANCE',
      display_name: host.displayName,
    }),
  });
  expect(created.ok).toBe(true);
  const gameId = (await created.json()).game_id as string;
  for (const [user, power] of [
    [rival, 'ENGLAND'],
    [third, 'GERMANY'],
  ] as const) {
    const joined = await api(`/api/games/${gameId}/join`, user, {
      method: 'POST',
      body: JSON.stringify({ power, display_name: user.displayName }),
    });
    expect(joined.ok).toBe(true);
  }
  const started = await api(`/api/games/${gameId}/start`, host, {
    method: 'POST',
  });
  expect(started.ok).toBe(true);
  return gameId;
}

async function sendPress(
  gameId: string,
  user: Player,
  power: string,
  body: string,
  recipients: string[],
) {
  const res = await api(`/api/press?game_id=${gameId}`, user, {
    method: 'POST',
    body: JSON.stringify({ power, body, recipients, anonymous: false }),
  });
  expect(res.ok).toBe(true);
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

test.describe('Account data export', () => {
  test('downloads the player data without the rival secrets', async ({
    page,
  }) => {
    const rec = new ScenarioRecorder('account_export');
    rec.attachListeners(page);
    try {
      const me = player('archivist', 'Talleyrand');
      const rival = player('rival', 'Castlereagh');
      const third = player('third', 'Bismarck');
      const gameId = await liveMatch(me, rival, third);
      await sendPress(gameId, rival, 'ENGLAND', 'To France only', ['FRANCE']);
      await sendPress(gameId, rival, 'ENGLAND', 'Secret for Berlin', [
        'GERMANY',
      ]);

      await openSettingsAs(page, me);
      const card = page.getByTestId('download-data-section');
      await card.scrollIntoViewIfNeeded();
      await expect(card).toContainText('Download My Data');
      await rec.recordStep(page, 'your_data_card');

      const downloading = page.waitForEvent('download');
      await page.getByTestId('download-data-btn').click();
      const download = await downloading;
      expect(download.suggestedFilename()).toBe('traitorous-my-data.json');
      await expect(card.getByRole('status')).toContainText(
        'Your data was downloaded.',
      );
      await rec.recordStep(page, 'downloaded');

      const text = await readFile(await download.path(), 'utf-8');
      const data = JSON.parse(text);
      expect(data.account.user_id).toBe(me.id);
      const game = data.games.find(
        (g: { game_id: string }) => g.game_id === gameId,
      );
      expect(game.seats.map((s: { power: string }) => s.power)).toEqual([
        'FRANCE',
      ]);
      expect(text).toContain('To France only');
      for (const secret of [
        'Secret for Berlin',
        rival.id,
        rival.email,
        third.id,
      ]) {
        expect(text).not.toContain(secret);
      }

      // Again at once: one export per account every few minutes.
      await page.getByTestId('download-data-btn').click();
      await expect(card.getByRole('alert')).toContainText(
        'exported moments ago',
      );
      await rec.recordStep(page, 'rate_limited');

      rec.finalize('PASSED');
    } catch (err) {
      rec.finalize('FAILED');
      throw err;
    }
  });

  test('downloads on a phone', async ({ page }) => {
    const rec = new ScenarioRecorder('account_export_mobile');
    rec.attachListeners(page);
    try {
      await page.setViewportSize({ width: 390, height: 844 });
      await openSettingsAs(page, player('phone', 'Metternich'));
      const card = page.getByTestId('download-data-section');
      await card.scrollIntoViewIfNeeded();
      await rec.recordStep(page, 'mobile_your_data_card');

      const downloading = page.waitForEvent('download');
      await page.getByTestId('download-data-btn').click();
      await downloading;
      await expect(card.getByRole('status')).toBeVisible();
      await rec.recordStep(page, 'mobile_downloaded');

      await page.getByTestId('download-data-btn').click();
      await expect(card.getByRole('alert')).toContainText(
        'exported moments ago',
      );
      await rec.recordStep(page, 'mobile_rate_limited');
      rec.finalize('PASSED');
    } catch (err) {
      rec.finalize('FAILED');
      throw err;
    }
  });
});
