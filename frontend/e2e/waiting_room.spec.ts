// @scenario waiting_room
// @alias remove_player
// @description The host's Remove in a waiting room: the host frees a player's seat, the player (on a phone) is told and sees the seat open, claims it back, is removed a second time and can no longer rejoin before the start, while the host's own seat has no Remove. Desktop host, phone player.
import { type Browser, expect, type Page, test } from '@playwright/test';
import { ScenarioRecorder } from './helpers';
import { api, createMatch, type Player, signInAs } from './match';

const stamp = Date.now().toString(36);
const HOST: Player = {
  id: `local_room_host_${stamp}`,
  email: `room.host.${stamp}@example.com`,
  name: 'Castlereagh',
  power: 'ENGLAND',
};
const RIVAL: Player = {
  id: `local_room_rival_${stamp}`,
  email: `room.rival.${stamp}@example.com`,
  name: 'Nesselrode',
  power: 'RUSSIA',
};

/** Opens a waiting room by its link as a signed-in player. */
async function openRoom(
  browser: Browser,
  player: Player,
  gameId: string,
  phone = false,
) {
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
  await signInAs(page, player);
  await page.goto(`/game/${gameId}`);
  await expect(page.getByTestId('waiting-room')).toBeVisible({
    timeout: 15000,
  });
  return page;
}

async function expectToast(page: Page, text: string) {
  await expect(page.getByTestId('toast-banner')).toContainText(text, {
    timeout: 10000,
  });
}

test.describe('Scenario: The host removes a player from the waiting room', () => {
  test('remove, rejoin, remove again and the rejoin refused', async ({
    browser,
  }) => {
    const rec = new ScenarioRecorder('waiting_room');
    try {
      // A match nobody else has joined stays in its waiting room.
      const gameId = await createMatch(`Congress ${stamp}`, HOST, []);
      await api(RIVAL, `/api/games/${gameId}/join`, {
        power: RIVAL.power,
        display_name: RIVAL.name,
      });
      const host = await openRoom(browser, HOST, gameId);
      const rival = await openRoom(browser, RIVAL, gameId, true);
      rec.attachListeners(host);
      rec.attachListeners(rival);

      // 1. The host sees Remove on the rival's seat, never on their own.
      const seat = host.getByTestId('waiting-room-seat-RUSSIA');
      await expect(seat).toContainText(RIVAL.name);
      await expect(
        host.getByTestId('waiting-room-remove-RUSSIA'),
      ).toBeVisible();
      await expect(host.getByTestId('waiting-room-remove-ENGLAND')).toHaveCount(
        0,
      );
      await expect(
        rival.getByTestId('waiting-room-seat-RUSSIA'),
      ).toHaveAttribute('data-mine', 'true');
      await rec.recordStep(host, '01_host_sees_remove');
      await rival
        .getByTestId('waiting-room-seat-RUSSIA')
        .scrollIntoViewIfNeeded();
      await rec.recordStep(rival, '02_phone_player_seated');

      // 2. Remove: the seat opens for the host, and the player is told live.
      await host.getByTestId('waiting-room-remove-RUSSIA').click();
      await expect(host.getByTestId('waiting-room-claim-RUSSIA')).toBeVisible();
      await expect(seat).not.toContainText(RIVAL.name);
      await rec.recordStep(host, '03_host_removed_player');
      await expectToast(rival, 'The host removed you from this game.');
      await expect(
        rival.getByTestId('waiting-room-claim-RUSSIA'),
      ).toBeVisible();
      await rec.recordStep(rival, '04_phone_player_told');

      // 3. A first removal can be answered by claiming the seat back.
      await rival.getByTestId('waiting-room-claim-RUSSIA').tap();
      await expect(
        rival.getByTestId('waiting-room-seat-RUSSIA'),
      ).toHaveAttribute('data-mine', 'true');
      await expect(seat).toContainText(RIVAL.name);
      await rec.recordStep(rival, '05_phone_player_rejoined');

      // 4. A second removal bars the player until the start.
      await host.getByTestId('waiting-room-remove-RUSSIA').click();
      await expectToast(rival, 'The host removed you from this game.');
      await rival.getByTestId('waiting-room-claim-RUSSIA').tap();
      await expectToast(
        rival,
        'The host has removed you from this game, so you cannot rejoin before it starts.',
      );
      await expect(
        rival.getByTestId('waiting-room-seat-RUSSIA'),
      ).not.toHaveAttribute('data-mine', 'true');
      await rec.recordStep(rival, '06_phone_rejoin_refused');
      await expect(host.getByTestId('waiting-room-claim-RUSSIA')).toBeVisible();
      await rec.recordStep(host, '07_host_seat_stays_open');

      rec.finalize('PASSED');
    } catch (err) {
      rec.finalize('FAILED');
      throw err;
    }
  });
});
