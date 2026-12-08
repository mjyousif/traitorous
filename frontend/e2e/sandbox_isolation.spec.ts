// @scenario sandbox
// @order 2
// @description The guest landing page, the new game page's sign-up prompt, the signed-in lobby's dialogs, then a Saved Sandbox: every nation ordered from one list, and the orders kept when it is reopened from the lobby.
import { expect, test } from '@playwright/test';
import { ScenarioRecorder } from './helpers';
import { type Player, signInAs } from './match';

/** A new player each run, so the lobby shows only the sandbox this spec makes. */
const TACTICIAN: Player = {
  id: `local_tactician_${Date.now().toString(36)}`,
  email: 'tactician@slop.eu',
  name: 'Tactician',
  power: 'FRANCE',
};

test.describe('Scenario 02: Saved Sandbox from the lobby', () => {
  test('prompts a guest to sign up, orders every nation of a new sandbox from one list, and keeps the orders when reopened', async ({
    page,
  }) => {
    const recorder = new ScenarioRecorder('sandbox_isolation');
    recorder.attachListeners(page);

    try {
      // 1. Signed out, the lobby is the guest landing page: sign in, or watch a match
      await page.goto('/');
      await expect(page.getByTestId('guest-landing')).toBeVisible({
        timeout: 15000,
      });
      await recorder.recordStep(page, '01_guest_landing');

      // 2. The new game page: Create while signed out asks for an account, on Create Account,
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

      // 3. Signed in, the lobby offers New sandbox, Join with code and Host game
      await signInAs(page, TACTICIAN);
      await page.goto('/');
      const newSandboxBtn = page.locator('[data-testid="btn-new-sandbox"]');
      await expect(newSandboxBtn).toBeVisible({ timeout: 15000 });
      await recorder.recordStep(page, '02_signed_in_lobby');

      await page.getByRole('button', { name: 'Join with code' }).click();
      const joinDialog = page.getByRole('dialog', { name: 'Join with code' });
      await expect(joinDialog).toBeVisible();
      await recorder.recordStep(page, '02a_join_with_code_dialog');
      await page.keyboard.press('Escape');
      await expect(joinDialog).toHaveCount(0);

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
        'Saved sandbox',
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

      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    }
  });
});
