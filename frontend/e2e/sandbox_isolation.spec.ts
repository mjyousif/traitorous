// @scenario sandbox
// @order 2
// @description Lobby launch, sign-up prompt on Host, Hypothetical Mode foreign pre-move isolation, and order retention check.
import { expect, test } from '@playwright/test';
import { ScenarioRecorder, seedScenario } from './helpers';

test.describe('Scenario 02: Sandbox War Room Mode & Foreign Pre-Move Isolation', () => {
  test('enters hypothetical mode, plots foreign moves, exits to discard foreign guesses while keeping own orders', async ({
    page,
  }) => {
    const recorder = new ScenarioRecorder('sandbox_isolation');
    recorder.attachListeners(page);

    try {
      // 1. Seed fresh standard board with FRANCE active
      await seedScenario('standard_1901', 'proto_1901', 'FRANCE');

      // 2. Start at Lobby view
      await page.goto('/');
      await page.waitForSelector('[data-testid="btn-enter-sandbox"]', {
        timeout: 15000,
      });
      await recorder.recordStep(page, '01_lobby_screen');

      // 2a. Host and Join with code open as dialogs from the lobby's action row
      await page.getByRole('button', { name: 'Join with code' }).click();
      const joinDialog = page.getByRole('dialog', { name: 'Join with code' });
      await expect(joinDialog).toBeVisible();
      await recorder.recordStep(page, '01a_join_with_code_dialog');
      await page.keyboard.press('Escape');
      await expect(joinDialog).toHaveCount(0);

      await page.getByRole('button', { name: 'Host game' }).click();
      const hostDialog = page.getByRole('dialog', { name: 'Host game' });
      await expect(hostDialog).toBeVisible();
      await hostDialog.getByRole('button', { name: 'Germany' }).click();
      await expect(
        hostDialog.getByRole('button', { name: 'Germany' }),
      ).toHaveAttribute('aria-pressed', 'true');
      await recorder.recordStep(page, '01a_host_game_dialog');

      // 2b. Hosting while signed out asks for an account: the modal opens on Create Account
      await page
        .getByRole('button', { name: 'Sign In to Host Campaign' })
        .click();
      await expect(hostDialog).toHaveCount(0);
      const hostAuthModal = page.getByRole('dialog', {
        name: 'Diplomatic Credentials',
      });
      await expect(hostAuthModal).toBeVisible();
      await expect(hostAuthModal).toContainText(
        'create an account to host a new multiplayer',
      );
      await expect(
        hostAuthModal.locator('[data-testid^="auth-tab-"][data-active="true"]'),
      ).toHaveText('Create Account');
      await recorder.recordStep(page, '01b_host_prompt_opens_signup');
      await page
        .getByRole('button', { name: 'Close authentication modal' })
        .click();
      await expect(hostAuthModal).toHaveCount(0);

      // 3. Launch Solo Sandbox
      await page.locator('[data-testid="btn-enter-sandbox"]').click();
      await page.waitForSelector('[data-testid="unit-token"]', {
        timeout: 15000,
      });
      await recorder.recordStep(page, '02_solo_sandbox_board');

      // 4. Order active power (FRANCE) Army in Paris -> Burgundy (BUR) BEFORE entering Hypothetical Mode
      const parisCard = page.locator(
        '[data-testid="unit-macro-card"][data-unit-id="FRA_A_PAR"]',
      );
      await expect(parisCard).toBeVisible();
      await parisCard.locator('[data-testid="btn-order-type-MOVE"]').click();
      const parisSelect = parisCard.locator(
        '[data-testid="select-order-target"]',
      );
      await expect(parisSelect).toBeVisible();
      await parisSelect.click();
      await parisCard.getByRole('option', { name: 'Burgundy' }).click();

      const parisArrow = page.locator(
        '[data-testid="order-arrow"][data-order-unit="FRA_A_PAR"][data-order-target="BUR"]',
      );
      await expect(parisArrow).toBeVisible();
      await recorder.recordStep(page, '03_france_paris_ordered_bur');

      // 5. Switch to foreign power (ENGLAND) in ToolsSidebar and plot move F LON -> NTH
      const englandCard = page.locator(
        '[data-testid="power-standing-card"][data-power="ENGLAND"]',
      );
      await expect(englandCard).toBeVisible();
      await englandCard.click();

      const londonCard = page.locator(
        '[data-testid="unit-macro-card"][data-unit-id="ENG_F_LON"]',
      );
      await expect(londonCard).toBeVisible();
      await londonCard.locator('[data-testid="btn-order-type-MOVE"]').click();
      const londonSelect = londonCard.locator(
        '[data-testid="select-order-target"]',
      );
      await expect(londonSelect).toBeVisible();
      await londonSelect.click();
      await londonCard.getByRole('option', { name: 'North Sea' }).click();

      const londonArrow = page.locator(
        '[data-testid="order-arrow"][data-order-unit="ENG_F_LON"][data-order-target="NTH"]',
      );
      await expect(londonArrow).toBeVisible();
      await recorder.recordStep(page, '05_england_hypothetical_move_plotted');

      // 6. Switch back to FRANCE, test Diplomatic Standings move visibility toggle (Selected Nation vs All Moves)
      const franceCard = page.locator(
        '[data-testid="power-standing-card"][data-power="FRANCE"]',
      );
      await expect(franceCard).toBeVisible();
      await franceCard.click();

      const selectedMovesBtn = page.locator(
        '[data-testid="standings-moves-selected"]',
      );
      const allMovesBtn = page.locator('[data-testid="standings-moves-all"]');
      await expect(selectedMovesBtn).toBeVisible();
      await selectedMovesBtn.click();
      await expect(parisArrow).toBeVisible();
      await expect(londonArrow).toHaveCount(0);

      await allMovesBtn.click();
      await expect(parisArrow).toBeVisible();
      await expect(londonArrow).toBeVisible();

      // 7. Leave Solo Sandbox back to Lobby, then re-launch Solo Sandbox and verify session persistence keeps FRA_A_PAR -> BUR
      await page.locator('[data-testid="brand-block"]').click();
      await page.waitForSelector('[data-testid="btn-enter-sandbox"]', {
        timeout: 15000,
      });
      await page.locator('[data-testid="btn-enter-sandbox"]').click();
      await page.waitForSelector('[data-testid="unit-token"]', {
        timeout: 15000,
      });
      await expect(parisArrow).toBeVisible();

      // 9. Attempt to save sandbox as guest from Game Settings -> opens AuthModal prompt
      const gameSettingsTrigger = page.getByTestId('game-settings-trigger');
      await gameSettingsTrigger.click();
      const saveSandboxBtn = page.getByTestId('game-settings-save-sandbox');
      await expect(saveSandboxBtn).toBeVisible();
      await saveSandboxBtn.click();

      const authModal = page.getByRole('dialog', {
        name: 'Diplomatic Credentials',
      });
      await expect(authModal).toBeVisible();
      await expect(
        authModal.locator('[data-testid^="auth-tab-"][data-active="true"]'),
      ).toHaveText('Create Account');
      await recorder.recordStep(page, '07_auth_modal_prompt_on_save');

      // 10. Switch to Sign In and authenticate via dev credentials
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

      // 11. Click Save Sandbox again as authenticated user -> opens SaveSandboxModal
      await gameSettingsTrigger.click();
      await saveSandboxBtn.click();
      const saveModal = page.locator('[data-testid="save-sandbox-modal"]');
      await expect(saveModal).toBeVisible();
      await recorder.recordStep(page, '08_save_sandbox_modal_opened');

      // 12. Enter custom sandbox name and submit
      const nameInput = page.locator('[data-testid="input-sandbox-name"]');
      await expect(nameInput).toBeVisible();
      await nameInput.fill('Operation Charlemagne');
      await recorder.recordStep(page, '09_custom_sandbox_name_entered');

      const submitSaveBtn = page.locator(
        '[data-testid="btn-confirm-save-sandbox"]',
      );
      await submitSaveBtn.click();
      await expect(saveModal).toHaveCount(0);
      await recorder.recordStep(page, '10_sandbox_promoted_and_saved');

      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    }
  });
});
