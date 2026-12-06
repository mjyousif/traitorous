// @scenario privacy
// @description The privacy policy (/privacy): linked in a new tab from the sign-in modal and the account menu, read on desktop, left for the lobby and reopened with Back, then read on the phone layout.
import { expect, test } from '@playwright/test';
import { ScenarioRecorder } from './helpers';

test.describe('Scenario: Privacy policy page', () => {
  test('is linked from sign-in and the account menu, and reads on desktop and phone', async ({
    page,
    browser,
  }) => {
    const recorder = new ScenarioRecorder('privacy');
    recorder.attachListeners(page);

    try {
      // 1. The sign-in modal links the policy in a new tab.
      await page.goto('/');
      await page.getByTestId('account-menu-trigger').first().click();
      const menuLink = page.getByTestId('account-menu-privacy');
      await expect(menuLink).toHaveAttribute('href', '/privacy');
      await expect(menuLink).toHaveAttribute('target', '_blank');
      await recorder.recordStep(page, '01_account_menu_link');
      await page.getByTestId('account-menu-signin').click();
      const authLink = page.getByTestId('auth-privacy-link');
      await expect(authLink).toBeVisible();
      await expect(authLink).toHaveAttribute('href', '/privacy');
      await expect(authLink).toHaveAttribute('target', '_blank');
      await recorder.recordStep(page, '02_sign_in_modal_link');

      // 2. The page itself on desktop.
      await page.goto('/privacy');
      await expect(page.getByTestId('privacy-policy-page')).toBeVisible();
      await expect(
        page.getByRole('heading', { level: 1, name: 'Privacy Policy' }),
      ).toBeVisible();
      await recorder.recordStep(page, '03_desktop_privacy_top');

      // 3. Back to the lobby, then Back in the browser returns to /privacy.
      await page.getByTestId('privacy-back-lobby-btn').click();
      await expect(page).toHaveURL(/\/$/);
      await page.goBack();
      await expect(page.getByTestId('privacy-policy-page')).toBeVisible();

      // 4. Phone: the compact top bar carries the way back.
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      });
      const phone = await context.newPage();
      recorder.attachListeners(phone);
      await phone.goto('/privacy');
      await expect(phone.getByTestId('privacy-policy-page')).toBeVisible();
      await expect(phone.getByTestId('compact-back-lobby-btn')).toBeVisible();
      await expect(phone.getByTestId('privacy-back-lobby-btn')).toBeHidden();
      await recorder.recordStep(phone, '04_phone_privacy_top');
      await phone.close();
      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    }
  });
});
