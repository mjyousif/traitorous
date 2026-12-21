// @scenario search_and_profiles
// @description Global search (Ctrl+K, filter chips, private invite code) and User Profile pages (/users/:username and /profile).
import { expect, test } from './fixtures';
import { DEFAULT_E2E_API_URL, ScenarioRecorder } from './helpers';

const SUFFIX = Date.now().toString(36);

const TALLEYRAND = {
  id: `local_talley_${SUFFIX}`,
  email: 'talleyrand@diplomacy.test',
  displayName: `Talley${SUFFIX}`,
  isLocalDemo: true,
  needsUsernameSetup: false,
};

const METTERNICH = {
  id: `local_metter_${SUFFIX}`,
  email: 'metternich@diplomacy.test',
  displayName: `Metter${SUFFIX}`,
  isLocalDemo: true,
  needsUsernameSetup: false,
};

function headersFor(user: { id: string; email: string }): Record<string, string> {
  const encode = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString('base64');
  const token = `${encode({ alg: 'none', typ: 'JWT' })}.${encode({
    sub: user.id,
    email: user.email,
    exp: Math.floor(Date.now() / 1000) + 3600,
  })}.`;
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

test.describe('Global Search & User Profiles', () => {
  test('supports Ctrl+K global search, privacy rules, public profile, and self profile', async ({
    page,
    context,
  }) => {
    const rec = new ScenarioRecorder('search_and_profiles');
    rec.attachListeners(page);

    try {
      // 1. Seed a shared completed match won by Metternich (France) where Talleyrand was Italy.
      const completedName = `Congress Finale ${SUFFIX}`;
      const createCompleted = await fetch(`${DEFAULT_E2E_API_URL}/api/games`, {
        method: 'POST',
        headers: headersFor(METTERNICH),
        body: JSON.stringify({
          name: completedName,
          creator_power: 'FRANCE',
          user_id: METTERNICH.id,
          display_name: METTERNICH.displayName,
        }),
      });
      expect(createCompleted.ok).toBe(true);
      const completedGame = await createCompleted.json();
      const completedGid = completedGame.game_id as string;

      const joinCompleted = await fetch(
        `${DEFAULT_E2E_API_URL}/api/games/${completedGid}/join`,
        {
          method: 'POST',
          headers: headersFor(TALLEYRAND),
          body: JSON.stringify({
            power: 'ITALY',
            user_id: TALLEYRAND.id,
            display_name: TALLEYRAND.displayName,
          }),
        },
      );
      expect(joinCompleted.ok).toBe(true);
      // A new match waits in its waiting room until the host starts it.
      const startCompleted = await fetch(
        `${DEFAULT_E2E_API_URL}/api/games/${completedGid}/start`,
        { method: 'POST', headers: headersFor(METTERNICH) },
      );
      expect(startCompleted.ok).toBe(true);

      const loadScen = await fetch(
        `${DEFAULT_E2E_API_URL}/api/scenario?game_id=${completedGid}`,
        {
          method: 'POST',
          headers: headersFor(METTERNICH),
          body: JSON.stringify({
            scenario_id: 'one_turn_from_win',
            active_power: 'FRANCE',
          }),
        },
      );
      expect(loadScen.ok).toBe(true);

      const adjudicate = await fetch(
        `${DEFAULT_E2E_API_URL}/api/adjudicate?game_id=${completedGid}`,
        {
          method: 'POST',
          headers: headersFor(METTERNICH),
        },
      );
      expect(adjudicate.ok).toBe(true);

      // 2. Seed a private game hosted by Metternich (Talleyrand is NOT a participant).
      const privName = `Secret Summit ${SUFFIX}`;
      const createPriv = await fetch(`${DEFAULT_E2E_API_URL}/api/games`, {
        method: 'POST',
        headers: headersFor(METTERNICH),
        body: JSON.stringify({
          name: privName,
          creator_power: 'GERMANY',
          user_id: METTERNICH.id,
          display_name: METTERNICH.displayName,
          is_private: true,
          passcode: 'Vienna99',
        }),
      });
      expect(createPriv.ok).toBe(true);
      const privGame = await createPriv.json();
      const privGid = privGame.game_id as string;

      // Sign in as Talleyrand in the browser.
      await context.addInitScript((stored) => {
        localStorage.setItem(
          'traitorous_local_auth_user',
          JSON.stringify(stored),
        );
      }, TALLEYRAND);

      await page.goto('/');
      await expect(page.getByTestId('navbar-search-trigger')).toBeVisible();

      // 3. Open global search with Ctrl+K.
      await page.keyboard.press('Control+k');
      const modal = page.getByTestId('search-command-modal');
      await expect(modal).toBeVisible();

      const input = page.getByTestId('search-modal-input');
      await input.fill(privName);
      await expect(page.getByTestId('search-no-results')).toBeVisible();
      await rec.recordStep(page, 'search_private_hidden_by_name');

      // Exact invite code surfaces the private game.
      await input.fill(privGid);
      await expect(page.getByTestId(`search-game-${privGid}`)).toBeVisible();
      await rec.recordStep(page, 'search_private_exact_code');

      // Scope to Users and search for Metternich (1 shared game).
      await page.getByTestId('search-scope-users').click();
      await input.fill(METTERNICH.displayName);
      const userHit = page.getByTestId(
        `search-user-${METTERNICH.displayName}`,
      );
      await expect(userHit).toBeVisible();
      await expect(userHit).toContainText('1 shared game');
      await rec.recordStep(page, 'search_users_shared_badge');

      // 4. Click Metternich to open /users/:username.
      await userHit.click();
      await expect(page).toHaveURL(
        new RegExp(`/users/${METTERNICH.displayName}$`),
      );
      await expect(page.getByTestId('profile-display-name')).toHaveText(
        METTERNICH.displayName,
      );
      await expect(page.getByTestId('profile-invite-btn')).toBeVisible();
      await expect(page.getByTestId('stat-win-rate')).toContainText('100%');
      await expect(
        page.getByTestId(`historical-game-${completedGid}`),
      ).toBeVisible();
      await rec.recordStep(page, 'other_user_profile_historical');

      // Switch to Shared Games tab on rival's profile.
      await page.getByTestId('profile-tab-shared').click();
      await expect(
        page.getByTestId(`shared-game-${completedGid}`),
      ).toBeVisible();
      await rec.recordStep(page, 'other_user_profile_shared_games');

      // 5. Open self-profile via Account Menu -> My Profile (/profile).
      await page.getByTestId('account-menu-trigger').click();
      await page.getByTestId('account-menu-my-profile').click();
      await expect(page).toHaveURL(/\/profile$/);
      await expect(page.getByTestId('profile-display-name')).toHaveText(
        TALLEYRAND.displayName,
      );
      await expect(page.getByTestId('profile-edit-btn')).toBeVisible();
      await expect(page.getByTestId('profile-tab-shared')).toHaveCount(0);
      await rec.recordStep(page, 'self_profile_page');

      // 6. Phone viewport (390x844) parity check on the profile page.
      const phoneContext = await context.browser()!.newContext({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      });
      try {
        await phoneContext.addInitScript((stored) => {
          localStorage.setItem(
            'traitorous_local_auth_user',
            JSON.stringify(stored),
          );
        }, TALLEYRAND);
        const phonePage = await phoneContext.newPage();
        rec.attachListeners(phonePage);
        await phonePage.goto(`/users/${METTERNICH.displayName}`);
        await expect(
          phonePage.getByTestId('profile-display-name'),
        ).toHaveText(METTERNICH.displayName);
        await expect(
          phonePage.getByTestId('stat-win-rate'),
        ).toContainText('100%');
        await expect(
          phonePage.getByTestId(`historical-game-${completedGid}`),
        ).toBeVisible();
        await rec.recordStep(phonePage, 'phone_profile_page');
      } finally {
        await phoneContext.close();
      }

      rec.finalize('PASSED');
    } catch (err) {
      rec.finalize('FAILED');
      throw err;
    }
  });
});
