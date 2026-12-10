// @scenario terms
// @description The Terms of Service (/terms): linked from the lobby footer, from the sign-in modal ("By signing in you agree to...") and the account menu in a new tab, read on desktop down to the copyright takedown section, left for the lobby and reopened with Back, then read on the phone layout.
import { expect, test } from '@playwright/test';
import { ScenarioRecorder } from './helpers';
import { type Player, signInAs } from './match';

const MEMBER: Player = {
  id: '00000000-0000-4000-8000-000000000052',
  email: 'terms-reader@example.test',
  name: 'Terms Reader',
  power: 'FRANCE',
};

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

      // 2. The guest landing's sign-in note links it, and so does the sign-in modal that
      //    "Sign in to create" opens on the new game page (a new tab).
      await page.evaluate(() => window.scrollTo(0, 0));
      const landingLink = page
        .getByTestId('guest-landing')
        .getByRole('link', { name: 'Terms' });
      await expect(landingLink).toHaveAttribute('href', '/terms');
      await recorder.recordStep(page, 'landing_sign_in_note_link');
      await page.goto('/new');
      await page.getByTestId('new-game-create').click();
      const authLink = page.getByTestId('auth-terms-link');
      await expect(authLink).toBeVisible();
      await expect(authLink).toHaveAttribute('href', '/terms');
      await expect(authLink).toHaveAttribute('target', '_blank');
      await recorder.recordStep(page, 'sign_in_modal_link');

      // 2b. Signed in, the account menu links it in a new tab.
      const member = await browser.newContext();
      const memberPage = await member.newPage();
      recorder.attachListeners(memberPage);
      await signInAs(memberPage, MEMBER);
      await memberPage.goto('/');
      await memberPage.getByTestId('account-menu-trigger').first().click();
      const menuLink = memberPage.getByTestId('account-menu-terms');
      await expect(menuLink).toHaveAttribute('href', '/terms');
      await expect(menuLink).toHaveAttribute('target', '_blank');
      await recorder.recordStep(memberPage, 'account_menu_link');
      await member.close();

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
