// @scenario map_studio
// @description Interactive Map & Nation Creator Studio: author nodes/borders/style/nations, save draft, run DATC validation, playtest in live Sandbox, return to Studio, publish, host multiplayer match with custom map, and verify mobile layout.
import { expect, test } from './fixtures';
import { ScenarioRecorder } from './helpers';

const stamp = Date.now().toString(36);
const DEMO_USER = {
  id: `local_studio_${stamp}`,
  email: `studio.${stamp}@e2e.test`,
  displayName: 'Cartographer',
  isLocalDemo: true,
  needsUsernameSetup: false,
};

test.describe('Scenario: Interactive Map & Nation Creator Studio', () => {
  test('full desktop authoring -> playtest -> publish -> host custom map + mobile parity', async ({
    browser,
  }) => {
    const recorder = new ScenarioRecorder('map_studio');
    const customMapName = `Aegean E2E ${stamp}`;
    let customMapId = '';

    const desktopCtx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    await desktopCtx.addInitScript((user) => {
      localStorage.setItem('traitorous_local_auth_user', JSON.stringify(user));
    }, DEMO_USER);

    const page = await desktopCtx.newPage();
    recorder.attachListeners(page);

    try {
      await page.goto('/');
      await expect(page.getByTestId('lobby-open-studio-btn')).toBeVisible({
        timeout: 15000,
      });
      await recorder.recordStep(page, '01_lobby_with_studio_button');

      // Open Map Creator Studio from Lobby
      await page.getByTestId('lobby-open-studio-btn').click();
      await expect(page.getByTestId('map-studio-page')).toBeVisible();
      await expect(page.getByTestId('studio-canvas-svg')).toBeVisible();

      // Select a node in Nodes stage
      await page.getByTestId('studio-node-ATH').dispatchEvent('pointerdown');
      await expect(page.locator('#studio-prov-name')).toHaveValue('Attica');
      await recorder.recordStep(page, '02_studio_nodes_stage');

      // Generate procedural borders in Borders stage
      const tabs = page.getByRole('tablist', { name: 'Map Studio stages' });
      await tabs.getByRole('tab', { name: 'Borders' }).click();
      await expect(page.getByTestId('studio-borders-inspector')).toBeVisible();
      await page.getByTestId('studio-generate-borders-btn').click();
      await recorder.recordStep(page, '03_studio_borders_generated');

      // Rename map & inspect auto-generated ID in Nations stage
      await tabs.getByRole('tab', { name: 'Nations' }).click();
      await expect(page.getByTestId('studio-nations-inspector')).toBeVisible();
      await page.locator('#studio-map-name').fill(customMapName);
      customMapId =
        (await page
          .getByTestId('map-studio-page')
          .getAttribute('data-map-id')) ?? '';
      expect(customMapId).toMatch(/^aegean_[a-z0-9]{4,}$/);
      await recorder.recordStep(page, '04_studio_nations_stage');

      // Save Draft, Run Full DATC Validation, and Launch Playtest in Live Sandbox
      await tabs.getByRole('tab', { name: 'Publish' }).click();
      await expect(page.getByTestId('studio-publish-inspector')).toBeVisible();
      await page.getByTestId('studio-save-btn').click();
      await expect(page.getByTestId('toast-banner')).toContainText(
        customMapName,
        { timeout: 10000 },
      );

      await page.getByTestId('studio-validate-btn').click();
      await expect(page.getByTestId('studio-validation-ok')).toContainText(
        'DATC Engine & 4-Layer Pack Validated!',
        { timeout: 10000 },
      );
      await recorder.recordStep(page, '05_studio_publish_validated');

      await page.getByTestId('studio-playtest-btn').click();
      await expect(page.getByTestId('return-to-studio-btn')).toBeVisible({
        timeout: 15000,
      });
      await expect(page.getByTestId('turn-history-select')).toContainText(
        'Spring 431',
        { timeout: 10000 },
      );
      await recorder.recordStep(page, '06_playtest_live_sandbox');

      // Adjudicate a turn in the custom map sandbox
      await page.getByTestId('btn-adjudicate-phase').click();
      await expect(page.getByTestId('turn-history-select')).toContainText(
        'Fall 431',
        { timeout: 10000 },
      );
      await recorder.recordStep(page, '07_playtest_adjudicated_fall_431');

      // Return to Studio, Publish to Lobby, and Host Match with This Map
      await page.getByTestId('return-to-studio-btn').click();
      const studioPage = page.getByTestId('map-studio-page');
      await expect(studioPage).toBeVisible({ timeout: 10000 });
      // The Studio reopens on a placeholder draft until the playtested map
      // loads; Publish stays disabled until then and must act on that map.
      await expect(studioPage).toHaveAttribute('data-map-id', customMapId, {
        timeout: 10000,
      });
      await expect(studioPage).toHaveAttribute('data-loading', 'false');
      await expect(studioPage).toHaveAttribute('data-map-id', customMapId);
      await page
        .getByRole('tablist', { name: 'Map Studio stages' })
        .getByRole('tab', { name: 'Publish' })
        .click();
      await page.getByTestId('studio-publish-btn').click();
      await expect(page.getByTestId('studio-host-custom-btn')).toBeVisible({
        timeout: 10000,
      });
      await recorder.recordStep(page, '08_studio_published');

      await page.getByTestId('studio-host-custom-btn').click();
      const newGame = page.getByTestId('new-game-page');
      await expect(newGame).toBeVisible({ timeout: 10000 });
      await expect(page).toHaveURL(/\/new$/);
      await expect(newGame.getByTestId('new-game-map-select')).toHaveValue(
        customMapId,
        { timeout: 10000 },
      );
      await expect(newGame.getByTestId('new-game-players')).toContainText(
        'Athens',
      );
      await expect(newGame.getByTestId('new-game-players')).toContainText(
        'Sparta',
      );
      // At a glance shows the custom map's start; the host picks a country in the waiting room.
      await expect(newGame.getByTestId('new-game-glance')).toContainText('431');
      await recorder.recordStep(page, '09_new_game_custom_map');

      await newGame.getByLabel('Game name').fill(`League ${stamp}`);
      await page.getByTestId('new-game-create').click();
      // The match opens in its waiting room, with the custom map's countries as seats.
      const room = page.getByTestId('waiting-room');
      await expect(room).toBeVisible({ timeout: 15000 });
      await expect(room.getByTestId('waiting-room-seats')).toContainText(
        'Persia',
      );
      await expect(room.getByTestId('waiting-room-glance')).toContainText(
        '431',
      );
      await recorder.recordStep(page, '10_custom_map_waiting_room');

      // Reopen the now-in-use map in Studio: verify rules lock banner, disabled Delete, and Fork as v2
      await page.goto(`/studio/${customMapId}`);
      const lockedStudio = page.getByTestId('map-studio-page');
      await expect(lockedStudio).toHaveAttribute('data-map-id', customMapId, {
        timeout: 15000,
      });
      await expect(lockedStudio).toHaveAttribute('data-loading', 'false');
      await page
        .getByRole('tablist', { name: 'Map Studio stages' })
        .getByRole('tab', { name: 'Nations' })
        .click();
      const lockBanner = page.getByTestId('studio-rules-lock-banner');
      await expect(lockBanner).toBeVisible();
      await expect(lockBanner).toHaveAttribute('data-dirty', 'false');
      await page.locator('#studio-victory-scs').fill('7');
      await expect(lockBanner).toHaveAttribute('data-dirty', 'true');
      await expect(page.getByTestId('studio-save-btn')).toBeDisabled();
      await recorder.recordStep(page, '11_studio_rules_locked_dirty_desktop');

      // Fork as New Version (v2) unlocks editing & re-enables Save Draft
      await page.getByTestId('studio-fork-version-btn').click();
      await expect(lockedStudio).toHaveAttribute(
        'data-map-id',
        `${customMapId}_v2`,
      );
      await expect(lockBanner).toHaveCount(0);
      await expect(page.getByTestId('studio-save-btn')).toBeEnabled();
      await recorder.recordStep(page, '12_studio_forked_v2_desktop');

      // Verify Mobile (390x844) Studio locked-map parity
      const mobileCtx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      });
      await mobileCtx.addInitScript((user) => {
        localStorage.setItem(
          'traitorous_local_auth_user',
          JSON.stringify(user),
        );
      }, DEMO_USER);
      const mobilePage = await mobileCtx.newPage();
      recorder.attachListeners(mobilePage);
      await mobilePage.goto(`/studio/${customMapId}`);
      await expect(mobilePage.getByTestId('map-studio-page')).toHaveAttribute(
        'data-loading',
        'false',
        { timeout: 15000 },
      );
      await expect(mobilePage.getByTestId('compact-top-bar')).toBeVisible();
      await mobilePage
        .getByRole('tablist', { name: 'Map Studio stages' })
        .getByRole('tab', { name: 'Publish' })
        .click();
      await expect(
        mobilePage.getByTestId('studio-rules-lock-banner'),
      ).toBeVisible();
      await expect(mobilePage.getByTestId('studio-delete-btn')).toBeDisabled();
      await recorder.recordStep(mobilePage, '13_mobile_studio_locked_390x844');

      // Verify Natural World Generator + Legality audit on desktop & phone (fresh draft)
      await page.goto('/studio');
      await expect(page.getByTestId('map-studio-page')).toBeVisible({
        timeout: 15000,
      });
      await page
        .getByRole('tablist', { name: 'Map Studio stages' })
        .getByRole('tab', { name: 'Borders' })
        .click();
      await expect(page.getByTestId('studio-natural-world-card')).toBeVisible();
      await page.getByTestId('studio-generate-world-btn').click();
      await expect(page.getByTestId('studio-border-fidelity')).toContainText(
        '100% Legal & Faithful',
        { timeout: 10000 },
      );
      await recorder.recordStep(page, '14_desktop_natural_world_legal');

      await mobilePage.goto('/studio');
      await expect(mobilePage.getByTestId('compact-top-bar')).toBeVisible({
        timeout: 15000,
      });
      await mobilePage
        .getByRole('tablist', { name: 'Map Studio stages' })
        .getByRole('tab', { name: 'Borders' })
        .click();
      await expect(
        mobilePage.getByTestId('studio-natural-world-card'),
      ).toBeVisible();
      await mobilePage.getByTestId('studio-generate-world-btn').click();
      await expect(
        mobilePage.getByTestId('studio-border-fidelity'),
      ).toContainText('100% Legal & Faithful', { timeout: 10000 });
      await recorder.recordStep(mobilePage, '15_mobile_natural_world_390x844');
      await mobileCtx.close();

      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    } finally {
      await desktopCtx.close();
    }
  });
});
