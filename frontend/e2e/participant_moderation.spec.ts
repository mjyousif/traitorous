// @scenario participant_moderation
// @description Mid-match host participant moderation: Kick (Civil Disorder + rejoin), Ban (Civil Disorder + rejoin refused + Banned Players), and Unban (rejoin restored) across desktop and phone.
import { expect, type Page, test } from './fixtures';
import { ScenarioRecorder } from './helpers';
import { createMatch, openMatchIn, type Player } from './match';

const stamp = Date.now().toString(36);
const HOST: Player = {
  id: `local_mod_host_${stamp}`,
  email: `mod.host.${stamp}@example.com`,
  name: 'Metternich',
  power: 'AUSTRIA',
};
const RIVAL: Player = {
  id: `local_mod_rival_${stamp}`,
  email: `mod.rival.${stamp}@example.com`,
  name: 'Talleyrand',
  power: 'FRANCE',
};

async function dismissAdminWarning(page: Page) {
  const btn = page.getByTestId('admin-warning-acknowledge-btn');
  await expect(btn).toBeVisible({ timeout: 10000 });
  await btn.click();
  await expect(page.getByTestId('admin-warning-modal-backdrop')).toHaveCount(
    0,
    { timeout: 10000 },
  );
}

async function openParticipantsAdmin(page: Page, phone = false) {
  await page.getByTestId('game-settings-trigger').click();
  await page.getByTestId('game-settings-admin-settings').click();
  await page.getByTestId('btn-open-admin-console').click();
  if (phone) {
    const sheet = page.locator('[data-snap]').first();
    const handle = page.getByTestId('bottom-sheet-handle');
    for (let i = 0; i < 3; i++) {
      if ((await sheet.getAttribute('data-snap')) === 'full') break;
      await handle.click();
    }
  }
  const section = page.getByTestId('admin-participants-section');
  await section.scrollIntoViewIfNeeded();
  await expect(section).toBeVisible({ timeout: 10000 });
}

test.describe('Scenario: Mid-match host participant moderation (kick, ban, unban)', () => {
  test('host kicks, bans, and unbans a player mid-match on desktop and phone', async ({
    browser,
  }) => {
    const rec = new ScenarioRecorder('participant_moderation');
    try {
      const gameId = await createMatch(`Moderation ${stamp}`, HOST, [RIVAL]);
      const host = await openMatchIn(browser, HOST, gameId, false);
      const rival = await openMatchIn(browser, RIVAL, gameId, true);
      rec.attachListeners(host);
      rec.attachListeners(rival);

      // 1. Desktop host opens Turn & Clock Settings and sees Participants section.
      await openParticipantsAdmin(host, false);
      await expect(host.getByTestId('admin-participant-FRANCE')).toBeVisible();
      await rec.recordStep(host, '01_desktop_host_participants');

      // 2. Host kicks France -> ConfirmModal -> France enters Civil Disorder, rival becomes spectator.
      await host.getByTestId('admin-kick-FRANCE').click();
      await host.getByTestId('btn-confirm-modal-confirm').click();
      await expect(
        host.getByTestId('admin-participant-FRANCE'),
      ).not.toBeVisible();
      await expect(rival.getByTestId('spectator-bar')).toBeVisible({
        timeout: 10000,
      });
      await dismissAdminWarning(rival);
      await expect(rival.getByTestId('spectator-claim')).toBeVisible();
      await rec.recordStep(host, '02_desktop_after_kick');
      await rec.recordStep(rival, '03_phone_kicked_spectator_can_claim');

      // 3. Kicked player reclaims France on phone.
      await rival.getByTestId('spectator-claim').tap();
      await expect(rival.getByTestId('spectator-bar')).toHaveCount(0, {
        timeout: 10000,
      });
      await expect(host.getByTestId('admin-participant-FRANCE')).toBeVisible({
        timeout: 10000,
      });

      // 4. Host bans France -> ConfirmModal -> France enters Civil Disorder, listed in Banned Players, Claim hidden.
      await host.getByTestId('admin-ban-FRANCE').click();
      await host.getByTestId('btn-confirm-modal-confirm').click();
      await expect(host.getByTestId(`banned-player-${RIVAL.id}`)).toBeVisible(
        { timeout: 10000 },
      );
      await expect(rival.getByTestId('spectator-bar')).toBeVisible({
        timeout: 10000,
      });
      await dismissAdminWarning(rival);
      await expect(rival.getByTestId('spectator-claim')).toHaveCount(0);
      await rec.recordStep(host, '04_desktop_after_ban');
      await rec.recordStep(rival, '05_phone_banned_spectator_no_claim');

      // 5. Phone host view of Participants & Unban.
      const hostPhone = await openMatchIn(browser, HOST, gameId, true);
      rec.attachListeners(hostPhone);
      await openParticipantsAdmin(hostPhone, true);
      await expect(
        hostPhone.getByTestId(`banned-player-${RIVAL.id}`),
      ).toBeVisible();
      await rec.recordStep(hostPhone, '06_phone_host_banned_list');

      // 6. Host unbans on phone -> Claim reappears for rival.
      await hostPhone.getByTestId(`unban-player-${RIVAL.id}`).tap();
      await expect(
        hostPhone.getByTestId(`banned-player-${RIVAL.id}`),
      ).toHaveCount(0, { timeout: 10000 });
      await dismissAdminWarning(rival);
      await expect(rival.getByTestId('spectator-claim')).toBeVisible({
        timeout: 10000,
      });
      await rec.recordStep(hostPhone, '07_phone_host_after_unban');
      await rec.recordStep(rival, '08_phone_rival_can_claim_again');

      rec.finalize('PASSED');
    } catch (err) {
      rec.finalize('FAILED');
      throw err;
    }
  });
});
