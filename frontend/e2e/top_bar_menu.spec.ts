// @scenario top_bar_menu
// @description Top-bar Game Settings (Saved Sandbox, Administrator) and Account menu (profile, Display Settings, Switch Game, Sign Out).
import { expect, test } from '@playwright/test';
import { DEFAULT_E2E_API_URL, ScenarioRecorder } from './helpers';

const USER = {
  id: `local_topbar_${Date.now().toString(36)}`,
  email: 'talleyrand@diplomacy.test',
  displayName: 'Talleyrand',
  fullName: 'Charles-Maurice de Talleyrand',
  isLocalDemo: true,
  needsUsernameSetup: false,
};

/** A second player, so the host can start the match out of its waiting room. */
const RIVAL = {
  id: `local_topbar_rival_${Date.now().toString(36)}`,
  email: 'metternich@diplomacy.test',
};

function demoHeaders(
  user: { id: string; email: string } = USER,
): Record<string, string> {
  const encode = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString('base64');
  const token = `${encode({ alg: 'none', typ: 'JWT' })}.${encode({ sub: user.id, email: user.email, exp: Math.floor(Date.now() / 1000) + 3600 })}.`;
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

test.describe('Unified Top Bar Dropdowns', () => {
  test('shows Game Settings (Saved Sandbox + Administrator) and Account menu (profile, Display Settings, Switch Game, Sign Out)', async ({
    page,
    context,
  }) => {
    const rec = new ScenarioRecorder('top_bar_menu');
    rec.attachListeners(page);

    try {
      const matchName = `Vienna Congress ${Date.now().toString(36)}`;
      const res = await fetch(`${DEFAULT_E2E_API_URL}/api/games`, {
        method: 'POST',
        headers: demoHeaders(),
        body: JSON.stringify({
          name: matchName,
          creator_power: 'FRANCE',
          user_id: USER.id,
          email: USER.email,
          display_name: USER.displayName,
        }),
      });
      expect(res.ok).toBe(true);
      const created = await res.json();
      // A new match waits in its waiting room until a second player joins and the host starts it.
      const joined = await fetch(
        `${DEFAULT_E2E_API_URL}/api/games/${created.game_id}/join`,
        {
          method: 'POST',
          headers: demoHeaders(RIVAL),
          body: JSON.stringify({ power: 'GERMANY' }),
        },
      );
      expect(joined.ok).toBe(true);
      const started = await fetch(
        `${DEFAULT_E2E_API_URL}/api/games/${created.game_id}/start`,
        { method: 'POST', headers: demoHeaders() },
      );
      expect(started.ok).toBe(true);
      // A Saved Sandbox, made the way the lobby's New sandbox makes one.
      const sandboxName = `Congress Rehearsal ${Date.now().toString(36)}`;
      const sandboxRes = await fetch(
        `${DEFAULT_E2E_API_URL}/api/games/new-sandbox`,
        {
          method: 'POST',
          headers: demoHeaders(),
          body: JSON.stringify({
            name: sandboxName,
            display_name: USER.displayName,
          }),
        },
      );
      expect(sandboxRes.ok).toBe(true);
      const sandbox = await sandboxRes.json();

      await context.addInitScript((stored) => {
        localStorage.setItem(
          'traitorous_local_auth_user',
          JSON.stringify(stored),
        );
      }, USER);

      await page.goto('/');
      await page.getByTestId('hero-enter-btn').click();
      await page.waitForSelector('[data-testid="unit-token"]', {
        timeout: 15000,
      });

      const gameTrigger = page.getByTestId('game-settings-trigger');
      const trigger = page.getByTestId('account-menu-trigger');
      await expect(gameTrigger).toBeVisible();
      await expect(gameTrigger).toHaveText('');
      await expect(gameTrigger).toHaveAttribute('data-icon', 'crown');
      await expect(gameTrigger).toHaveAttribute('data-solo-sandbox', 'false');
      await expect(trigger).toHaveText('');
      await expect(trigger).toHaveAttribute('data-signed-in', 'true');
      await expect(page.getByTestId('sandbox-mode-indicator')).toHaveCount(0);
      await expect(page.getByTestId('nav-match-pill')).toHaveCount(0);
      await expect(page.getByTestId('btn-surrender-sidebar')).toHaveCount(0);

      // Game Settings in a multiplayer match shows France flag beside match name and offers Surrender
      await gameTrigger.click();
      const subtitle = page.getByTestId('game-settings-subtitle');
      await expect(subtitle).toContainText(matchName);
      await expect(subtitle.getByTestId('power-flag-france')).toBeVisible();
      await expect(page.getByTestId('game-settings-type')).toHaveText(
        'Live game',
      );
      await expect(page.getByTestId('game-settings-type-crown')).toBeVisible();
      await expect(page.getByTestId('game-settings-surrender')).toBeVisible();
      await gameTrigger.click();

      // Account menu: profile header (no pencil), Display Settings, Account Settings, Switch Game, Sign Out
      await trigger.click();

      const panel = page.getByTestId('account-menu-panel');
      await expect(panel).toBeVisible();
      await expect(page.getByTestId('account-menu-name')).toHaveText(
        USER.fullName,
      );
      await expect(page.getByTestId('account-menu-username')).toHaveText(
        `@${USER.displayName}`,
      );
      await expect(page.getByTestId('account-menu-edit-username')).toHaveCount(
        0,
      );
      await expect(page.getByTestId('account-menu-email')).toHaveText(
        USER.email,
      );
      await expect(
        page.getByTestId('account-menu-account-settings'),
      ).toBeVisible();
      await expect(page.getByTestId('account-menu-admin-settings')).toHaveCount(
        0,
      );

      // Verify profile text is larger than the menu items below it.
      const sizes = await page.evaluate(() => {
        const px = (id: string) =>
          Number.parseFloat(
            getComputedStyle(document.querySelector(`[data-testid="${id}"]`)!)
              .fontSize,
          );
        return {
          name: px('account-menu-name'),
          username: px('account-menu-username'),
          email: px('account-menu-email'),
          displayItem: px('account-menu-display-settings'),
          changeGameItem: px('account-menu-change-game'),
          signOutItem: px('account-menu-signout'),
        };
      });
      expect(sizes.name).toBeGreaterThan(sizes.displayItem);
      expect(sizes.username).toBeGreaterThan(sizes.displayItem);
      expect(sizes.email).toBeGreaterThan(sizes.displayItem);
      expect(sizes.email).toBeGreaterThan(sizes.changeGameItem);
      expect(sizes.email).toBeGreaterThan(sizes.signOutItem);

      await rec.recordStep(page, '01_dropdown_main_profile');

      // Display Settings modal (opens from Account menu, closes dropdown)
      await page.getByTestId('account-menu-display-settings').click();
      await expect(panel).toHaveCount(0);
      const displayModal = page.getByTestId('display-settings-modal');
      await expect(displayModal).toBeVisible();
      await expect(
        displayModal.getByRole('heading', { name: 'Display Settings' }),
      ).toBeVisible();
      await expect(
        displayModal.getByText('Spacing', { exact: true }),
      ).toBeVisible();
      await displayModal
        .getByRole('radio', { name: 'Compact', exact: true })
        .click();
      await expect(
        page.locator('[data-testid="unit-compact-row"]').first(),
      ).toBeVisible();
      await rec.recordStep(page, '02_display_settings_open');
      await displayModal
        .getByRole('radio', { name: 'Normal', exact: true })
        .click();

      // Sound settings (Notifications tab): a master switch, one switch per match event, and when they play (#552)
      await displayModal.getByTestId('display-category-notifications').click();
      const soundMaster = displayModal.getByRole('checkbox', {
        name: /Sound effects/,
      });
      const anonSwitch = displayModal.getByRole('checkbox', {
        name: /Anonymous message/,
      });
      await soundMaster.scrollIntoViewIfNeeded();
      await expect(soundMaster).toBeChecked();
      await expect(anonSwitch).toBeEnabled();
      const alwaysRadio = displayModal.getByRole('radio', { name: /^Always/ });
      await alwaysRadio.scrollIntoViewIfNeeded();
      await expect(alwaysRadio).toBeChecked();
      await rec.recordStep(page, '02a_sound_settings');
      await soundMaster.click();
      await expect(anonSwitch).toBeDisabled();
      await soundMaster.click();
      await displayModal
        .getByRole('radio', { name: /^Only in a background tab/ })
        .click();
      await displayModal.getByRole('radio', { name: /^Always/ }).click();

      // Territory names under Board Appearance: abbreviations relabel the map's land and sea names, full names restore them
      await displayModal.getByTestId('display-category-board').click();
      await displayModal.getByTestId('display-piece-style-select').click();
      // The preview card beside the dropdown shows the style under the pointer before it is chosen (#521)
      const piecePreview = displayModal
        .getByTestId('piece-preview-card')
        .getByRole('img');
      await displayModal.getByTestId('display-piece-style-nameplate').hover();
      await expect(piecePreview).toHaveAttribute(
        'data-piece-style',
        'nameplate',
      );
      await rec.recordStep(page, '02a2_piece_style_preview');
      await displayModal.getByTestId('display-piece-style-flags').click();
      await expect(piecePreview).toHaveAttribute('data-piece-style', 'flags');
      await expect(
        displayModal.getByText('Territory names', { exact: true }),
      ).toBeVisible();
      await displayModal.getByRole('radio', { name: /Abbreviations/ }).click();
      const mapNames = page.locator('.authentic-names-layer');
      await expect(mapNames.getByText('MAO', { exact: true })).toBeVisible();
      await expect(mapNames.getByText('BUR', { exact: true })).toBeVisible();
      await expect(mapNames.getByText('Burgundy', { exact: true })).toHaveCount(
        0,
      );
      await rec.recordStep(page, '02b_territory_names_abbreviated');
      await displayModal.getByRole('radio', { name: /Full names/ }).click();
      await expect(
        mapNames.getByText('Burgundy', { exact: true }),
      ).toBeVisible();

      // Unit size: the slider scales the pieces on the map, and Reset puts them back
      const token = page.getByTestId('unit-token').first();
      await displayModal.getByTestId('display-unit-size').fill('130');
      await expect(token).toHaveAttribute('transform', /scale\(1\.3\)$/);
      await rec.recordStep(page, '02c_unit_size');
      await displayModal.getByRole('button', { name: 'Reset' }).click();
      await expect(token).not.toHaveAttribute('transform', /scale/);

      await page.getByTestId('display-settings-done').click();
      await expect(displayModal).toHaveCount(0);
      await trigger.click();

      // Account Settings page (/settings): username form, WWI leader portrait picker, and Sign Out.
      // Passkeys need real Supabase, so local demo auth shows no passkey section.
      await page.getByTestId('account-menu-account-settings').click();
      await expect(page).toHaveURL(/\/settings$/);
      const settingsPage = page.getByTestId('account-settings-page');
      await expect(settingsPage).toBeVisible();
      await expect(settingsPage.getByLabel('Public Username')).toHaveValue(
        USER.displayName,
      );
      await expect(
        settingsPage.getByRole('button', { name: 'Sign Out' }),
      ).toBeVisible();
      await expect(page.getByTestId('account-passkeys')).toHaveCount(0);
      await expect(page.getByTestId('portrait-picker')).toBeVisible();
      await page.getByTestId('portrait-option-pershing').click();
      await expect(
        page.getByTestId('portrait-option-pershing'),
      ).toHaveAttribute('aria-checked', 'true');
      await expect(page.getByTestId('settings-avatar-img')).toHaveAttribute(
        'src',
        '/portraits/pershing.jpg',
      );
      await rec.recordStep(page, '02c_account_settings_open');
      await page.goBack();
      await expect(page).toHaveURL(new RegExp(`/game/${created.game_id}$`));
      if (!(await panel.isVisible())) await trigger.click();

      // Switch Game list (with inline current game subtext)
      await expect(page.getByTestId('switch-game-current')).toHaveText(
        matchName,
      );
      await page.getByTestId('account-menu-change-game').click();
      const gameList = page.getByTestId('change-game-list');
      await expect(gameList).toBeVisible();
      await expect(
        gameList.getByTestId(`change-game-item-${sandbox.game_id}`),
      ).toHaveAttribute('data-current', 'false');
      await expect(
        gameList.getByTestId(`change-game-item-${created.game_id}`),
      ).toHaveAttribute('data-current', 'true');
      await rec.recordStep(page, '04_change_game_expanded');

      // Switch to the Saved Sandbox
      await gameList.getByTestId(`change-game-item-${sandbox.game_id}`).click();
      await expect(page.getByTestId('sandbox-mode-indicator')).toHaveCount(0);
      await expect(gameTrigger).toHaveAttribute('data-icon', 'flask');
      await expect(gameTrigger).toHaveAttribute('data-solo-sandbox', 'true');

      // Game Settings in a Saved Sandbox names it, omits Surrender, and shows Save as New Sandbox,
      // Reset Sandbox and Delete Sandbox below Administrator
      await gameTrigger.click();
      await expect(page.getByTestId('game-settings-subtitle')).toHaveText(
        sandboxName,
      );
      await expect(page.getByTestId('game-settings-type')).toHaveText(
        'Saved sandbox',
      );
      await expect(page.getByTestId('game-settings-type-flask')).toBeVisible();
      await expect(page.getByTestId('game-settings-surrender')).toHaveCount(0);
      await expect(page.getByTestId('game-settings-save-sandbox')).toHaveText(
        'Save as New Sandbox',
      );
      await expect(
        page.getByTestId('game-settings-reset-sandbox'),
      ).toBeVisible();
      await expect(
        page.getByTestId('game-settings-delete-sandbox'),
      ).toBeVisible();
      await page.getByTestId('game-settings-admin-settings').click();
      await expect(page.getByTestId('admin-settings-panel')).toBeVisible();
      await rec.recordStep(page, '03_admin_settings_open');
      await page.getByTestId('game-settings-back').click();
      await page.getByTestId('game-settings-reset-sandbox').click();
      const resetConfirmDialog = page.getByRole('alertdialog', {
        name: 'Reset Sandbox?',
      });
      await expect(resetConfirmDialog).toBeVisible();
      await resetConfirmDialog.getByTestId('btn-confirm-modal-confirm').click();
      await expect(page.getByTestId('toast-banner')).toContainText(
        'Reset to Standard Spring 1901.',
      );

      await rec.recordStep(page, '05_switched_to_saved_sandbox');

      // Confirm Switch Game inline subtext now names the sandbox, switch back to the match, then Sign Out
      await trigger.click();
      await expect(page.getByTestId('switch-game-current')).toHaveText(
        sandboxName,
      );
      await page.getByTestId('account-menu-change-game').click();
      await gameList.getByTestId(`change-game-item-${created.game_id}`).click();
      await expect(gameTrigger).toHaveAttribute('data-icon', 'crown');
      await expect(page.getByTestId('nav-match-pill')).toHaveCount(0);

      await trigger.click();
      await expect(page.getByTestId('switch-game-current')).toHaveText(
        matchName,
      );
      await page.getByTestId('account-menu-signout').click();
      // Signed out, the lobby is the guest landing page, which has no account menu (#641).
      await expect(page.getByTestId('guest-landing')).toBeVisible();
      await expect(trigger).toHaveCount(0);
      await rec.recordStep(page, '06_signed_out_guest_mode');

      rec.finalize('PASSED');
    } catch (err) {
      rec.finalize('FAILED');
      throw err;
    }
  });
});
