// @scenario sandbox
// @order 2
// @description Lobby dialogs, the new game page's sign-up prompt, the one on New sandbox, then a Saved Sandbox: every nation ordered from one list, and the orders kept when it is reopened from the lobby.
import { expect, test } from '@playwright/test';
import { ScenarioRecorder, seedScenario } from './helpers';

test.describe('Scenario 02: Saved Sandbox from the lobby', () => {
  test('signs in from New sandbox, orders every nation from one list, and keeps the orders when reopened', async ({
    page,
  }) => {
    const recorder = new ScenarioRecorder('sandbox_isolation');
    recorder.attachListeners(page);

    try {
      // 1. Seed fresh standard board (a new sandbox copies the shared board)
      await seedScenario('standard_1901', 'proto_1901', 'FRANCE');

      // 2. Start at Lobby view
      await page.goto('/');
      const newSandboxBtn = page.locator('[data-testid="btn-new-sandbox"]');
      await expect(newSandboxBtn).toBeVisible({ timeout: 15000 });
      await recorder.recordStep(page, '01_lobby_screen');

      // 2a. Join opens as /join from the Join Game button
      await page.getByTestId('btn-join-game').click();
      const joinPanel = page.getByTestId('join-tab-panel');
      await expect(joinPanel).toBeVisible();
      await page.getByTestId('join-mode-private').click();
      await expect(page.getByTestId('join-with-code-card')).toBeVisible();
      await recorder.recordStep(page, '01a_join_with_code_dialog');
      await page.getByTestId('lobby-tab-games').click();
      await expect(joinPanel).toHaveCount(0);

      // 2b. Host Game opens the new game page; Create while signed out asks for an account,
      // on Create Account, and leaves the settings as they were.
      await page.getByTestId('btn-host-game').click();
      await expect(page).toHaveURL(/\/new$/);
      const newGame = page.getByTestId('new-game-page');
      await expect(newGame).toBeVisible();
      await newGame.getByRole('button', { name: 'Germany' }).click();
      await expect(
        newGame.getByRole('button', { name: 'Germany' }),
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
        newGame.getByRole('button', { name: 'Germany' }),
      ).toHaveAttribute('aria-pressed', 'true');
      await page.getByTestId('new-game-back').click();
      await expect(newSandboxBtn).toBeVisible();

      // 3. New sandbox while signed out asks for an account too, on Create Account
      await newSandboxBtn.click();
      const authModal = page.getByRole('dialog', {
        name: 'Diplomatic Credentials',
      });
      await expect(authModal).toBeVisible();
      await expect(authModal).toContainText('Saved Sandbox');
      await expect(
        authModal.locator('[data-testid^="auth-tab-"][data-active="true"]'),
      ).toHaveText('Create Account');
      await recorder.recordStep(page, '02_new_sandbox_prompts_signup');

      // 4. Switch to Sign In and authenticate via dev credentials
      await authModal
        .getByRole('tab', { name: 'Sign In', exact: true })
        .click();
      await page.fill('#auth-email', 'tactician@slop.eu');
      await page.fill('#auth-password', 'password123');
      await page
        .getByRole('button', { name: 'Sign In to Chancellery' })
        .click();
      await expect(authModal).toHaveCount(0);

      // Dismiss onboarding public-username prompt if shown after sign-in
      const closeAccountModal = page.getByRole('button', {
        name: 'Close account modal',
      });
      try {
        await closeAccountModal.waitFor({ state: 'visible', timeout: 2000 });
        await closeAccountModal.click();
        await expect(closeAccountModal).toHaveCount(0);
      } catch {
        // Onboarding username modal only opens when username setup is pending.
      }

      // 5. New sandbox again, signed in: name it, and it opens as a Saved Sandbox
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

      // 6. One list holds every nation: order France's A PAR -> BUR and England's F LON -> NTH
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

      // 7. Back to the lobby, then reopen the sandbox: both orders were saved with it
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
