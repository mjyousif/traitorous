// @scenario admin_resolve_turn
// @alias admin
// @alias admin_board_edit
// @description Demonstrates both Issue #362 branches: (1) admin board-edit succeeds alongside concurrent player orders + finalization, resetting only impacted unit orders while preserving unimpacted orders and Fog of War; (2) turn advancing while admin has staged edits triggers 409 Conflict and Discard Draft & Reload; then force-resolves turn with AdminActionWarningModal.
import { type Browser, expect, type Page, test } from './fixtures';
import {
  clickProvince,
  DEFAULT_E2E_API_URL,
  ScenarioRecorder,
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
  id: `local_admin_alice_${RUN_TAG}`,
  email: 'admin.alice@example.com',
  name: 'Alice',
  power: 'FRANCE',
};

const BOB: Player = {
  id: `local_admin_bob_${RUN_TAG}`,
  email: 'admin.bob@example.com',
  name: 'Bob',
  power: 'ENGLAND',
};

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

async function createMatch(name: string): Promise<string> {
  const created = await api(ALICE, '/api/games', {
    name,
    creator_power: ALICE.power,
    user_id: ALICE.id,
    email: ALICE.email,
    display_name: ALICE.name,
  });
  await api(BOB, `/api/games/${created.game_id}/join`, {
    power: BOB.power,
    user_id: BOB.id,
    email: BOB.email,
    display_name: BOB.name,
  });
  // A new match waits in its waiting room until the host starts it.
  await api(ALICE, `/api/games/${created.game_id}/start`, {});
  return created.game_id;
}

async function openAs(
  browser: Browser,
  player: Player,
  matchName: string,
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
  await page
    .getByRole('button', {
      name: new RegExp(`^Resume as .+ in ${matchName}$`),
    })
    .click();
  await page.waitForSelector('[data-testid="unit-token"]', { timeout: 15000 });
  return page;
}

test.describe('Scenario: Admin Resolve Turn override', () => {
  test('host confirms Resolve Turn from Administrator menu and other players receive warning modal', async ({
    browser,
  }) => {
    const rec = new ScenarioRecorder('admin_resolve_turn');
    const matchName = `Admin Resolve ${Date.now()}`;

    try {
      const gameId = await createMatch(matchName);
      const alice = await openAs(browser, ALICE, matchName);
      const bob = await openAs(browser, BOB, matchName);
      rec.attachListeners(alice);
      rec.attachListeners(bob);

      // 1. Multiplayer footer shows finalize button only (no inline host override button)
      await expect(alice.getByTestId('btn-finalize-orders')).toBeVisible();
      await expect(alice.getByTestId('btn-creator-override')).toHaveCount(0);
      await rec.recordStep(alice, 'multiplayer_footer_no_override');

      // 1b. Alice plots an order on an unimpacted unit (FRA_A_PAR -> BUR) before editing the board
      await alice
        .locator('[data-testid="unit-token"][data-unit-id="FRA_A_PAR"]')
        .click();
      await clickProvince(alice, 'BUR');
      await expect(
        alice.locator(
          '[data-testid="order-arrow"][data-order-unit="FRA_A_PAR"][data-order-type="MOVE"][data-order-target="BUR"]',
        ),
      ).toBeVisible();

      // 1c. Alice enters Edit Board mode via Administrator menu
      await alice.getByTestId('game-settings-trigger').click();
      await alice.getByTestId('game-settings-admin-settings').click();
      await alice.getByTestId('btn-toggle-direct-edit').click();
      await expect(alice.getByTestId('admin-sidebar-title')).toContainText(
        'Edit Board',
      );
      await expect(alice.getByTestId('admin-inspector-empty')).toBeVisible();
      await expect(alice.getByTestId('admin-staged-count')).toContainText(
        '0 staged changes',
      );
      await rec.recordStep(alice, 'edit_board_opened');

      // 1d. Alice stages ownership (BEL -> France), unit spawn (FRA A BEL), relocates Bob's ENG_F_EDI -> CLY (impacted unit), and tests Undo on FRA_F_BRE delete
      await clickProvince(alice, 'BEL');
      await expect(alice.getByTestId('admin-tile-inspector')).toBeVisible();
      await alice.getByTestId('admin-inspector-ownership-select').click();
      await alice
        .getByTestId('admin-inspector-ownership-select-option-france')
        .click();
      await alice.getByTestId('admin-inspector-spawn-army').click();
      await alice.getByTestId('admin-inspector-spawn-power').click();
      await alice
        .getByTestId('admin-inspector-spawn-power-option-france')
        .click();
      await expect(
        alice.locator(
          '[data-testid="unit-token"][data-unit-id="FRA_A_BEL"][data-province="BEL"]',
        ),
      ).toBeVisible();

      await alice
        .locator('[data-testid="unit-token"][data-unit-id="ENG_F_EDI"]')
        .click();
      await alice.getByTestId('admin-inspector-relocate-btn').click();
      await clickProvince(alice, 'CLY');
      await expect(
        alice.locator(
          '[data-testid="unit-token"][data-unit-id="ENG_F_EDI"][data-province="CLY"]',
        ),
      ).toBeVisible();

      await alice
        .locator('[data-testid="unit-token"][data-unit-id="FRA_F_BRE"]')
        .click();
      await alice.getByTestId('admin-inspector-destroy-btn').click();
      await expect(alice.getByTestId('admin-staged-count')).toContainText(
        '4 staged changes',
      );

      await alice.getByTestId('admin-staged-count').click();
      await expect(alice.getByTestId('admin-staged-drawer')).toBeVisible();
      await alice.getByTestId('btn-admin-undo-change-0').click();
      await expect(
        alice.locator('[data-testid="unit-token"][data-unit-id="FRA_F_BRE"]'),
      ).toBeVisible();
      await expect(alice.getByTestId('admin-staged-count')).toContainText(
        '3 staged changes',
      );
      await rec.recordStep(alice, 'edit_board_staged_changes');

      // 1e. Branch 1: While Alice has uncommitted board edits, Bob orders BOTH an unimpacted unit
      //     (ENG_F_LON -> NTH) and an impacted unit (ENG_F_EDI -> NWG), and finalizes (Issue #362)
      await bob
        .locator('[data-testid="unit-token"][data-unit-id="ENG_F_LON"]')
        .click();
      await clickProvince(bob, 'NTH');
      await expect(
        bob.locator(
          '[data-testid="order-arrow"][data-order-unit="ENG_F_LON"][data-order-type="MOVE"][data-order-target="NTH"]',
        ),
      ).toBeVisible();
      await bob
        .locator('[data-testid="unit-token"][data-unit-id="ENG_F_EDI"]')
        .click();
      await clickProvince(bob, 'NWG');
      await expect(
        bob.locator(
          '[data-testid="order-arrow"][data-order-unit="ENG_F_EDI"][data-order-type="MOVE"][data-order-target="NWG"]',
        ),
      ).toBeVisible();
      await bob.getByTestId('btn-finalize-orders').click();
      const sanityModal = bob.getByTestId('sanity-check-modal');
      try {
        await sanityModal.waitFor({ state: 'visible', timeout: 1500 });
        await bob.getByTestId('btn-sanity-force-confirm').click();
      } catch {
        // No sanity check modal needed
      }
      await expect(bob.getByTestId('btn-unfinalize-orders')).toBeVisible({
        timeout: 5000,
      });
      await expect(alice.getByTestId('admin-staged-count')).toContainText(
        '3 staged changes',
      );

      // 1f. Alice commits the batch board edit without 409; unimpacted orders & Fog of War are preserved
      await alice.getByTestId('btn-admin-apply-edits').click();
      await expect(alice.getByTestId('toast-banner')).toContainText(
        'Applied 3 admin board edits.',
        { timeout: 10000 },
      );
      await expect(alice.getByTestId('admin-staged-count')).toContainText(
        '0 staged changes',
      );
      await expect(
        alice.locator(
          '[data-testid="unit-token"][data-unit-id="FRA_A_BEL"][data-province="BEL"]',
        ),
      ).toBeVisible();
      await expect(
        alice.locator(
          '[data-testid="unit-token"][data-unit-id="ENG_F_EDI"][data-province="CLY"]',
        ),
      ).toBeVisible();
      await expect(
        alice.locator(
          '[data-testid="order-arrow"][data-order-unit="FRA_A_PAR"][data-order-type="MOVE"][data-order-target="BUR"]',
        ),
      ).toBeVisible();
      await expect(
        alice.locator(
          '[data-testid="order-arrow"][data-order-unit="ENG_F_LON"]',
        ),
      ).toHaveCount(0);
      await rec.recordStep(alice, 'edit_board_applied_orders_preserved');

      // 1g. Bob receives the board-edit AdminActionWarningModal, acknowledges it, loses only impacted ENG_F_EDI's order, and keeps unimpacted ENG_F_LON -> NTH
      await expect(bob.getByTestId('admin-action-warning-modal')).toBeVisible({
        timeout: 10000,
      });
      await expect(bob.getByTestId('admin-action-warning-modal')).toContainText(
        'Set ownership of Belgium to France',
      );
      await expect(bob.getByTestId('admin-action-warning-modal')).toContainText(
        'Spawned France Army at Belgium',
      );
      await expect(bob.getByTestId('admin-action-warning-modal')).toContainText(
        'Relocated England Fleet from Edinburgh to Clyde',
      );
      await rec.recordStep(bob, 'player_board_edit_warning_modal');
      await bob.getByTestId('admin-warning-acknowledge-btn').click();
      await expect(bob.getByTestId('admin-action-warning-modal')).toHaveCount(
        0,
      );
      await expect(
        bob.locator(
          '[data-testid="unit-token"][data-unit-id="ENG_F_EDI"][data-province="CLY"]',
        ),
      ).toBeVisible();
      await expect(
        bob.locator(
          '[data-testid="order-arrow"][data-order-unit="ENG_F_LON"][data-order-type="MOVE"][data-order-target="NTH"]',
        ),
      ).toBeVisible();
      await expect(
        bob.locator('[data-testid="order-arrow"][data-order-unit="ENG_F_EDI"]'),
      ).toHaveCount(0);
      // Issue #945: a board edit must unfinalize Bob so nobody resolves on unseen orders.
      await expect(bob.getByTestId('btn-finalize-orders')).toBeVisible({
        timeout: 5000,
      });
      await rec.recordStep(bob, 'player_impacted_order_reset_unimpacted_kept');

      // Bob re-finalizes so Alice's finalize below auto-adjudicates Spring 1901 -> Fall 1901.
      await api(BOB, `/api/finalize?game_id=${gameId}`, {
        power: 'ENGLAND',
        force: true,
      });
      await expect(bob.getByTestId('btn-unfinalize-orders')).toBeVisible({
        timeout: 5000,
      });

      // 1h. Branch 2: Turn moves on (Spring 1901 -> Fall 1901) while Alice has staged edits -> 409 Conflict & Discard Draft & Reload
      await expect(alice.getByTestId('toast-banner')).toHaveCount(0, {
        timeout: 10000,
      });
      await alice
        .locator('[data-testid="province-path"][data-province-id="HOL"]')
        .click();
      await alice.getByTestId('admin-inspector-ownership-select').click();
      await alice
        .getByTestId('admin-inspector-ownership-select-option-france')
        .click();
      await expect(alice.getByTestId('admin-staged-count')).toContainText(
        '1 staged change',
      );

      // France finalizes via API; since Bob is already finalized, Spring 1901 auto-adjudicates to Fall 1901.
      // Alice receives the WebSocket update and is immediately prompted to reload her stale draft (no Apply click needed).
      await api(ALICE, `/api/finalize?game_id=${gameId}`, {
        power: 'FRANCE',
        force: true,
      });
      await expect(alice.getByTestId('turn-chronicle-pill')).toContainText(
        'Fall 1901',
        { timeout: 10000 },
      );

      const conflictDialog = alice.getByRole('alertdialog', {
        name: 'Board State Changed (409 Conflict)',
      });
      await expect(conflictDialog).toBeVisible({ timeout: 10000 });
      await expect(conflictDialog).toContainText(
        'Board state changed while editing. Please review the latest board state before applying changes.',
      );
      await expect(
        conflictDialog.getByTestId('btn-confirm-modal-confirm'),
      ).toHaveText('Discard Draft & Reload');
      await expect(alice.getByTestId('admin-staged-count')).toContainText(
        '1 staged change',
      );
      await expect(alice.getByTestId('btn-admin-apply-edits')).toHaveText(
        'Apply',
      );
      await expect(alice.getByTestId('toast-banner')).toHaveCount(0);
      await rec.recordStep(alice, 'edit_board_409_turn_moved_on');

      await conflictDialog.getByTestId('btn-confirm-modal-confirm').click();
      await expect(conflictDialog).toHaveCount(0);
      await expect(alice.getByTestId('admin-staged-count')).toContainText(
        '0 staged changes',
      );
      await expect(
        alice.locator(
          '[data-testid="unit-token"][data-unit-id="FRA_A_PAR"][data-province="BUR"]',
        ),
      ).toBeVisible();
      await expect(
        alice.locator(
          '[data-testid="unit-token"][data-unit-id="ENG_F_LON"][data-province="NTH"]',
        ),
      ).toBeVisible();
      await rec.recordStep(alice, 'edit_board_reloaded_after_409');

      // 1i. Alice exits Edit Board mode
      await alice.getByTestId('game-settings-trigger').click();
      await alice.getByTestId('game-settings-admin-settings').click();
      await alice.getByTestId('btn-exit-admin-mode').click();

      // 1j. Open the Admin Edit history entry on desktop to verify #972 tag tones and 1901 build marker
      await alice.getByTestId('turn-history-select').click();
      await alice.getByRole('option', { name: /Admin Edit/ }).click();
      await expect(alice.getByTestId('history-orders-section')).toBeVisible();
      await expect(alice.getByTestId('history-orders-section')).toContainText(
        'Added',
      );
      await expect(alice.getByTestId('history-orders-section')).toContainText(
        'Moved',
      );
      await rec.recordStep(alice, 'admin_edit_history_desktop');
      await alice.getByTestId('turn-history-live').click();

      // 2. Host opens Administrator submenu inside Game Settings and sees Resolve Turn
      await alice.getByTestId('game-settings-trigger').click();
      await alice.getByTestId('game-settings-admin-settings').click();
      await expect(alice.getByTestId('admin-settings-panel')).toBeVisible();
      await expect(alice.getByTestId('btn-admin-resolve-turn')).toBeVisible();
      await rec.recordStep(alice, 'admin_menu_resolve_turn');

      // 3. Clicking Resolve Turn opens the confirmation modal
      await alice.getByTestId('btn-admin-resolve-turn').click();
      await expect(
        alice.getByTestId('btn-confirm-modal-confirm'),
      ).toBeVisible();
      await expect(alice.getByRole('alertdialog')).toContainText(
        'Other players will be notified',
      );
      await rec.recordStep(alice, 'confirm_resolve_turn_modal');

      // 4. Confirming advances the match from Fall 1901 Movement to Spring 1902 Movement
      await alice.getByTestId('btn-confirm-modal-confirm').click();
      await expect(alice.getByTestId('turn-chronicle-pill')).toContainText(
        'Spring 1902',
      );
      await rec.recordStep(alice, 'host_resolved_spring_1902');

      // 5. Bob receives the AdminActionWarningModal and acknowledges it
      await expect(bob.getByTestId('admin-action-warning-modal')).toBeVisible({
        timeout: 10000,
      });
      await expect(bob.getByTestId('admin-action-warning-modal')).toContainText(
        'Force-resolved Fall 1901 Movement Phase.',
      );
      await rec.recordStep(bob, 'player_admin_warning_modal');

      await bob.getByTestId('admin-warning-acknowledge-btn').click();
      await expect(bob.getByTestId('admin-action-warning-modal')).toHaveCount(
        0,
      );

      // 6. Phone top bar Game Settings -> Administrator also exposes Resolve Turn for the host
      const alicePhone = await openAs(browser, ALICE, matchName, true);
      rec.attachListeners(alicePhone);
      await alicePhone.getByTestId('game-settings-trigger').click();
      await alicePhone.getByTestId('game-settings-admin-settings').click();
      await expect(
        alicePhone.getByTestId('admin-settings-panel'),
      ).toBeVisible();
      await expect(
        alicePhone.getByTestId('btn-admin-resolve-turn'),
      ).toBeVisible();
      await rec.recordStep(alicePhone, 'mobile_admin_menu_resolve_turn');

      // 7. Phone Admin Edit history view with sheet raised to verify #972 tags on compact layout
      await alicePhone.getByTestId('game-settings-trigger').click();
      await alicePhone.locator('[data-testid="turn-history-select"]').tap();
      await alicePhone.getByRole('option', { name: /Admin Edit/ }).tap();
      await expect(
        alicePhone.locator('[data-testid="turn-chronicle-pill"]'),
      ).toHaveAttribute('data-viewing-past', 'true');
      await alicePhone.locator('[data-testid="bottom-sheet-handle"]').tap();
      await expect(
        alicePhone.getByTestId('history-orders-section'),
      ).toBeVisible();
      await expect(
        alicePhone.getByTestId('history-orders-section'),
      ).toContainText('Added');
      await expect(
        alicePhone.getByTestId('history-orders-section'),
      ).toContainText('Moved');
      await alicePhone
        .getByTestId('history-orders-section')
        .evaluate((el) => el.scrollIntoView({ block: 'start' }));
      await rec.recordStep(alicePhone, 'mobile_admin_edit_history_sheet');
      rec.finalize('PASSED');
    } catch (error) {
      rec.finalize('FAILED');
      throw error;
    }
  });
});
