// @scenario sandbox
// @order 2
// @description The new game page's sign-up prompt for a guest, then a Saved Sandbox from the signed-in lobby: every nation ordered from one list, and the orders kept when it is reopened from the lobby.
import { expect, test } from './fixtures';
import { ScenarioRecorder } from './helpers';
import {
  api,
  createMatch,
  openMatch,
  openMatchIn,
  type Player,
  signInAs,
} from './match';

/** A new player each run, so the lobby shows only the sandbox this spec makes. */
const TACTICIAN: Player = {
  id: `local_tactician_${Date.now().toString(36)}`,
  email: 'tactician@slop.eu',
  name: 'Tactician',
  power: 'FRANCE',
};

test.describe('Scenario 02: Saved Sandbox from the lobby', () => {
  test('the New Sandbox page suggests a Spring 1901 name and lists the picked map’s countries', async ({
    page,
  }) => {
    const recorder = new ScenarioRecorder('sandbox_isolation');
    recorder.attachListeners(page);

    try {
      await signInAs(page, TACTICIAN);
      await page.goto('/');
      await page.getByRole('tab', { name: 'Sandboxes' }).click();
      await page.getByTestId('btn-new-sandbox').click();
      await expect(page.getByTestId('input-sandbox-name')).toHaveValue(
        `${TACTICIAN.name}'s Spring 1901 Study`,
      );
      await recorder.recordStep(page, '00a_new_sandbox_default_name');

      await page.getByTestId('sandbox-map-select').click();
      await page.getByRole('option', { name: /Ancient Greece/ }).click();
      const athens = page.locator('label', {
        has: page.getByTestId('sandbox-power-athens'),
      });
      await expect(
        athens.getByRole('img', { name: 'Flag of Athens' }),
      ).toBeVisible();
      await recorder.recordStep(page, '00b_new_sandbox_other_map');

      await page.setViewportSize({ width: 390, height: 844 });
      await athens.scrollIntoViewIfNeeded();
      await expect(athens).toBeVisible();
      await recorder.recordStep(page, '00c_phone_new_sandbox_other_map');
      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    }
  });

  test('prompts a guest to sign up, orders every nation of a new sandbox from one list, and keeps the orders when reopened', async ({
    page,
  }) => {
    const recorder = new ScenarioRecorder('sandbox_isolation');
    recorder.attachListeners(page);

    try {
      // 1. Signed out, the new game page's Create asks for an account, on Create Account,
      // and leaves the settings as they were.
      await page.goto('/new');
      const newGame = page.getByTestId('new-game-page');
      await expect(newGame).toBeVisible();
      await newGame.getByRole('button', { name: 'No press' }).click();
      await expect(
        newGame.getByRole('button', { name: 'No press' }),
      ).toHaveAttribute('aria-pressed', 'true');
      await recorder.recordStep(page, '01a_new_game_page');

      await expect(page.getByTestId('new-game-create')).toHaveText(
        'Sign in to create',
      );
      await page.getByTestId('new-game-create').click();
      const hostAuthModal = page.getByRole('dialog', {
        name: 'Diplomatic Credentials',
      });
      await expect(hostAuthModal).toBeVisible();
      await expect(hostAuthModal).toContainText(
        'create an account to host your game',
      );
      await expect(
        hostAuthModal.locator('[data-testid^="auth-tab-"][data-active="true"]'),
      ).toHaveText('Create Account');
      await recorder.recordStep(page, '01b_host_prompt_opens_signup');
      await page
        .getByRole('button', { name: 'Close authentication modal' })
        .click();
      await expect(hostAuthModal).toHaveCount(0);
      await expect(
        newGame.getByRole('button', { name: 'No press' }),
      ).toHaveAttribute('aria-pressed', 'true');

      // 2. Signed in, the lobby offers New sandbox
      await signInAs(page, TACTICIAN);
      await page.goto('/');
      const newSandboxBtn = page.locator('[data-testid="btn-new-sandbox"]');
      await expect(newSandboxBtn).toBeVisible({ timeout: 15000 });
      await recorder.recordStep(page, '02_signed_in_lobby');

      // 4. New sandbox: name it, and it opens as a Saved Sandbox
      await newSandboxBtn.click();
      const saveModal = page.locator('[data-testid="save-sandbox-modal"]');
      await expect(saveModal).toBeVisible();
      const sandboxName = `Operation Charlemagne ${Date.now().toString(36)}`;
      await page
        .locator('[data-testid="input-sandbox-name"]')
        .fill(sandboxName);
      await recorder.recordStep(page, '03_new_sandbox_named');
      await page.locator('[data-testid="btn-confirm-save-sandbox"]').click();
      await expect(saveModal).toHaveCount(0);
      await page.waitForSelector('[data-testid="unit-token"]', {
        timeout: 15000,
      });
      await expect(page.getByTestId('sandbox-header')).toContainText(
        'Spring 1901 Movement',
      );
      await page.getByTestId('game-settings-trigger').click();
      await expect(page.getByTestId('game-settings-type')).toHaveText(
        'Sandbox',
      );
      await expect(page.getByTestId('game-settings-subtitle')).toHaveText(
        sandboxName,
      );
      await page.getByTestId('game-settings-trigger').click();
      await recorder.recordStep(page, '04_saved_sandbox_board');

      // 5. One list holds every nation: order France's A PAR -> BUR and England's F LON -> NTH
      const unitList = page.getByTestId('hypothetical-units-list');
      const parisCard = unitList.locator(
        '[data-testid="unit-macro-card"][data-unit-id="FRA_A_PAR"]',
      );
      await expect(parisCard).toBeVisible();
      await parisCard.locator('[data-testid="btn-order-type-MOVE"]').click();
      await parisCard.locator('[data-testid="select-order-target"]').click();
      await parisCard.getByRole('option', { name: 'Burgundy' }).click();
      const parisArrow = page.locator(
        '[data-testid="order-arrow"][data-order-unit="FRA_A_PAR"][data-order-target="BUR"]',
      );
      await expect(parisArrow).toBeVisible();

      const londonCard = unitList.locator(
        '[data-testid="unit-macro-card"][data-unit-id="ENG_F_LON"]',
      );
      await londonCard.scrollIntoViewIfNeeded();
      await londonCard.locator('[data-testid="btn-order-type-MOVE"]').click();
      await londonCard.locator('[data-testid="select-order-target"]').click();
      await londonCard.getByRole('option', { name: 'North Sea' }).click();
      const londonArrow = page.locator(
        '[data-testid="order-arrow"][data-order-unit="ENG_F_LON"][data-order-target="NTH"]',
      );
      await expect(londonArrow).toBeVisible();
      await expect(parisArrow).toBeVisible();
      await recorder.recordStep(page, '05_france_and_england_ordered');

      // 6. Back to the lobby, then reopen the sandbox: both orders were saved with it
      await page.locator('[data-testid="brand-block"]').click();
      const sandboxCard = page
        .locator('[data-testid="my-game-card"]')
        .filter({ hasText: sandboxName });
      await expect(sandboxCard).toBeVisible({ timeout: 15000 });
      await recorder.recordStep(page, '06_sandbox_listed_in_lobby');
      await sandboxCard.getByRole('button', { name: 'Open sandbox' }).click();
      await page.waitForSelector('[data-testid="unit-token"]', {
        timeout: 15000,
      });
      await expect(parisArrow).toBeVisible();
      await expect(londonArrow).toBeVisible();
      await recorder.recordStep(page, '07_sandbox_reopened_orders_kept');

      // 7. Step forward, then rewind back to Spring 1901 with Edit from here: orders are restored
      await page.getByTestId('btn-adjudicate-phase').click();
      await expect(page.getByTestId('sandbox-header')).toContainText(
        'Fall 1901 Movement',
      );
      await page.getByTestId('turn-history-prev').click();
      await expect(page.getByTestId('history-lock-bar')).toContainText(
        'Spring 1901 Movement',
      );
      await expect(page.getByTestId('btn-edit-from-here')).toBeVisible();
      await recorder.recordStep(page, '07b_saved_sandbox_edit_from_here');
      await page.getByTestId('btn-edit-from-here').click();
      await expect(page.getByTestId('sandbox-header')).toContainText(
        'Spring 1901 Movement',
      );
      await expect(parisArrow).toBeVisible();
      await expect(londonArrow).toBeVisible();

      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    }
  });

  test('rewinds stepped hypothetical turns with Edit from here and resets to live on desktop and phone', async ({
    page,
    browser,
  }) => {
    const recorder = new ScenarioRecorder('sandbox_isolation');
    recorder.attachListeners(page);
    let phonePage: import('@playwright/test').Page | null = null;

    const host: Player = {
      id: `local_hyp_host_${Date.now().toString(36)}`,
      email: 'hyphost@slop.eu',
      name: 'HypHost',
      power: 'FRANCE',
    };
    const guest: Player = {
      id: `local_hyp_guest_${Date.now().toString(36)}`,
      email: 'hypguest@slop.eu',
      name: 'HypGuest',
      power: 'GERMANY',
    };

    try {
      const gameId = await createMatch(
        `Hypothetical Rewind ${Date.now().toString(36)}`,
        host,
        [guest],
      );
      // Advance 1 real turn so Match History has Spring 1901 Movement and live is Fall 1901 Movement.
      await api(host, `/api/finalize?game_id=${gameId}`, {
        power: 'FRANCE',
        force: true,
      });
      await api(guest, `/api/finalize?game_id=${gameId}`, {
        power: 'GERMANY',
        force: true,
      });

      await openMatch(page, host, gameId);
      await page.getByTestId('btn-toggle-sandbox').click();
      await expect(page.getByTestId('hypothetical-header')).toContainText(
        'Fall 1901 Movement',
      );

      // Plot a hypothetical move on Fall 1901 Movement, then step 2 turns forward.
      const unitList = page.getByTestId('hypothetical-units-list');
      const parisCard = unitList.locator(
        '[data-testid="unit-macro-card"][data-unit-id="FRA_A_PAR"]',
      );
      await parisCard.locator('[data-testid="btn-order-type-MOVE"]').click();
      await parisCard.locator('[data-testid="select-order-target"]').click();
      await parisCard.getByRole('option', { name: 'Burgundy' }).click();
      const burArrow = page.locator(
        '[data-testid="order-arrow"][data-order-unit="FRA_A_PAR"][data-order-target="BUR"]',
      );
      await expect(burArrow).toBeVisible();

      await page.getByTestId('btn-adjudicate-phase').click();
      await expect(page.getByTestId('hypothetical-header')).toContainText(
        'Spring 1902 Movement',
      );
      await page.getByTestId('btn-adjudicate-phase').click();
      await expect(page.getByTestId('hypothetical-header')).toContainText(
        'Fall 1902 Movement',
      );

      // Step back to real Match History (Spring 1901 Movement): Edit from here must NOT appear.
      const prevBtn = page.getByTestId('turn-history-prev');
      const nextBtn = page.getByTestId('turn-history-next');
      await prevBtn.click();
      await prevBtn.click();
      await prevBtn.click();
      await expect(page.getByTestId('history-lock-bar')).toContainText(
        'Spring 1901 Movement',
      );
      await expect(page.getByTestId('btn-edit-from-here')).toHaveCount(0);

      // Step forward to hypothetical Fall 1901 Movement: Edit from here appears.
      await nextBtn.click();
      await expect(page.getByTestId('history-lock-bar')).toContainText(
        'Fall 1901 Movement',
      );
      await expect(page.getByTestId('btn-edit-from-here')).toBeVisible();
      await recorder.recordStep(
        page,
        '08_hypothetical_past_turn_edit_from_here',
      );

      // Click Edit from here: restores Fall 1901 Movement with FRA_A_PAR -> BUR and drops later turns.
      await page.getByTestId('btn-edit-from-here').click();
      await expect(page.getByTestId('hypothetical-header')).toContainText(
        'Fall 1901 Movement',
      );
      await expect(burArrow).toBeVisible();
      await recorder.recordStep(page, '09_hypothetical_rewound_to_fall_1901');

      // Click Reset in HypotheticalSidebar header: clears hypothetical moves back to live turn.
      await page.getByTestId('btn-reset-sandbox').click();
      await expect(page.getByTestId('hypothetical-header')).toContainText(
        'Fall 1901 Movement',
      );
      await expect(burArrow).toHaveCount(0);
      await recorder.recordStep(page, '10_hypothetical_reset_to_live');

      await page.getByTestId('hypothetical-exit-btn').click();
      await expect(page.getByTestId('hypothetical-header')).toHaveCount(0);

      // Phone (390x844): verify Edit from here in HistoryTurnPanel sheet and Reset in HypotheticalSidebar sheet.
      phonePage = await openMatchIn(browser, host, gameId, true);
      recorder.attachListeners(phonePage);
      await phonePage.getByTestId('btn-toggle-sandbox').click();
      await expect(phonePage.getByTestId('btn-adjudicate-phase')).toBeVisible();
      await phonePage.getByTestId('btn-adjudicate-phase').click();
      await expect(phonePage.getByTestId('turn-history-select')).toContainText(
        'Spring 1902',
      );

      await phonePage.getByTestId('turn-history-prev').click();
      await expect(phonePage.getByTestId('btn-edit-from-here')).toBeVisible();
      await recorder.recordStep(
        phonePage,
        '11_phone_hypothetical_edit_from_here',
      );

      await phonePage.getByTestId('btn-edit-from-here').click();
      await expect(phonePage.getByTestId('btn-reset-sandbox')).toBeVisible();
      await recorder.recordStep(phonePage, '12_phone_hypothetical_reset_btn');

      await phonePage.getByTestId('btn-reset-sandbox').click();
      await expect(phonePage.getByTestId('turn-history-select')).toContainText(
        'Fall 1901',
      );

      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    } finally {
      if (phonePage) await phonePage.context().close();
    }
  });
});
