// @scenario legal
// @description The Privacy Policy (/privacy) and Terms of Service (/terms): both linked from the lobby footer, the guest landing's sign-in note, the sign-in modal and the account menu (new tabs from the modal and the menu); each read on desktop (Privacy down to who processes data, Terms down to the copyright takedown section), left for the lobby and reopened with Back, then read on the phone layout.
// @alias privacy
// @alias terms
import { expect, type Page, test } from './fixtures';
import { ScenarioRecorder } from './helpers';
import { type Player, signInAs } from './match';

const MEMBER: Player = {
  id: '00000000-0000-4000-8000-000000000051',
  email: 'legal-reader@example.test',
  name: 'Legal Reader',
  power: 'FRANCE',
};

const PAGES = [
  {
    key: 'privacy',
    path: '/privacy',
    pageId: 'privacy-policy-page',
    heading: 'Privacy Policy',
    landingLink: 'Privacy Policy',
  },
  {
    key: 'terms',
    path: '/terms',
    pageId: 'terms-page',
    heading: 'Terms of Service',
    landingLink: 'Terms',
  },
] as const;

/** Every legal link in one place points at its page, opening a new tab where `newTab`. */
async function expectLinks(
  page: Page,
  testId: (key: string) => string,
  newTab = false,
) {
  for (const { key, path } of PAGES) {
    const link = page.getByTestId(testId(key));
    await expect(link).toHaveAttribute('href', path);
    if (newTab) await expect(link).toHaveAttribute('target', '_blank');
  }
}

/** Scrolls the Privacy Policy's processor list into view and checks Resend's entry. */
async function showProcessors(page: Page) {
  await page
    .getByRole('heading', { level: 2, name: 'Who processes your data' })
    .scrollIntoViewIfNeeded();
  const resend = page.getByRole('listitem').filter({ hasText: 'Resend' });
  await expect(resend).toContainText('sign-in links');
  await expect(resend).toContainText('turn emails');
}

test.describe('Scenario: Legal pages', () => {
  test('both pages are linked from the lobby, sign-in and the account menu, and read on desktop and phone', async ({
    page,
    browser,
  }) => {
    const recorder = new ScenarioRecorder('legal');
    recorder.attachListeners(page);

    try {
      // 1. The lobby footer links both (Google's OAuth check wants the policy on the home page).
      await page.goto('/');
      await page.getByTestId('lobby-footer-privacy').scrollIntoViewIfNeeded();
      await expectLinks(page, (key) => `lobby-footer-${key}`);
      await recorder.recordStep(page, 'lobby_footer_links');

      // 2. The guest landing's sign-in note links both, and so does the sign-in modal that
      //    "Sign in to create" opens on the new game page (in new tabs).
      await page.evaluate(() => window.scrollTo(0, 0));
      const landing = page.getByTestId('guest-landing');
      for (const { path, landingLink } of PAGES) {
        await expect(
          landing.getByRole('link', { name: landingLink }),
        ).toHaveAttribute('href', path);
      }
      await recorder.recordStep(page, 'landing_sign_in_note_links');
      await page.goto('/new');
      await page.getByTestId('new-game-create').click();
      await expect(page.getByTestId('auth-privacy-link')).toBeVisible();
      await expectLinks(page, (key) => `auth-${key}-link`, true);
      await recorder.recordStep(page, 'sign_in_modal_links');

      // 3. Signed in, the account menu links both in new tabs.
      const member = await browser.newContext();
      const memberPage = await member.newPage();
      recorder.attachListeners(memberPage);
      await signInAs(memberPage, MEMBER);
      await memberPage.goto('/');
      await memberPage.getByTestId('account-menu-trigger').first().click();
      await expectLinks(memberPage, (key) => `account-menu-${key}`, true);
      await recorder.recordStep(memberPage, 'account_menu_links');

      // 4. Each footer link opens its page on desktop; its own Back to lobby button leaves,
      //    and the browser's Back returns to it.
      for (const { key, path, pageId, heading } of PAGES) {
        await page.goto('/');
        await page.getByTestId(`lobby-footer-${key}`).click();
        await expect(page).toHaveURL(new RegExp(`${path}$`));
        await expect(page.getByTestId(pageId)).toBeVisible();
        await expect(
          page.getByRole('heading', { level: 1, name: heading }),
        ).toBeVisible();
        await recorder.recordStep(page, `desktop_${key}_top`);

        if (key === 'privacy') {
          // Resend is named for sign-in emails (Supabase Auth SMTP) as well as turn emails.
          await showProcessors(page);
          await recorder.recordStep(page, 'desktop_privacy_processors');
        }

        if (key === 'terms') {
          // With no agent registered, copyright notices go to the contact address.
          await page
            .getByRole('heading', {
              level: 2,
              name: 'Copyright and takedown notices',
            })
            .scrollIntoViewIfNeeded();
          await expect(page.getByTestId('dmca-agent-pending')).toBeVisible();
          await recorder.recordStep(page, 'desktop_terms_copyright');
        }

        await page.getByTestId(`${key}-back-lobby-btn`).click();
        await expect(page).toHaveURL(/\/$/);
        await page.goBack();
        await expect(page.getByTestId(pageId)).toBeVisible();
      }

      // 5. Phone: the footer carries both links, and on each page the compact top bar
      //    carries the way back instead of the page's own button.
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      });
      const phone = await context.newPage();
      recorder.attachListeners(phone);
      await phone.goto('/');
      await phone.getByTestId('lobby-footer-privacy').scrollIntoViewIfNeeded();
      await expect(phone.getByTestId('lobby-footer-terms')).toBeVisible();
      await recorder.recordStep(phone, 'phone_lobby_footer');
      for (const { key, path, pageId, heading } of PAGES) {
        await phone.goto(path);
        await expect(phone.getByTestId(pageId)).toBeVisible();
        await expect(phone.getByTestId('compact-back-lobby-btn')).toBeVisible();
        await expect(phone.getByTestId(`${key}-back-lobby-btn`)).toBeHidden();
        if (key === 'terms') {
          await expect(phone.getByTestId('compact-brand')).toHaveText(heading);
        }
        await recorder.recordStep(phone, `phone_${key}_top`);
        if (key === 'privacy') {
          await showProcessors(phone);
          await recorder.recordStep(phone, 'phone_privacy_processors');
        }
      }
      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    }
  });
});
