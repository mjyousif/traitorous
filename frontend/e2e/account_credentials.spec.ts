// @scenario account_credentials
// @description Account Settings Sign-in card (change password & email) and Sign-In dialog Forgot password? flow. Desktop and phone.
import { expect, type Page, test } from '@playwright/test';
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

async function exerciseCredentialsFlow(
  page: Page,
  rec: ScenarioRecorder,
  prefix: string,
) {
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
    page
      .getByTestId('auth-forgot-password-form')
      .getByRole('status')
      .filter({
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
  }) => {
    const rec = new ScenarioRecorder('account_credentials');
    rec.attachListeners(page);
    try {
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
  }) => {
    const rec = new ScenarioRecorder('account_credentials_mobile');
    rec.attachListeners(page);
    try {
      await page.setViewportSize({ width: 390, height: 844 });
      await openSettingsSignedIn(page, 'mobile');
      await exerciseCredentialsFlow(page, rec, 'mobile');
      rec.finalize('PASSED');
    } catch (err) {
      rec.finalize('FAILED');
      throw err;
    }
  });
});
