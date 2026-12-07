// @scenario terms
// @description The Terms of Service (/terms): linked from the lobby footer, from the sign-in modal ("By signing in you agree to...") and the account menu in a new tab, read on desktop down to the copyright takedown section, left for the lobby and reopened with Back, then read on the phone layout.
import { expect, test } from '@playwright/test';
import { ScenarioRecorder } from './helpers';

test.describe('Scenario: Terms of Service page', () => {
  test('is linked from the lobby footer, sign-in and the account menu, and reads on desktop and phone', async ({
    page,
    browser,
  }) => {
    const recorder = new ScenarioRecorder('terms');
    recorder.attachListeners(page);

    try {
      // 1. The lobby footer links the terms beside the privacy policy.
      await page.goto('/');
      const footerLink = page.getByTestId('lobby-footer-terms');
      await footerLink.scrollIntoViewIfNeeded();
      await expect(footerLink).toHaveAttribute('href', '/terms');
      await recorder.recordStep(page, 'lobby_footer_link');

      // 2. The account menu and the sign-in modal link them in a new tab.
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.getByTestId('account-menu-trigger').first().click();
      const menuLink = page.getByTestId('account-menu-terms');
      await expect(menuLink).toHaveAttribute('href', '/terms');
      await expect(menuLink).toHaveAttribute('target', '_blank');
      await recorder.recordStep(page, 'account_menu_link');
      await page.getByTestId('account-menu-signin').click();
      const authLink = page.getByTestId('auth-terms-link');
      await expect(authLink).toBeVisible();
      await expect(authLink).toHaveAttribute('href', '/terms');
      await expect(authLink).toHaveAttribute('target', '_blank');
      await recorder.recordStep(page, 'sign_in_modal_link');

      // 3. The footer link opens the page itself on desktop.
      await page.goto('/');
      await page.getByTestId('lobby-footer-terms').click();
      await expect(page).toHaveURL(/\/terms$/);
      await expect(page.getByTestId('terms-page')).toBeVisible();
      await expect(
        page.getByRole('heading', { level: 1, name: 'Terms of Service' }),
      ).toBeVisible();
      await recorder.recordStep(page, 'desktop_terms_top');

      // 4. The copyright section: with no agent registered, notices go to the contact address.
      const copyright = page.getByRole('heading', {
        level: 2,
        name: 'Copyright and takedown notices',
      });
      await copyright.scrollIntoViewIfNeeded();
      await expect(page.getByTestId('dmca-agent-pending')).toBeVisible();
      await recorder.recordStep(page, 'desktop_terms_copyright');

      // 5. Back to the lobby, then Back in the browser returns to /terms.
      await page.getByTestId('terms-back-lobby-btn').click();
      await expect(page).toHaveURL(/\/$/);
      await page.goBack();
      await expect(page.getByTestId('terms-page')).toBeVisible();

      // 6. Phone: the compact top bar carries the way back.
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      });
      const phone = await context.newPage();
      recorder.attachListeners(phone);
      await phone.goto('/');
      const phoneFooterLink = phone.getByTestId('lobby-footer-terms');
      await phoneFooterLink.scrollIntoViewIfNeeded();
      await expect(phoneFooterLink).toBeVisible();
      await recorder.recordStep(phone, 'phone_lobby_footer');
      await phone.goto('/terms');
      await expect(phone.getByTestId('terms-page')).toBeVisible();
      await expect(phone.getByTestId('compact-back-lobby-btn')).toBeVisible();
      await expect(phone.getByTestId('terms-back-lobby-btn')).toBeHidden();
      await expect(phone.getByTestId('compact-brand')).toHaveText(
        'Terms of Service',
      );
      await recorder.recordStep(phone, 'phone_terms_top');
      await phone.close();
      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    }
  });
});
