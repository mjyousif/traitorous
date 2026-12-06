// @scenario collapsible_sidebar
// @order 8
// @description Verify collapsible sections for Sandbox and Creator Admin Tools in ToolsSidebar.
import { test, expect } from '@playwright/test';
import { ScenarioRecorder, seedScenario } from './helpers';

test.describe('Collapsible Sidebar Sections', () => {
  test('collapses and expands sandbox and creator admin sections', async ({ page }) => {
    const recorder = new ScenarioRecorder('collapsible_sidebar');
    recorder.attachListeners(page);

    try {
      // 1. Seed fresh standard board with FRANCE active
      await seedScenario('standard_1901', 'proto_1901', 'FRANCE');

      // 2. Start at Lobby view and enter Solo Sandbox
      await page.goto('/');
      await page.waitForSelector('[data-testid="btn-enter-sandbox"]', { timeout: 15000 });
      await page.locator('[data-testid="btn-enter-sandbox"]').click();
      await page.waitForSelector('[data-testid="unit-token"]', { timeout: 15000 });

      // Ensure ToolsSidebar is loaded
      const sidebar = page.locator('[data-testid="tools-sidebar"]');
      await expect(sidebar).toBeVisible();

      // Streamlined ToolsSidebar uses static Title Case headers; Legend, Sandbox toggle, and Admin Tools are omitted.
      const legendToggle = page.locator('[data-testid="sidebar-section-toggle"]', { hasText: 'TACTICAL MAP LEGEND' });
      const adminToggle = page.locator('[data-testid="sidebar-section-toggle"]', { hasText: 'CREATOR ADMIN TOOLS' });

      await expect(legendToggle).toHaveCount(0);
      await expect(adminToggle).toHaveCount(0);
      await expect(sidebar.getByText('Command Nation (Select)')).toBeVisible();
      await expect(page.locator('[data-testid="btn-toggle-sandbox"]')).toHaveCount(0);

      // 1. Initial State: Static sidebar sections rendered
      await recorder.recordStep(page, '01_streamlined_sidebar_sections');

      // 2. Verify Administrator modes live inside the Game Settings dropdown
      const gameSettingsBtn = page.locator('[data-testid="game-settings-trigger"]');
      await expect(gameSettingsBtn).toBeVisible();
      await gameSettingsBtn.click();
      await page.locator('[data-testid="game-settings-admin-settings"]').click();
      await expect(page.locator('[data-testid="display-settings-admin-group"]')).toBeVisible();
      await expect(page.locator('[data-testid="btn-open-admin-console"]')).toBeVisible();
      await expect(page.locator('[data-testid="btn-toggle-direct-edit"]')).toBeVisible();

      await recorder.recordStep(page, '02_display_admin_menu');

      // Close Game Settings dropdown
      await gameSettingsBtn.click();

      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    }
  });
});

