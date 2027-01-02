// @scenario waiting_room
// @alias remove_player
// @description Host participant moderation in the waiting room: Kick (allows rejoin), Ban (blocks rejoin and lists in Banned Players), and Unban (restores rejoin), while the host's own seat has no Kick/Ban. Desktop host, phone player.
import { type Browser, expect, type Page, test } from './fixtures';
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

test.describe('Scenario: Host kick, ban, and unban in the waiting room', () => {
  test('kick allows rejoin, ban blocks rejoin, unban restores rejoin', async ({
    browser,
  }) => {
    const rec = new ScenarioRecorder('waiting_room');
    try {
      const gameId = await createMatch(`Congress ${stamp}`, HOST, []);
      await api(RIVAL, `/api/games/${gameId}/join`, {
        power: RIVAL.power,
        display_name: RIVAL.name,
      });
      const host = await openRoom(browser, HOST, gameId);
      const rival = await openRoom(browser, RIVAL, gameId, true);
      rec.attachListeners(host);
      rec.attachListeners(rival);

      // 1. The host sees Kick and Ban on the rival's seat, never on their own.
      const seat = host.getByTestId('waiting-room-seat-RUSSIA');
      await expect(seat).toContainText(RIVAL.name);
      await expect(
        host.getByTestId('waiting-room-kick-RUSSIA'),
      ).toBeVisible();
      await expect(host.getByTestId('waiting-room-ban-RUSSIA')).toBeVisible();
      await expect(host.getByTestId('waiting-room-kick-ENGLAND')).toHaveCount(
        0,
      );
      await expect(
        rival.getByTestId('waiting-room-seat-RUSSIA'),
      ).toHaveAttribute('data-mine', 'true');
      await rec.recordStep(host, '01_host_sees_kick_and_ban');
      await rival
        .getByTestId('waiting-room-seat-RUSSIA')
        .scrollIntoViewIfNeeded();
      await rec.recordStep(rival, '02_phone_player_seated');

      // 2. Kick: the seat opens for the host, and the player is told live and can rejoin.
      await host.getByTestId('waiting-room-kick-RUSSIA').click();
      await expect(host.getByTestId('waiting-room-claim-RUSSIA')).toBeVisible();
      await expect(seat).not.toContainText(RIVAL.name);
      await rec.recordStep(host, '03_host_kicked_player');
      await expectToast(rival, 'The host kicked you from this game.');
      await expect(
        rival.getByTestId('waiting-room-claim-RUSSIA'),
      ).toBeVisible();
      await rec.recordStep(rival, '04_phone_player_kicked');

      // 3. Kicked player can claim the seat back.
      await rival.getByTestId('waiting-room-claim-RUSSIA').tap();
      await expect(
        rival.getByTestId('waiting-room-seat-RUSSIA'),
      ).toHaveAttribute('data-mine', 'true');
      await expect(seat).toContainText(RIVAL.name);
      await rec.recordStep(rival, '05_phone_player_rejoined');

      // 4. Ban: the seat opens, rival is listed in Banned Players, and rejoin is refused.
      await host.getByTestId('waiting-room-ban-RUSSIA').click();
      await expect(host.getByTestId('waiting-room-bans')).toContainText(
        RIVAL.name,
      );
      await rec.recordStep(host, '06_host_banned_player');
      await expectToast(rival, 'The host banned you from this game.');
      await rival.getByTestId('waiting-room-claim-RUSSIA').tap();
      await expectToast(
        rival,
        'You have been banned from this match by the host.',
      );
      await expect(
        rival.getByTestId('waiting-room-seat-RUSSIA'),
      ).not.toHaveAttribute('data-mine', 'true');
      await rec.recordStep(rival, '07_phone_ban_refused');

      // 5. Unban: host lifts the ban and rival can reclaim the seat.
      await host.getByTestId(`unban-player-${RIVAL.id}`).click();
      await expect(host.getByTestId('waiting-room-bans')).toHaveCount(0);
      await rec.recordStep(host, '08_host_unbanned_player');
      await rival.getByTestId('waiting-room-claim-RUSSIA').tap();
      await expect(
        rival.getByTestId('waiting-room-seat-RUSSIA'),
      ).toHaveAttribute('data-mine', 'true');
      await expect(seat).toContainText(RIVAL.name);
      await rec.recordStep(rival, '09_phone_player_rejoined_after_unban');

      // 6. On upright tablet widths (where the desktop layout starts), seat names, Host badge,
      // "Open", and host Kick/Ban buttons must stay visible without overlapping or overflowing (#954).
      await host.setViewportSize({ width: 768, height: 1024 });
      await host.getByTestId('waiting-room-seats').scrollIntoViewIfNeeded();
      await rec.recordStep(host, '10_tablet_host_seats');
      for (const [power, text] of [
        ['RUSSIA', RIVAL.name],
        ['ENGLAND', HOST.name],
        ['FRANCE', 'Open'],
      ] as const) {
        const row = host.getByTestId(`waiting-room-seat-${power}`);
        const rowBox = await row.boundingBox();
        expect(rowBox, `${power} row box`).not.toBeNull();
        const label = row.getByText(text, { exact: true });
        const labelBox = await label.boundingBox();
        expect(labelBox, `${power} label box`).not.toBeNull();
        const overflow = await label.evaluate(
          (el) => el.scrollWidth - el.clientWidth,
        );
        expect(
          overflow,
          `${power} "${text}" should not be clipped at 768px`,
        ).toBeLessThanOrEqual(1);
        expect(
          labelBox!.width,
          `${power} "${text}" should be visible at 768px`,
        ).toBeGreaterThan(20);
        const buttons = row.getByRole('button');
        const count = await buttons.count();
        for (let i = 0; i < count; i++) {
          const btnBox = await buttons.nth(i).boundingBox();
          expect(btnBox, `${power} button ${i} box`).not.toBeNull();
          expect(
            btnBox!.x + btnBox!.width,
            `${power} button ${i} should fit inside row at 768px`,
          ).toBeLessThanOrEqual(rowBox!.x + rowBox!.width + 1);
          expect(
            btnBox!.x,
            `${power} button ${i} should not cover "${text}" at 768px`,
          ).toBeGreaterThanOrEqual(labelBox!.x + labelBox!.width - 1);
        }
      }

      rec.finalize('PASSED');
    } catch (err) {
      rec.finalize('FAILED');
      throw err;
    }
  });
});
