// @scenario press
// @description Press (chat) between three seated players: public box, a private thread a third player never receives, one-way anonymous DMs in the Backchannel inbox, anonymous messages in a group thread and the public box, province links lighting the map, unread badges, a draft kept per conversation, the phone drawer, and a move suggestion written on the map, shown to its recipient, taken into their orders, and looked at again on its own turn years later.
import { type Browser, expect, type Page, test } from './fixtures';
import {
  clickProvince,
  DEFAULT_E2E_API_URL,
  ScenarioRecorder,
  standingRowHeights,
} from './helpers';

// A run's own players: a reused local server still holds the games of earlier runs.
const RUN_TAG = Date.now().toString(36);

interface Player {
  id: string;
  email: string;
  name: string;
  power: string;
}

const ALICE: Player = {
  id: `local_press_alice_${RUN_TAG}`,
  email: 'press.alice@example.com',
  name: 'Alice',
  power: 'FRANCE',
};
const BOB: Player = {
  id: `local_press_bob_${RUN_TAG}`,
  email: 'press.bob@example.com',
  name: 'Bob',
  power: 'GERMANY',
};
const CAROL: Player = {
  id: `local_press_carol_${RUN_TAG}`,
  email: 'press.carol@example.com',
  name: 'Carol',
  power: 'ENGLAND',
};
const DAVE: Player = {
  id: `local_press_dave_${RUN_TAG}`,
  email: 'press.dave@example.com',
  name: 'Dave',
  power: 'FRANCE',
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
  if (!res.ok) throw new Error(`${path} failed (${res.status}): ${await res.text()}`);
  return res.json();
}

/** A match hosted by Alice (France), with Bob (Germany) and Carol (England) seated. */
async function createMatch(name: string): Promise<string> {
  const created = await api(ALICE, '/api/games', {
    name,
    creator_power: ALICE.power,
    user_id: ALICE.id,
    email: ALICE.email,
    display_name: ALICE.name,
  });
  for (const player of [BOB, CAROL]) {
    await api(player, `/api/games/${created.game_id}/join`, {
      power: player.power,
      user_id: player.id,
      email: player.email,
      display_name: player.name,
    });
  }
  // A new match waits in its waiting room until the host starts it.
  await api(ALICE, `/api/games/${created.game_id}/start`, {});
  return created.game_id;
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
      ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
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
  // Featured on its own, the game's card is the button itself, so it is found by its name.
  await page
    .getByRole('button', { name: new RegExp(`^Resume as .+ in ${matchName}$`) })
    .click();
  await page.waitForSelector('[data-testid="unit-token"]', { timeout: 15000 });
  return page;
}

const messages = (page: Page) => page.locator('[data-testid="press-message"]:visible');

async function send(page: Page, text: string) {
  await page.locator('[data-testid="press-input"]:visible').fill(text);
  await page.locator('[data-testid="press-send"]:visible').click();
}

test.describe('Scenario: Press between three players', () => {
  test('public box, private thread, anonymous press and province links', async ({
    browser,
  }) => {
    const recorder = new ScenarioRecorder('press');
    const matchName = `Press ${Date.now()}`;
    try {
      const gameId = await createMatch(matchName);
      const alice = await openAs(browser, ALICE, matchName);
      const bob = await openAs(browser, BOB, matchName);
      recorder.attachListeners(alice);
      recorder.attachListeners(bob);

      // 1. The section sits under Diplomatic Standing, on the empty public box.
      const section = alice.locator('[data-testid="press-section"]');
      await section.scrollIntoViewIfNeeded();
      await expect(section).toBeVisible();
      await expect(alice.locator('[data-testid="press-destination"]')).toHaveText(
        'To everyone, in the public box.',
      );
      // Each other country's standings row has a letter button on its right. A seat nobody
      // holds cannot be written to, and the player's own row has none.
      await expect(alice.locator('[data-testid="press-recipient-GERMANY"]:visible')).toBeEnabled();
      await expect(alice.locator('[data-testid="press-recipient-ITALY"]:visible')).toBeDisabled();
      await expect(alice.locator('[data-testid="press-recipient-FRANCE"]')).toHaveCount(0);
      // The own row, with no button, is as tall as the rest.
      expect(new Set(await standingRowHeights(alice)).size).toBe(1);
      await recorder.recordStep(alice, 'empty_public_box_under_standings');

      // 2. Public press reaches the other players live, over the game socket.
      await send(alice, 'France proposes peace: nobody enters BUR this spring.');
      await expect(messages(alice)).toHaveCount(1);
      await bob.locator('[data-testid="press-section"]').scrollIntoViewIfNeeded();
      await expect(messages(bob)).toHaveCount(1);
      await expect(messages(bob).first()).toContainText('nobody enters BUR');
      await expect(messages(bob).first().locator('[data-testid="press-author"]')).toHaveText(
        'France',
      );
      await expect(
        messages(bob).first().locator('[data-testid="press-player-name"]'),
      ).toHaveText(`· ${ALICE.name}`);

      // 3. Bob lights France's letter button: a private thread. Alice gets an unread badge on
      // its chip and on Germany's letter button.
      const bobToFrance = bob.locator('[data-testid="press-recipient-FRANCE"]:visible');
      await bobToFrance.click();
      await expect(bobToFrance).toHaveAttribute('aria-pressed', 'true');
      await expect(bob.locator('[data-testid="press-destination"]')).toHaveText(
        'Private to France.',
      );
      await send(bob, 'Between us: I leave Burgundy alone if you support me into BEL.');
      await expect(messages(bob)).toHaveCount(1);
      const thread = alice.locator('[data-testid="press-channel-FRANCE+GERMANY"]');
      await expect(thread.locator('[data-testid="press-unread"]')).toHaveText('1');
      await expect(alice.locator('[data-testid="press-unread-total"]')).toHaveText('1');
      const aliceToGermany = alice.locator('[data-testid="press-recipient-GERMANY"]:visible');
      await expect(aliceToGermany.locator('[data-testid="press-pick-unread"]')).toHaveText('1');
      await recorder.recordStep(alice, 'private_thread_arrives_with_unread_badge');

      // Carol holds England: the server never sends her the thread.
      const carolFeed = await api(CAROL, `/api/press?game_id=${gameId}&power=ENGLAND`);
      expect(carolFeed.messages.map((m: { body: string }) => m.body)).toEqual([
        'France proposes peace: nobody enters BUR this spring.',
      ]);

      // 4. Opening the thread reads it, lights Germany's button, and its provinces light the map.
      await thread.click();
      await expect(alice.locator('[data-testid="press-unread-total"]')).toHaveCount(0);
      await expect(aliceToGermany).toHaveAttribute('aria-pressed', 'true');
      await expect(aliceToGermany.locator('[data-testid="press-pick-unread"]')).toHaveCount(0);
      const belgium = alice.locator(
        '[data-testid="press-province-link"][data-province="BEL"]',
      );
      await belgium.hover();
      await recorder.recordStep(alice, 'thread_open_belgium_highlighted_on_map');
      await belgium.click();

      // 5. Anonymous press. In the one-to-one thread with France, the mask sends a one-way
      // message to France's Backchannel inbox without revealing Germany.
      const bobMask = bob.locator('[data-testid="press-anonymous"]:visible');
      await expect(bobMask).toBeEnabled();
      await bobMask.click();
      await expect(bobMask).toHaveAttribute('aria-pressed', 'true');
      await expect(bob.locator('[data-testid="press-destination"]')).toHaveText(
        'Unsigned, to France (one-way backchannel).',
      );
      await send(bob, 'Watch the North Sea.');
      await recorder.recordStep(bob, 'backchannel_sent_one_way');

      const backchannel = alice.locator('[data-testid="press-channel-backchannel"]');
      await expect(backchannel.locator('[data-testid="press-unread"]')).toHaveText('1');
      await backchannel.click();
      await expect(
        alice.locator('[data-testid="press-channel-caption"]'),
      ).toHaveCount(0);
      await expect(messages(alice)).toHaveCount(1);
      await expect(messages(alice).first().locator('[data-testid="press-author"]')).toHaveText(
        'Anonymous',
      );
      await expect(alice.locator('[data-testid="press-input"]:visible')).toBeDisabled();
      await expect(alice.locator('[data-testid="press-send"]:visible')).toBeDisabled();
      await recorder.recordStep(alice, 'backchannel_received_in_inbox');

      // With England lit too it is the three-power thread, and the message is posted there.
      const bobToEngland = bob.locator('[data-testid="press-recipient-ENGLAND"]:visible');
      await bobToEngland.click();
      await expect(bobMask).toHaveAttribute('aria-pressed', 'true');
      await expect(bob.locator('[data-testid="press-destination"]')).toHaveText(
        'Unsigned, to the thread with France, England.',
      );
      await send(bob, 'England means to take the Channel.');
      const group = alice.locator('[data-testid="press-channel-FRANCE+ENGLAND+GERMANY"]');
      await expect(group.locator('[data-testid="press-unread"]')).toHaveText('1');
      await group.click();
      await expect(messages(alice)).toHaveCount(1);
      await expect(messages(alice).first().locator('[data-testid="press-author"]')).toHaveText(
        'Anonymous',
      );
      await expect(alice.locator('[data-testid="press-channel-notes"]')).toHaveCount(0);
      await recorder.recordStep(alice, 'anonymous_in_group_thread_author_hidden');
      await recorder.recordStep(bob, 'sender_sees_own_anonymous_message_in_thread');
      // Carol is in the thread too. She is told the whole thread, never who wrote it.
      const carolGroup = (
        await api(CAROL, `/api/press?game_id=${gameId}&power=ENGLAND`)
      ).messages.find((m: { body: string }) => m.body.startsWith('England means'));
      expect(carolGroup.sender).toBeNull();
      expect(carolGroup.recipients).toEqual(['ENGLAND', 'FRANCE', 'GERMANY']);

      // 6. With nobody lit the mask stays on and posts to the public box. With the sidebar
      // folded, Alice's rail Press button carries the unread count.
      await alice.locator('[data-testid="press-channel-public"]').click();
      await alice.locator('[data-testid="tools-sidebar-collapse-btn"]').click();
      await bobToFrance.click();
      await bobToEngland.click();
      await expect(bobToFrance).toHaveAttribute('aria-pressed', 'false');
      await expect(bobMask).toHaveAttribute('aria-pressed', 'true');
      await expect(bob.locator('[data-testid="press-destination"]')).toHaveText(
        'To everyone, unsigned.',
      );
      await send(bob, 'Someone here will betray France.');
      const railButton = alice.locator('[data-testid="tools-rail-press-btn"]');
      await expect(railButton.locator('[data-testid="press-unread-badge"]')).toHaveText('1');
      await recorder.recordStep(alice, 'collapsed_rail_unread_badge');
      await recorder.recordStep(bob, 'anonymous_public_post');
      const carolPublic = (
        await api(CAROL, `/api/press?game_id=${gameId}&power=ENGLAND`)
      ).messages.find((m: { body: string }) => m.body.startsWith('Someone here'));
      expect(carolPublic.sender).toBeNull();

      recorder.finalize('PASSED');
    } catch (error) {
      recorder.finalize('FAILED');
      throw error;
    }
  });

  test('move suggestion: written on the map, shown and taken by its recipient', async ({
    browser,
  }) => {
    const recorder = new ScenarioRecorder('press_suggestion');
    const matchName = `Press plan ${Date.now()}`;
    const unit = (page: Page, id: string) =>
      page.locator(`[data-testid="unit-token"][data-unit-id="${id}"]`);
    const arrow = (page: Page, unitId: string, target: string) =>
      page.locator(
        `[data-testid="order-arrow"][data-order-unit="${unitId}"][data-order-target="${target}"]`,
      );
    const ordersOf = async (player: Player, gameId: string) =>
      (await api(player, `/api/game?game_id=${gameId}&power=${player.power}`))
        .state.orders;
    try {
      const gameId = await createMatch(matchName);
      const alice = await openAs(browser, ALICE, matchName);
      const bob = await openAs(browser, BOB, matchName);
      recorder.attachListeners(alice);
      recorder.attachListeners(bob);
      // Bob also has the match open on his phone, where Press is a sheet over the map.
      const bobPhone = await openAs(browser, BOB, matchName, true);
      recorder.attachListeners(bobPhone);
      const viewOnPhone = async (button: string) => {
        await bobPhone.locator('[data-testid="mobile-press-toggle"]').tap();
        const sheet = bobPhone.locator('[data-testid="mobile-press-sheet"]');
        await expect(sheet).toHaveAttribute('data-open', 'true');
        await bobPhone
          .locator('[data-testid="press-channel-FRANCE+GERMANY"]:visible')
          .tap();
        await messages(bobPhone)
          .last()
          .locator(`[data-testid="${button}"]`)
          .tap();
        // Viewing closes the sheet to show the map.
        await expect(sheet).not.toHaveAttribute('data-open', 'true');
      };
      // Hide stays in the sheet, so the sheet is closed afterwards to show the map.
      const hideOnPhone = async (button: string) => {
        await bobPhone.locator('[data-testid="mobile-press-toggle"]').tap();
        const sheet = bobPhone.locator('[data-testid="mobile-press-sheet"]');
        await expect(sheet).toHaveAttribute('data-open', 'true');
        const hide = messages(bobPhone)
          .last()
          .locator(`[data-testid="${button}"]`);
        await expect(hide).toHaveText('Hide');
        await hide.tap();
        await expect(hide).toHaveText('View');
        await bobPhone.locator('[data-testid="press-sheet-close-btn"]').tap();
        await expect(sheet).not.toHaveAttribute('data-open', 'true');
      };

      // 1. The lamp button is offered in public press and private threads, and hidden in
      // anonymous group threads.
      await alice
        .locator('[data-testid="press-section"]')
        .scrollIntoViewIfNeeded();
      await expect(alice.locator('[data-testid="press-suggest"]:visible')).toHaveCount(
        1,
      );
      await alice
        .locator('[data-testid="press-recipient-GERMANY"]:visible')
        .click();
      await alice
        .locator('[data-testid="press-recipient-ENGLAND"]:visible')
        .click();
      await alice.locator('[data-testid="press-anonymous"]:visible').click();
      await expect(alice.locator('[data-testid="press-suggest"]')).toHaveCount(
        0,
      );
      await alice.locator('[data-testid="press-anonymous"]:visible').click();
      await alice
        .locator('[data-testid="press-recipient-ENGLAND"]:visible')
        .click();
      const lamp = alice.locator('[data-testid="press-suggest"]:visible');
      await lamp.click();
      await expect(lamp).toHaveAttribute('aria-pressed', 'true');
      // The draft takes over the right sidebar.
      const aliceDraftHeader = alice.getByTestId('suggestion-draft-header');
      await expect(aliceDraftHeader).toBeVisible();
      await recorder.recordStep(alice, 'suggest_mode_started_empty');

      // 2. Alice orders a German unit and one of her own on the map. England is not in the
      // thread, so its units cannot be picked up.
      await unit(alice, 'GER_A_MUN').click();
      await clickProvince(alice, 'BUR');
      await expect(arrow(alice, 'GER_A_MUN', 'BUR')).toBeVisible();
      await unit(alice, 'FRA_A_PAR').click();
      await clickProvince(alice, 'PIC');
      await expect(arrow(alice, 'FRA_A_PAR', 'PIC')).toBeVisible();
      await unit(alice, 'ENG_F_LON').click();
      await expect(
        alice.locator('[data-testid="unit-floating-menu"]'),
      ).toHaveCount(0);
      // The draft lists the thread's units (France's and Germany's three each), not England's.
      const draft = alice.locator('[data-testid="press-suggestion-draft"]');
      await expect(
        draft.locator('[data-testid="suggested-order"]'),
      ).toHaveCount(6);
      await expect(
        draft.locator('[data-testid="unit-macro-card"][data-unit-id^="ENG_"]'),
      ).toHaveCount(0);
      await recorder.recordStep(alice, 'joint_plan_drawn_on_map_and_listed');

      // Nothing has reached the server: Alice's real orders are as they were.
      expect((await ordersOf(ALICE, gameId)).FRA_A_PAR.order_type).toBe('HOLD');

      // 3. Sending it ends suggest mode, and her own board shows no such order.
      await send(alice, 'Take Burgundy. I go north.');
      await expect(aliceDraftHeader).toHaveCount(0);
      await expect(arrow(alice, 'FRA_A_PAR', 'PIC')).toHaveCount(0);
      const sent = messages(alice)
        .last()
        .locator('[data-testid="press-suggestion"]');
      await expect(sent).toContainText('You sent suggested orders.');
      await recorder.recordStep(alice, 'suggestion_sent_in_thread');
      expect((await ordersOf(ALICE, gameId)).FRA_A_PAR.order_type).toBe('HOLD');

      // Carol (England) is served no part of it.
      const carolFeed = await api(
        CAROL,
        `/api/press?game_id=${gameId}&power=ENGLAND`,
      );
      expect(carolFeed.messages).toEqual([]);

      // 4. Bob opens the thread and views the plan: both halves on the map, in a reply draft
      //    of his own that sends nothing until he does.
      await bob
        .locator('[data-testid="press-section"]')
        .scrollIntoViewIfNeeded();
      await bob.locator('[data-testid="press-channel-FRANCE+GERMANY"]').click();
      const card = messages(bob)
        .last()
        .locator('[data-testid="press-suggestion"]');
      await expect(card).toContainText('France has sent you suggested orders.');
      const show = card.locator('[data-testid="suggestion-show"]');
      await show.click();
      await expect(show).toHaveAttribute('aria-pressed', 'true');
      await expect(bob.getByTestId('suggestion-draft-header')).toBeVisible();
      await expect(arrow(bob, 'GER_A_MUN', 'BUR')).toBeVisible();
      await expect(arrow(bob, 'FRA_A_PAR', 'PIC')).toBeVisible();
      await recorder.recordStep(bob, 'year_x_desktop_view');

      // The same on the phone, while the turn is still being played.
      await viewOnPhone('suggestion-show');
      await expect(arrow(bobPhone, 'GER_A_MUN', 'BUR')).toBeVisible();
      await expect(arrow(bobPhone, 'FRA_A_PAR', 'PIC')).toBeVisible();
      await recorder.recordStep(bobPhone, 'year_x_phone_view');
      expect((await ordersOf(BOB, gameId)).GER_A_MUN.order_type).toBe('HOLD');

      // Hide puts the live board back, with Bob's real orders (all holds) on it.
      await show.click();
      await expect(show).toHaveText('View');
      await expect(bob.getByTestId('suggestion-draft-header')).toHaveCount(0);
      await expect(arrow(bob, 'FRA_A_PAR', 'PIC')).toHaveCount(0);
      await expect(arrow(bob, 'GER_A_MUN', 'BUR')).toHaveCount(0);
      await recorder.recordStep(bob, 'year_x_desktop_hide');
      await hideOnPhone('suggestion-show');
      await expect(arrow(bobPhone, 'FRA_A_PAR', 'PIC')).toHaveCount(0);
      await expect(arrow(bobPhone, 'GER_A_MUN', 'BUR')).toHaveCount(0);
      await recorder.recordStep(bobPhone, 'year_x_phone_hide');

      // 5. Back on the live board, Bob takes it: his own unit gets the order, France's half
      //    stays a claim.
      await card.locator('[data-testid="suggestion-use-orders"]').click();
      await expect(arrow(bob, 'GER_A_MUN', 'BUR')).toBeVisible();
      await expect(arrow(bob, 'FRA_A_PAR', 'PIC')).toHaveCount(0);
      await recorder.recordStep(bob, 'recipient_took_the_orders');
      expect((await ordersOf(BOB, gameId)).GER_A_MUN.target).toBe('BUR');
      expect((await ordersOf(ALICE, gameId)).FRA_A_PAR.order_type).toBe('HOLD');

      // 6. Years later the suggestion can no longer be used, but it can still be looked at on
      //    the board of the turn it was for (#668). Every seated player finalizes each
      //    movement phase until Spring 1904; Winters with nothing to build play out at once.
      for (let guard = 0; guard < 12; guard += 1) {
        const { state } = await api(
          ALICE,
          `/api/game?game_id=${gameId}&power=FRANCE`,
        );
        if (state.year >= 1904) break;
        const turn = `${state.season} ${state.year} ${state.phase}`;
        for (const [player, power] of [
          [ALICE, 'FRANCE'],
          [BOB, 'GERMANY'],
          [CAROL, 'ENGLAND'],
        ] as const) {
          await api(player, `/api/finalize?game_id=${gameId}`, {
            power,
            force: true,
            turn,
          });
        }
      }
      const live = await api(ALICE, `/api/game?game_id=${gameId}&power=FRANCE`);
      expect(`${live.state.season} ${live.state.year}`).toBe('Spring 1904');
      await expect(bob.getByTestId('turn-history')).toContainText('Spring 1904', {
        timeout: 15000,
      });
      await expect(card.locator('[data-testid="suggestion-stale"]')).toBeVisible({
        timeout: 15000,
      });
      await expect(card.locator('[data-testid="suggestion-show"]')).toHaveCount(0);
      await expect(
        card.locator('[data-testid="suggestion-use-orders"]'),
      ).toHaveCount(0);
      const showPast = card.locator('[data-testid="suggestion-show-past"]');
      await expect(showPast).toBeEnabled();
      await showPast.click();
      await expect(showPast).toHaveAttribute('aria-pressed', 'true');
      // The board is Spring 1901's, with France's suggested move in place of the hold it gave.
      await expect(bob.getByTestId('turn-history')).toContainText('Spring 1901');
      await expect(bob.getByTestId('history-lock-bar')).toContainText(
        "France's suggestion, Spring 1901 Movement",
      );
      await expect(bob.getByTestId('suggestion-pill')).toBeVisible();
      await expect(bob.getByTestId('suggestion-take')).toHaveCount(0);
      await expect(arrow(bob, 'FRA_A_PAR', 'PIC')).toBeVisible();
      await expect(arrow(bob, 'GER_A_MUN', 'BUR')).toBeVisible();
      await recorder.recordStep(bob, 'year_x_plus_n_desktop_view');

      // The same on the phone: its draft of the current turn ended when the turn did. The
      // turn's toast goes first, so it does not cover the pill.
      await expect(bobPhone.getByText('Phase advanced')).toHaveCount(0, {
        timeout: 20000,
      });
      await viewOnPhone('suggestion-show-past');
      await expect(bobPhone.getByTestId('turn-history')).toContainText(
        'Spring 1901',
      );
      await expect(bobPhone.getByTestId('suggestion-pill')).toBeVisible();
      await expect(arrow(bobPhone, 'FRA_A_PAR', 'PIC')).toBeVisible();
      await expect(arrow(bobPhone, 'GER_A_MUN', 'BUR')).toBeVisible();
      // Finalize is greyed with the rest of the locked peek, as the desktop panel is (#672);
      // Press stays at full strength, since it still works.
      const opacityOf = (testId: string) =>
        bobPhone
          .getByTestId(testId)
          .evaluate((el) => Number(getComputedStyle(el).opacity));
      await expect(bobPhone.getByTestId('macro-sheet-controls')).toHaveAttribute(
        'inert',
        '',
      );
      await expect.poll(() => opacityOf('macro-sheet-controls')).toBeLessThan(0.5);
      expect(await opacityOf('mobile-press-toggle')).toBe(1);
      await recorder.recordStep(bobPhone, 'year_x_plus_n_phone_view');

      // Hide leaves Spring 1901 on show as it was really played: France held.
      await showPast.click();
      await expect(showPast).toHaveText('View');
      await expect(bob.getByTestId('suggestion-pill')).toHaveCount(0);
      await expect(arrow(bob, 'FRA_A_PAR', 'PIC')).toHaveCount(0);
      await expect(bob.getByTestId('turn-history')).toContainText('Spring 1901');
      await recorder.recordStep(bob, 'year_x_plus_n_desktop_hide');
      await hideOnPhone('suggestion-show-past');
      await expect(bobPhone.getByTestId('suggestion-pill')).toHaveCount(0);
      await expect(arrow(bobPhone, 'FRA_A_PAR', 'PIC')).toHaveCount(0);
      await expect(bobPhone.getByTestId('turn-history')).toContainText(
        'Spring 1901',
      );
      await recorder.recordStep(bobPhone, 'year_x_plus_n_phone_hide');

      // The pill's close does the same.
      await showPast.click();
      await expect(bob.getByTestId('suggestion-pill')).toBeVisible();
      await bob.getByTestId('suggestion-close').click();
      await expect(bob.getByTestId('suggestion-pill')).toHaveCount(0);
      await expect(showPast).toHaveText('View');

      recorder.finalize('PASSED');
    } catch (error) {
      recorder.finalize('FAILED');
      throw error;
    }
  });

  test('phone: unread badge on Press button, full-width Press sheet and inline recipients', async ({
    browser,
  }) => {
    const recorder = new ScenarioRecorder('press_phone');
    const matchName = `Press phone ${Date.now()}`;
    try {
      const gameId = await createMatch(matchName);
      const alice = await openAs(browser, ALICE, matchName, true);
      recorder.attachListeners(alice);
      await expect(alice.locator('[data-layout]')).toHaveAttribute('data-layout', 'compact');

      // A message arrives while the sheet is closed: the Press button in the peek shows it.
      await api(BOB, `/api/press?game_id=${gameId}`, {
        power: 'GERMANY',
        recipients: [],
        anonymous: false,
        body: 'Germany proposes peace in the west. Hands off Burgundy.',
      });
      const pressBtn = alice.locator('[data-testid="mobile-press-toggle"]');
      await expect(pressBtn.locator('[data-testid="press-unread-badge"]')).toHaveText('1');
      await expect(alice.locator('[data-testid="compact-tools-toggle"] [data-testid="press-unread-badge"]')).toHaveCount(0);
      await recorder.recordStep(alice, 'phone_unread_badge_on_press_button');

      // Opening Press opens a full-width sheet with inline recipients; reading clears the badge.
      await pressBtn.tap();
      const pressSheet = alice.locator('[data-testid="mobile-press-sheet"]');
      await expect(pressSheet).toHaveAttribute('data-open', 'true');
      // The sheet is titled Press: "Diplomacy" never labels anything of ours (#596).
      await expect(pressSheet.getByRole('heading', { name: 'PRESS', exact: true })).toBeVisible();
      await expect(messages(alice)).toHaveCount(1);
      await expect(pressBtn.locator('[data-testid="press-unread-badge"]')).toHaveCount(0);
      const sheetBox = await pressSheet.boundingBox();
      const inputBox = await alice.locator('[data-testid="press-input"]:visible').boundingBox();
      expect(sheetBox?.width).toBeGreaterThanOrEqual(380);
      expect(inputBox?.width).toBeGreaterThanOrEqual(220);
      await recorder.recordStep(alice, 'phone_press_full_width_sheet');

      // Germany's inline recipient chip is finger-sized and opens Private to Germany directly.
      const toGermany = alice.locator('[data-testid="press-recipient-bar"] [data-testid="press-recipient-GERMANY"]');
      const chipBox = await toGermany.boundingBox();
      expect(chipBox?.height).toBeGreaterThanOrEqual(32);
      await toGermany.tap();
      await expect(toGermany).toHaveAttribute('aria-pressed', 'true');
      await expect(alice.locator('[data-testid="press-destination"]:visible')).toHaveText(
        'Private to Germany.',
      );
      await recorder.recordStep(alice, 'phone_inline_recipient_lit');

      await alice.locator('[data-testid="press-recipient-public"]').tap();
      await expect(alice.locator('[data-testid="press-recipient-public"]')).toHaveAttribute('aria-pressed', 'true');

      // The page never scrolls sideways.
      const widths = await alice.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        inner: window.innerWidth,
      }));
      expect(widths.scroll).toBe(widths.inner);

      // Tapping a province closes the Press sheet and lights the province on the map.
      await alice
        .locator('[data-testid="press-province-link"][data-province="BUR"]')
        .tap();
      await expect(pressSheet).not.toHaveAttribute('data-open', 'true');
      await recorder.recordStep(alice, 'phone_province_tap_shows_map');

      // Opening the Tools drawer shows the drawer Press launcher, and Standings envelopes launch Press.
      await alice.locator('[data-testid="compact-tools-toggle"]').tap();
      await expect(alice.locator('[data-testid="tools-drawer"] [data-testid="drawer-open-press-btn"]')).toBeVisible();
      await expect(alice.locator('[data-testid="tools-drawer"] [data-testid="press-section"]')).toHaveCount(0);
      const drawerGermany = alice.locator('[data-testid="tools-drawer"] [data-testid="press-recipient-GERMANY"]');
      await drawerGermany.scrollIntoViewIfNeeded();
      await drawerGermany.tap();
      await expect(alice.locator('[data-testid="tools-drawer-layer"]')).not.toHaveAttribute('data-open', 'true');
      await expect(pressSheet).toHaveAttribute('data-open', 'true');
      await expect(alice.locator('[data-testid="press-destination"]:visible')).toHaveText('Private to Germany.');

      recorder.finalize('PASSED');
    } catch (error) {
      recorder.finalize('FAILED');
      throw error;
    }
  });

  test('drafts: each conversation keeps its own, and typing ahead of a slow send', async ({
    browser,
  }) => {
    const recorder = new ScenarioRecorder('press_drafts');
    const matchName = `Press drafts ${Date.now()}`;
    const secret = 'I will take Munich next turn.';
    try {
      const gameId = await createMatch(matchName);
      const feed = async () =>
        (await api(CAROL, `/api/press?game_id=${gameId}&power=ENGLAND`)).messages;
      const alice = await openAs(browser, ALICE, matchName);
      const phone = await openAs(browser, ALICE, matchName, true);
      recorder.attachListeners(alice);
      recorder.attachListeners(phone);
      await phone.locator('[data-testid="mobile-press-toggle"]').tap();

      for (const [page, name] of [
        [alice, 'desktop'],
        [phone, 'phone'],
      ] as const) {
        const input = page.locator('[data-testid="press-input"]:visible');
        const england = page.locator('[data-testid="press-recipient-ENGLAND"]:visible');
        // 1. A private draft, then the public box: it is empty, and Enter sends nothing.
        await england.click();
        await input.fill(secret);
        await recorder.recordStep(page, `${name}_private_draft`);
        await page.locator('[data-testid="press-channel-public"]:visible').click();
        await expect(input).toHaveValue('');
        await input.press('Enter');
        await recorder.recordStep(page, `${name}_public_box_empty`);
        expect(await feed()).toEqual([]);
        // 2. Back in the thread, the draft is still there.
        await england.click();
        await expect(input).toHaveValue(secret);
        await recorder.recordStep(page, `${name}_private_draft_is_back`);
      }

      // 3. The desktop draft outlives the collapsed sidebar and the phone layout.
      await alice.locator('[data-testid="tools-sidebar-collapse-btn"]').click();
      await expect(alice.locator('[data-testid="press-input"]:visible')).toHaveCount(0);
      await recorder.recordStep(alice, 'desktop_collapsed_rail_press_button_clear');
      await alice.locator('[data-testid="tools-rail-press-btn"]').click();
      await expect(alice.locator('[data-testid="press-input"]:visible')).toHaveValue(secret);
      await alice.setViewportSize({ width: 700, height: 900 });
      await alice.locator('[data-testid="mobile-press-toggle"]').click();
      await expect(alice.locator('[data-testid="press-input"]:visible')).toHaveValue(secret);
      await alice.setViewportSize({ width: 1440, height: 900 });
      await expect(alice.locator('[data-testid="press-input"]:visible')).toHaveValue(secret);

      // 4. Unread press elsewhere is counted in a badge on the section's header.
      await api(BOB, `/api/press?game_id=${gameId}`, {
        power: BOB.power,
        recipients: ['FRANCE'],
        anonymous: false,
        body: 'A word in private?',
      });
      await expect(alice.locator('[data-testid="press-unread-total"]')).toHaveText('1');
      await recorder.recordStep(alice, 'desktop_unread_badge_on_header');

      // 5. The waiting room chat: text typed while a message is on its way is kept.
      const waiting = await api(ALICE, '/api/games', {
        name: `${matchName} waiting`,
        creator_power: ALICE.power,
        user_id: ALICE.id,
        email: ALICE.email,
        display_name: ALICE.name,
      });
      for (const [page, name] of [
        [alice, 'desktop'],
        [phone, 'phone'],
      ] as const) {
        await page.goto(`/game/${waiting.game_id}`);
        const chat = page.getByTestId('waiting-room-chat');
        const input = chat.getByTestId('press-input');
        await expect(input).toBeEnabled();
        let release = () => {};
        const held = new Promise<void>((resolve) => {
          release = resolve;
        });
        await page.route('**/api/press?*', async (route) => {
          if (route.request().method() === 'POST') await held;
          await route.continue();
        });
        await input.fill(`First from the ${name}`);
        await input.press('Enter');
        await input.fill('And another thing');
        release();
        await expect(
          chat.getByTestId('press-message').filter({ hasText: `First from the ${name}` }),
        ).toHaveCount(1);
        await expect(chat.getByTestId('press-send')).toBeEnabled();
        await expect(input).toHaveValue('And another thing');
        await chat.scrollIntoViewIfNeeded();
        await recorder.recordStep(page, `${name}_waiting_room_typed_ahead`);
      }
      const deleted = await fetch(
        `${DEFAULT_E2E_API_URL}/api/games/${waiting.game_id}`,
        { method: 'DELETE', headers: demoHeaders(ALICE) },
      );
      expect(deleted.ok).toBe(true);

      recorder.finalize('PASSED');
    } catch (error) {
      recorder.finalize('FAILED');
      throw error;
    }
  });

  test('cross-device read sync: desktop read clears mobile notifications on open and live', async ({
    browser,
  }) => {
    const recorder = new ScenarioRecorder('press_cross_device');
    const matchName = `Press sync ${Date.now()}`;
    try {
      const gameId = await createMatch(matchName);
      // Bob sends France messages across public, private thread, and backchannel before Alice opens.
      await api(BOB, `/api/press?game_id=${gameId}`, {
        power: BOB.power,
        recipients: [],
        anonymous: false,
        body: 'Public greeting from Berlin.',
      });
      await api(BOB, `/api/press?game_id=${gameId}`, {
        power: BOB.power,
        recipients: [ALICE.power],
        anonymous: false,
        body: 'Private treaty draft.',
      });
      await api(BOB, `/api/press?game_id=${gameId}`, {
        power: BOB.power,
        recipients: [ALICE.power],
        anonymous: true,
        body: 'Anonymous whisper in backchannel.',
      });

      const desktop = await openAs(browser, ALICE, matchName, false);
      recorder.attachListeners(desktop);
      await desktop.locator('[data-testid="press-section"]').scrollIntoViewIfNeeded();

      // Open each channel on desktop and wait for each read cursor POST to finish.
      await expect(messages(desktop)).toHaveCount(1);
      const waitThreadRead = desktop.waitForResponse(
        (r) =>
          r.url().includes('/api/press/read') &&
          r.request().method() === 'POST' &&
          r.status() === 200,
      );
      await desktop.locator('[data-testid="press-channel-FRANCE+GERMANY"]').click();
      await waitThreadRead;

      const waitBackchannelRead = desktop.waitForResponse(
        (r) =>
          r.url().includes('/api/press/read') &&
          r.request().method() === 'POST' &&
          r.status() === 200,
      );
      await desktop.locator('[data-testid="press-channel-backchannel"]').click();
      await waitBackchannelRead;

      await expect(
        desktop.locator('[data-testid="press-unread-total"]'),
      ).toHaveCount(0);
      await recorder.recordStep(desktop, 'desktop_all_channels_read');

      // Alice opens the same match on mobile in a fresh context (empty localStorage).
      const mobile = await openAs(browser, ALICE, matchName, true);
      recorder.attachListeners(mobile);
      const mobilePressBtn = mobile.locator('[data-testid="mobile-press-toggle"]');
      await expect(mobilePressBtn).toBeVisible();
      await expect(
        mobilePressBtn.locator('[data-testid="press-unread-badge"]'),
      ).toHaveCount(0);
      await recorder.recordStep(mobile, 'mobile_fresh_context_inherits_read_state');

      // Bob sends another private message while both devices are open.
      await api(BOB, `/api/press?game_id=${gameId}`, {
        power: BOB.power,
        recipients: [ALICE.power],
        anonymous: false,
        body: 'Follow-up after you read on desktop.',
      });
      await expect(
        mobilePressBtn.locator('[data-testid="press-unread-badge"]'),
      ).toHaveText('1');
      await expect(
        desktop.locator(
          '[data-testid="press-channel-FRANCE+GERMANY"] [data-testid="press-unread"]',
        ),
      ).toHaveText('1');
      await recorder.recordStep(mobile, 'mobile_live_unread_from_bob');

      // Alice reads it on desktop -> mobile badge clears live via WebSocket press_read.
      await desktop.locator('[data-testid="press-channel-FRANCE+GERMANY"]').click();
      await expect(
        desktop.locator('[data-testid="press-unread-total"]'),
      ).toHaveCount(0);
      await expect(
        mobilePressBtn.locator('[data-testid="press-unread-badge"]'),
      ).toHaveCount(0);
      await recorder.recordStep(mobile, 'mobile_cleared_live_when_desktop_reads');

      recorder.finalize('PASSED');
    } catch (error) {
      recorder.finalize('FAILED');
      throw error;
    }
  });

  test('replacement player inherits private press as unread and sees former player labels', async ({
    browser,
  }) => {
    const recorder = new ScenarioRecorder('press_takeover');
    const matchName = `Press takeover ${Date.now()}`;
    try {
      const gameId = await createMatch(matchName);
      // Alice (France) and Bob (Germany) exchange public, private, and anonymous press.
      await api(ALICE, `/api/press?game_id=${gameId}`, {
        power: ALICE.power,
        recipients: [],
        anonymous: false,
        body: 'France public treaty.',
      });
      await api(ALICE, `/api/press?game_id=${gameId}`, {
        power: ALICE.power,
        recipients: [BOB.power],
        anonymous: false,
        body: 'France private pact.',
      });
      await api(ALICE, `/api/press?game_id=${gameId}`, {
        power: ALICE.power,
        recipients: [BOB.power],
        anonymous: true,
        body: 'Anonymous tip from France.',
      });
      await api(BOB, `/api/press?game_id=${gameId}`, {
        power: BOB.power,
        recipients: [ALICE.power],
        anonymous: false,
        body: 'Germany agrees to pact.',
      });
      // Alice marks everything read before surrendering and leaving.
      await api(ALICE, `/api/press/read?game_id=${gameId}`, {
        power: ALICE.power,
        channel: 'public',
        seq: 1,
      });
      await api(ALICE, `/api/press/read?game_id=${gameId}`, {
        power: ALICE.power,
        channel: 'FRANCE+GERMANY',
        seq: 4,
      });
      await api(ALICE, `/api/games/${gameId}/surrender`, {
        power: ALICE.power,
        user_id: ALICE.id,
        leave: true,
      });

      // Dave takes over France.
      await api(DAVE, `/api/games/${gameId}/join`, {
        power: DAVE.power,
        user_id: DAVE.id,
        email: DAVE.email,
        display_name: DAVE.name,
      });

      // Phone: Dave sees the inherited press as unread before opening Press.
      const davePhone = await openAs(browser, DAVE, matchName, true);
      recorder.attachListeners(davePhone);
      const mobilePressBtn = davePhone.locator('[data-testid="mobile-press-toggle"]');
      await expect(mobilePressBtn.locator('[data-testid="press-unread-badge"]')).toHaveText('4');
      await recorder.recordStep(davePhone, 'phone_replacement_unread_badge');

      // Desktop: Dave sees unread private thread count (public auto-marks read once scrolled into view),
      // opens the inherited thread, sees former player labels, and replies.
      const daveDesktop = await openAs(browser, DAVE, matchName, false);
      recorder.attachListeners(daveDesktop);
      await daveDesktop.locator('[data-testid="press-section"]').scrollIntoViewIfNeeded();
      await expect(daveDesktop.locator('[data-testid="press-unread-total"]')).toHaveText('3');
      const daveThread = daveDesktop.locator('[data-testid="press-channel-FRANCE+GERMANY"]');
      await expect(daveThread.locator('[data-testid="press-unread"]')).toHaveText('3');
      await recorder.recordStep(daveDesktop, 'desktop_replacement_unread_badge');

      await daveThread.click();
      await expect(messages(daveDesktop)).toHaveCount(3);
      await expect(messages(daveDesktop).nth(0).locator('[data-testid="press-author"]')).toHaveText(
        'France',
      );
      await expect(
        messages(daveDesktop).nth(0).locator('[data-testid="press-player-name"]'),
      ).toHaveText('· former player');
      await expect(messages(daveDesktop).nth(0)).not.toHaveAttribute('data-mine', 'true');
      await expect(messages(daveDesktop).nth(1).locator('[data-testid="press-author"]')).toHaveText(
        'France',
      );
      await expect(
        messages(daveDesktop).nth(1).locator('[data-testid="press-player-name"]'),
      ).toHaveText('· former player');
      await expect(messages(daveDesktop).nth(1)).toContainText('anonymously');
      await expect(messages(daveDesktop).nth(2).locator('[data-testid="press-author"]')).toHaveText(
        'Germany',
      );
      await expect(
        messages(daveDesktop).nth(2).locator('[data-testid="press-player-name"]'),
      ).toHaveText(`· ${BOB.name}`);

      await send(daveDesktop, 'New France envoy reporting in.');
      await expect(messages(daveDesktop)).toHaveCount(4);
      await expect(messages(daveDesktop).nth(3).locator('[data-testid="press-author"]')).toHaveText(
        'You',
      );
      await expect(messages(daveDesktop).nth(3)).toHaveAttribute('data-mine', 'true');
      await recorder.recordStep(daveDesktop, 'desktop_replacement_thread_former_player');

      // Phone: open the Press sheet and thread, verifying former player labels and Dave's new message.
      await mobilePressBtn.tap();
      const pressSheet = davePhone.locator('[data-testid="mobile-press-sheet"]');
      await expect(pressSheet).toHaveAttribute('data-open', 'true');
      await pressSheet.locator('[data-testid="press-channel-FRANCE+GERMANY"]').tap();
      await expect(messages(davePhone)).toHaveCount(4);
      await expect(
        messages(davePhone).nth(0).locator('[data-testid="press-player-name"]'),
      ).toHaveText('· former player');
      await expect(
        messages(davePhone).nth(1).locator('[data-testid="press-player-name"]'),
      ).toHaveText('· former player');
      await expect(messages(davePhone).nth(3).locator('[data-testid="press-author"]')).toHaveText(
        'You',
      );
      await recorder.recordStep(davePhone, 'phone_replacement_thread_former_player');

      // Bob sees Alice's old signed message as former player and Dave's new message under Dave's name.
      const bobDesktop = await openAs(browser, BOB, matchName, false);
      recorder.attachListeners(bobDesktop);
      await bobDesktop.locator('[data-testid="press-section"]').scrollIntoViewIfNeeded();
      await bobDesktop.locator('[data-testid="press-channel-FRANCE+GERMANY"]').click();
      await expect(messages(bobDesktop)).toHaveCount(3);
      await expect(
        messages(bobDesktop).nth(0).locator('[data-testid="press-player-name"]'),
      ).toHaveText('· former player');
      await expect(
        messages(bobDesktop).nth(2).locator('[data-testid="press-player-name"]'),
      ).toHaveText(`· ${DAVE.name}`);
      await recorder.recordStep(bobDesktop, 'desktop_bob_sees_former_and_new_holder');

      recorder.finalize('PASSED');
    } catch (error) {
      recorder.finalize('FAILED');
      throw error;
    }
  });
});
