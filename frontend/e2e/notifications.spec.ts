// @scenario notifications
// @description The notification bell (#683): a turn resolves while Germany waits in the lobby and the bell counts it without a reload; the notifications page lists the match's orders due, and clicking it opens the match and clears the count; the page is shown in the Slate and Aero themes too. France, on a phone, sees the same on the phone top bar and marks everything read.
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
  id: `local_notify_alice_${RUN_TAG}`,
  email: 'notify.alice@example.com',
  name: 'Alice',
  power: 'FRANCE',
};
const BOB: Player = {
  id: `local_notify_bob_${RUN_TAG}`,
  email: 'notify.bob@example.com',
  name: 'Bob',
  power: 'GERMANY',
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

/** A started match hosted by Alice (France) with Bob (Germany). */
async function createMatch(name: string): Promise<string> {
  const created = await api(ALICE, '/api/games', {
    name,
    creator_power: ALICE.power,
    user_id: ALICE.id,
    email: ALICE.email,
    display_name: ALICE.name,
  });
  const gameId: string = created.game_id;
  await api(BOB, `/api/games/${gameId}/join`, {
    power: BOB.power,
    user_id: BOB.id,
    email: BOB.email,
    display_name: BOB.name,
  });
  await api(ALICE, `/api/games/${gameId}/start`, {});
  return gameId;
}

/** Both players finalize Spring 1901, which resolves it: both now owe Fall orders. */
async function resolveSpring(gameId: string) {
  for (const player of [ALICE, BOB]) {
    await api(player, `/api/finalize?game_id=${gameId}`, {
      power: player.power,
      turn: 'Spring 1901 Movement',
      force: true,
    });
  }
}

/** The lobby, signed in as a demo player, in a browser of their own. */
async function openLobbyAs(
  browser: Browser,
  player: Player,
  phone = false,
  theme?: 'slate' | 'aero',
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
  if (theme)
    await context.addInitScript((picked) => {
      localStorage.setItem(
        'traitorous_display_prefs',
        JSON.stringify({ theme: picked }),
      );
    }, theme);
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.getByTestId('account-menu-trigger')).toBeVisible({
    timeout: 15000,
  });
  return page;
}

test.describe('Scenario: Notification bell', () => {
  test('a resolved turn shows on the account menu and inline notifications view', async ({
    browser,
  }) => {
    const recorder = new ScenarioRecorder('notifications');
    const matchName = `Bell ${Date.now()}`;
    try {
      const gameId = await createMatch(matchName);

      // 1. Germany waits in the lobby: nothing unread yet.
      const bob = await openLobbyAs(browser, BOB);
      recorder.attachListeners(bob);
      const trigger = bob.getByTestId('account-menu-trigger');
      await expect(bob.getByTestId('account-menu-unread-count')).toHaveCount(0);
      await recorder.recordStep(bob, '01_bell_empty');

      // 2. The turn resolves elsewhere: the account menu badge counts it without a reload.
      await resolveSpring(gameId);
      await expect(bob.getByTestId('account-menu-unread-count')).toHaveText(
        '1',
        { timeout: 15000 },
      );
      await recorder.recordStep(bob, '02_bell_counts_the_turn');

      // 3. Account menu -> Notifications opens the inline notifications view: Fall orders are due.
      await trigger.click();
      await bob.getByTestId('account-menu-notifications').click();
      await expect(
        bob.getByTestId('account-menu-notifications-panel'),
      ).toBeVisible();
      const row = bob
        .getByTestId('notification-row')
        .filter({ hasText: matchName });
      await expect(row).toHaveCount(1);
      await expect(row).toContainText(`${matchName}: Fall 1901 orders due`);
      await expect(row).toContainText('must act');
      await expect(row).toHaveAttribute('data-unread', 'true');
      await recorder.recordStep(bob, '03_notifications_page');

      // 3b. The same inline notifications view in the other two themes.
      for (const theme of ['slate', 'aero'] as const) {
        const themed = await openLobbyAs(browser, BOB, false, theme);
        recorder.attachListeners(themed);
        await expect(themed.locator('html')).toHaveAttribute(
          'data-theme',
          theme,
        );
        await themed.getByTestId('account-menu-trigger').click();
        await themed.getByTestId('account-menu-notifications').click();
        await expect(
          themed.getByTestId('notification-row').filter({ hasText: matchName }),
        ).toHaveAttribute('data-unread', 'true');
        await recorder.recordStep(themed, `03_notifications_page_${theme}`);
        await themed.context().close();
      }

      // 4. Clicking it opens the match, and the badge is clear.
      await row.click();
      await expect(bob).toHaveURL(new RegExp(`/game/${gameId}$`));
      await bob.waitForSelector('[data-testid="unit-token"]', {
        timeout: 15000,
      });
      await expect(bob.getByTestId('account-menu-unread-count')).toHaveCount(0);
      await recorder.recordStep(bob, '04_match_opened_bell_clear');

      // 5. France, on a phone: the unread badge sits on the account menu trigger.
      const alice = await openLobbyAs(browser, ALICE, true);
      recorder.attachListeners(alice);
      const phoneTrigger = alice.getByTestId('account-menu-trigger');
      await expect(alice.getByTestId('account-menu-unread-count')).toHaveText(
        '1',
        { timeout: 15000 },
      );
      await recorder.recordStep(alice, '05_phone_bell_counts');
      await phoneTrigger.click();
      await alice.getByTestId('account-menu-notifications').click();
      await expect(
        alice.getByTestId('account-menu-notifications-panel'),
      ).toBeVisible();
      await expect(
        alice.getByTestId('notification-row').filter({ hasText: matchName }),
      ).toHaveAttribute('data-unread', 'true');
      await recorder.recordStep(alice, '06_phone_notifications_page');

      // 6. Mark all read clears the bell and the highlight.
      await alice.getByTestId('notifications-mark-all-read').click();
      await expect(phoneBell).toHaveAttribute('data-unread', '0');
      await expect(
        alice.getByTestId('notification-row').filter({ hasText: matchName }),
      ).not.toHaveAttribute('data-unread', 'true');
      await expect(
        alice.getByTestId('notifications-mark-all-read'),
      ).toBeDisabled();
      await recorder.recordStep(alice, '07_phone_all_read');

      // 7. Agreed draw: both players get a game_over notice listing the shared powers.
      // Bob leaves the open board first so useNotificationSync does not immediately mark it read.
      await bob.goto('/');
      await expect(bell).toHaveAttribute('data-unread', '0', {
        timeout: 15000,
      });

      await api(ALICE, `/api/games/${gameId}/draw/propose`, {
        power: ALICE.power,
        powers: [],
      });
      await api(BOB, `/api/games/${gameId}/draw/accept`, {
        power: BOB.power,
      });

      const drawTitle = `${matchName}: draw agreed`;
      const drawDetail =
        'Agreed draw between French Republic and German Empire in Fall 1901 Movement.';

      await expect(bell).toHaveAttribute('data-unread', '1', {
        timeout: 15000,
      });
      await bell.click();
      await expect(bob).toHaveURL(/\/notifications$/);
      const desktopDrawRow = bob
        .getByTestId('notification-row')
        .filter({ hasText: drawTitle });
      await expect(desktopDrawRow).toHaveCount(1);
      await expect(desktopDrawRow).toContainText(drawDetail);
      await expect(desktopDrawRow).toHaveAttribute('data-unread', 'true');
      await recorder.recordStep(bob, '08_draw_notice_desktop');

      const phoneDrawRow = alice
        .getByTestId('notification-row')
        .filter({ hasText: drawTitle });
      await expect(phoneBell).toHaveAttribute('data-unread', '1', {
        timeout: 15000,
      });
      await alice.reload();
      await expect(phoneDrawRow).toHaveCount(1, { timeout: 15000 });
      await expect(phoneDrawRow).toContainText(drawDetail);
      await expect(phoneDrawRow).toHaveAttribute('data-unread', 'true');
      await recorder.recordStep(alice, '09_draw_notice_phone');

      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    }
  });
});
