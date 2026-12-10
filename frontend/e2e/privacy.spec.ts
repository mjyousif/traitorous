// @scenario privacy
// @description The privacy policy (/privacy): linked from the lobby footer, and in a new tab from the sign-in modal and the account menu, read on desktop, left for the lobby and reopened with Back, then read on the phone layout.
import { expect, test } from '@playwright/test';
import { ScenarioRecorder } from './helpers';
import { type Player, signInAs } from './match';

const MEMBER: Player = {
  id: '00000000-0000-4000-8000-000000000051',
  email: 'privacy-reader@example.test',
  name: 'Privacy Reader',
  power: 'FRANCE',
};

test.describe('Scenario: Privacy policy page', () => {
  test('is linked from the lobby footer, sign-in and the account menu, and reads on desktop and phone', async ({
    page,
    browser,
  }) => {
    const recorder = new ScenarioRecorder('privacy');
    recorder.attachListeners(page);

    try {
      // 1. The lobby footer links the policy (Google's OAuth check wants it on the home page).
      await page.goto('/');
      const footerLink = page.getByTestId('lobby-footer-privacy');
      await footerLink.scrollIntoViewIfNeeded();
      await expect(footerLink).toHaveAttribute('href', '/privacy');
      await recorder.recordStep(page, 'lobby_footer_link');

      // 2. The guest landing's sign-in note links it, and so does the sign-in modal that
      //    "Sign in to create" opens on the new game page (a new tab).
      await page.evaluate(() => window.scrollTo(0, 0));
      const landingLink = page
        .getByTestId('guest-landing')
        .getByRole('link', { name: 'Privacy Policy' });
      await expect(landingLink).toHaveAttribute('href', '/privacy');
      await recorder.recordStep(page, 'landing_sign_in_note_link');
      await page.goto('/new');
      await page.getByTestId('new-game-create').click();
      const authLink = page.getByTestId('auth-privacy-link');
      await expect(authLink).toBeVisible();
      await expect(authLink).toHaveAttribute('href', '/privacy');
      await expect(authLink).toHaveAttribute('target', '_blank');
      await recorder.recordStep(page, 'sign_in_modal_link');

      // 2b. Signed in, the account menu links it in a new tab.
      const member = await browser.newContext();
      const memberPage = await member.newPage();
      recorder.attachListeners(memberPage);
      await signInAs(memberPage, MEMBER);
      await memberPage.goto('/');
      await memberPage.getByTestId('account-menu-trigger').first().click();
      const menuLink = memberPage.getByTestId('account-menu-privacy');
      await expect(menuLink).toHaveAttribute('href', '/privacy');
      await expect(menuLink).toHaveAttribute('target', '_blank');
      await recorder.recordStep(memberPage, 'account_menu_link');
      await member.close();

      // 3. The footer link opens the page itself on desktop.
      await page.goto('/');
      await page.getByTestId('lobby-footer-privacy').click();
      await expect(page).toHaveURL(/\/privacy$/);
      await expect(page.getByTestId('privacy-policy-page')).toBeVisible();
      await expect(
        page.getByRole('heading', { level: 1, name: 'Privacy Policy' }),
      ).toBeVisible();
      await recorder.recordStep(page, 'desktop_privacy_top');

      // 4. Back to the lobby, then Back in the browser returns to /privacy.
      await page.getByTestId('privacy-back-lobby-btn').click();
      await expect(page).toHaveURL(/\/$/);
      await page.goBack();
      await expect(page.getByTestId('privacy-policy-page')).toBeVisible();

      // 5. Phone: the compact top bar carries the way back.
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      });
      const phone = await context.newPage();
      recorder.attachListeners(phone);
      await phone.goto('/');
      const phoneFooterLink = phone.getByTestId('lobby-footer-privacy');
      await phoneFooterLink.scrollIntoViewIfNeeded();
      await expect(phoneFooterLink).toBeVisible();
      await recorder.recordStep(phone, 'phone_lobby_footer');
      await phone.goto('/privacy');
      await expect(phone.getByTestId('privacy-policy-page')).toBeVisible();
      await expect(phone.getByTestId('compact-back-lobby-btn')).toBeVisible();
      await expect(phone.getByTestId('privacy-back-lobby-btn')).toBeHidden();
      await recorder.recordStep(phone, 'phone_privacy_top');
      await phone.close();
      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    }
  });
});
