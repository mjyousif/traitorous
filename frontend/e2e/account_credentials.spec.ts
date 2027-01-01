// @scenario account_credentials
// @description Account Settings section nav, a generated username offered to a new player, a taken username refused and another accepted, collapsible portrait gallery, Notifications card (email off and on), Sign-in card (change password & email) and Sign-In dialog Forgot password? flow. Desktop and phone.
import { expect, type Page, test } from './fixtures';
import { ScenarioRecorder } from './helpers';

function demoPlayer(tag: string) {
  return {
    id: `local_creds_${tag}_${Date.now().toString(36)}`,
    email: `${tag}@diplomacy.test`,
    displayName: 'Metternich',
    isLocalDemo: true,
    needsUsernameSetup: false,
  };
}

async function openSettingsSignedIn(page: Page, tag: string) {
  const user = demoPlayer(tag);
  await page.context().addInitScript((stored) => {
    if (sessionStorage.getItem('e2e_signed_in')) return;
    sessionStorage.setItem('e2e_signed_in', '1');
    localStorage.setItem('traitorous_local_auth_user', JSON.stringify(stored));
  }, user);
  await page.goto('/settings');
  await expect(page.getByTestId('account-settings-page')).toBeVisible();
  return user;
}

/** A new player without a username is offered the generated one and may keep it. */
async function exerciseGeneratedUsername(
  page: Page,
  rec: ScenarioRecorder,
  prefix: string,
) {
  await page.context().addInitScript(
    (stored) => {
      if (sessionStorage.getItem('e2e_new_player')) return;
      sessionStorage.setItem('e2e_new_player', '1');
      localStorage.setItem(
        'traitorous_local_auth_user',
        JSON.stringify(stored),
      );
    },
    {
      ...demoPlayer(`${prefix}_new`),
      displayName: 'Envoy 4821',
      needsUsernameSetup: true,
    },
  );
  await page.goto('/');
  await expect(page.getByTestId('landing-public-username-input')).toHaveValue(
    'Envoy 4821',
  );
  await rec.recordStep(page, `${prefix}_generated_username_offered`);
  await page.getByTestId('landing-set-username-btn').click();
  await expect(page.getByTestId('landing-username-setup')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'My Games' })).toBeVisible();
  await rec.recordStep(page, `${prefix}_generated_username_kept`);
}

/** The dev server has no accounts table to hold names, so the refusal is stubbed. */
async function exerciseTakenUsername(
  page: Page,
  rec: ScenarioRecorder,
  prefix: string,
) {
  const profile = page.getByTestId('account-section-profile');
  const input = profile.locator('#account-handle');
  const taken = 'That username is already taken. Please choose another.';
  await page.route('**/api/account/profile', (route) =>
    route.fulfill({ status: 409, json: { detail: taken } }),
  );
  await input.fill('Talleyrand');
  await input.press('Enter');
  await expect(profile.getByRole('alert')).toHaveText(taken);
  await rec.recordStep(page, `${prefix}_username_taken`);
  await page.unroute('**/api/account/profile');

  await input.fill('Talleyrand II');
  await input.press('Enter');
  await expect(profile.getByRole('alert')).toHaveCount(0);
  await expect(
    page
      .getByTestId('account-settings-page')
      .getByText('Talleyrand II', { exact: true }),
  ).toBeVisible();
  await rec.recordStep(page, `${prefix}_username_changed`);
}

async function exerciseSectionNav(
  page: Page,
  rec: ScenarioRecorder,
  prefix: string,
) {
  await expect(page.getByTestId('account-section-nav')).toBeVisible();
  await expect(page.getByTestId('portrait-toggle')).toHaveText(
    'Change Portrait',
  );
  await rec.recordStep(page, `${prefix}_settings_top_nav`);

  await page.getByTestId('portrait-toggle').click();
  await expect(
    page.locator('[data-testid^="portrait-option-"]').first(),
  ).toBeVisible();
  await rec.recordStep(page, `${prefix}_portrait_gallery_open`);
  await page.getByTestId('portrait-toggle').click();
  await expect(page.locator('[data-testid^="portrait-option-"]')).toHaveCount(
    0,
  );
  await rec.recordStep(page, `${prefix}_portrait_gallery_closed`);

  await page.getByTestId('account-nav-account').click();
  await expect(page.getByTestId('account-section-account')).toBeInViewport();
  await rec.recordStep(page, `${prefix}_nav_jump_account`);

  await exerciseEmailCard(page, rec, prefix);
}

async function exerciseEmailCard(
  page: Page,
  rec: ScenarioRecorder,
  prefix: string,
) {
  await page.getByTestId('account-nav-notifications').click();
  const card = page.getByTestId('email-notifications-section');
  await expect(card).toBeInViewport();
  await expect(
    card.getByRole('heading', { name: 'Notifications' }),
  ).toBeVisible();
  const toggle = page.getByTestId('email-on-adjudication-toggle');
  await expect(toggle).toBeChecked();
  // The dev server has no Amazon SES credentials, so the card says no emails go out yet.
  await expect(page.getByTestId('email-delivery-off')).toBeVisible();
  await rec.recordStep(page, `${prefix}_email_card_on`);

  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect(toggle).toBeEnabled();
  await page.reload();
  await expect(
    page.getByTestId('email-on-adjudication-toggle'),
  ).not.toBeChecked();
  await page
    .getByTestId('email-notifications-section')
    .scrollIntoViewIfNeeded();
  await rec.recordStep(page, `${prefix}_email_card_off_after_reload`);

  await page.getByTestId('email-on-adjudication-toggle').click();
  await expect(page.getByTestId('email-on-adjudication-toggle')).toBeChecked();
  await rec.recordStep(page, `${prefix}_email_card_back_on`);
}

async function exerciseCredentialsFlow(
  page: Page,
  rec: ScenarioRecorder,
  prefix: string,
) {
  await exerciseTakenUsername(page, rec, prefix);
  await exerciseSectionNav(page, rec, prefix);
  const section = page.getByTestId('account-signin-section');
  await section.scrollIntoViewIfNeeded();
  await expect(section).toBeVisible();

  await page.locator('#settings-new-password').fill('newsecret123');
  await page.locator('#settings-confirm-password').fill('newsecret123');
  await page.getByTestId('settings-update-password-btn').click();
  await expect(
    section.getByRole('status').filter({ hasText: 'Password updated.' }),
  ).toBeVisible();

  await page.locator('#settings-new-email').fill(`${prefix}.new@diplomacy.eu`);
  await page.getByTestId('settings-change-email-btn').click();
  await expect(page.getByTestId('account-email')).toHaveText(
    `${prefix}.new@diplomacy.eu`,
  );
  await rec.recordStep(page, `${prefix}_settings_signin_card`);

  await page.getByRole('button', { name: 'Sign Out' }).click();
  await expect(page.getByRole('heading', { name: 'TRAITOROUS' })).toBeVisible();

  await page.getByTestId('landing-email-input').fill('Metternich');
  await page.getByTestId('landing-submit-btn').click();
  await page.getByTestId('landing-password-mode-btn').click();
  await expect(page.getByTestId('landing-forgot-password-btn')).toBeVisible();
  await rec.recordStep(page, `${prefix}_landing_password_with_forgot_link`);

  await page.getByTestId('landing-forgot-password-btn').click();
  await expect(page.getByTestId('landing-reset-header')).toBeVisible();
  await page.getByTestId('landing-submit-btn').click();
  await expect(page.getByTestId('landing-reset-sent')).toContainText(
    'If an account matches that email or username, a password reset link has been sent.',
  );
  await rec.recordStep(page, `${prefix}_landing_forgot_password_sent`);

  await page.getByTestId('landing-reset-back-btn').click();
  await expect(page.getByTestId('landing-password-header')).toBeVisible();

  await page.goto('/settings');
  await expect(page.getByTestId('settings-auth-required')).toBeVisible();
  await page.getByRole('button', { name: /Sign In \/ Register/i }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByTestId('auth-forgot-password-btn')).toBeVisible();
  await rec.recordStep(page, `${prefix}_signin_with_forgot_link`);

  await page.getByTestId('auth-forgot-password-btn').click();
  await expect(page.getByTestId('auth-forgot-password-form')).toBeVisible();
  await page.getByTestId('auth-reset-identifier-input').fill('Metternich');
  await page.getByTestId('auth-reset-submit-btn').click();
  await expect(
    page.getByTestId('auth-forgot-password-form').getByRole('status').filter({
      hasText:
        'If an account matches that email or username, a password reset link has been sent.',
    }),
  ).toBeVisible();
  await rec.recordStep(page, `${prefix}_forgot_password_sent`);

  await page.getByTestId('auth-reset-back-btn').click();
  await expect(
    page.getByRole('button', { name: 'Sign In to Chancellery' }),
  ).toBeVisible();
}

test.describe('Account credentials flows', () => {
  test('supports changing password/email in settings and forgot-password on desktop', async ({
    page,
    browser,
  }) => {
    const rec = new ScenarioRecorder('account_credentials');
    rec.attachListeners(page);
    try {
      const newPlayer = await browser.newPage();
      await exerciseGeneratedUsername(newPlayer, rec, 'desktop');
      await newPlayer.close();
      await openSettingsSignedIn(page, 'desktop');
      await exerciseCredentialsFlow(page, rec, 'desktop');
      rec.finalize('PASSED');
    } catch (err) {
      rec.finalize('FAILED');
      throw err;
    }
  });

  test('supports changing password/email in settings and forgot-password on phone', async ({
    page,
    browser,
  }) => {
    const rec = new ScenarioRecorder('account_credentials_mobile');
    rec.attachListeners(page);
    try {
      const size = { width: 390, height: 844 };
      const newPlayer = await browser.newPage({ viewport: size });
      await exerciseGeneratedUsername(newPlayer, rec, 'mobile');
      await newPlayer.close();
      await page.setViewportSize(size);
      await openSettingsSignedIn(page, 'mobile');
      await exerciseCredentialsFlow(page, rec, 'mobile');
      rec.finalize('PASSED');
    } catch (err) {
      rec.finalize('FAILED');
      throw err;
    }
  });
});
