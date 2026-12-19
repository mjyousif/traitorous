// @scenario clear_all_copy
// @description Clear All confirmation banner warning copy across Retreats and Winter Adjustments on desktop and phone.
import { expect, test } from './fixtures';
import { PHONE, ScenarioRecorder } from './helpers';
import {
  api,
  createMatch,
  openMatch,
  type Player,
  postSeatOrder,
} from './match';

test.describe('Clear All confirmation copy across phases', () => {
  test('warns accurately in Retreats (Disband) and Winter Adjustments (Waive/Keep) on desktop and phone', async ({
    page,
    browser,
  }) => {
    const recorder = new ScenarioRecorder('clear_all_copy');
    recorder.attachListeners(page);

    try {
      const ts = Date.now().toString(36);
      const france: Player = {
        id: `fr_${ts}`,
        email: `fr_${ts}@diplomacy.test`,
        name: 'Talleyrand',
        power: 'FRANCE',
      };
      const germany: Player = {
        id: `de_${ts}`,
        email: `de_${ts}@diplomacy.test`,
        name: 'Bismarck',
        power: 'GERMANY',
      };

      const gameId = await createMatch(`Clear All Copy ${ts}`, france, [
        germany,
      ]);

      // Spring 1901 Movement: move France A MAR -> BUR and Germany into RUH + MUN
      await postSeatOrder(france, gameId, {
        unit_id: 'FRA_A_MAR',
        unit_type: 'A',
        origin: 'MAR',
        order_type: 'MOVE',
        target: 'BUR',
      });
      await postSeatOrder(france, gameId, {
        unit_id: 'FRA_A_PAR',
        unit_type: 'A',
        origin: 'PAR',
        order_type: 'MOVE',
        target: 'PIC',
      });
      await postSeatOrder(germany, gameId, {
        unit_id: 'GER_A_MUN',
        unit_type: 'A',
        origin: 'MUN',
        order_type: 'MOVE',
        target: 'RUH',
      });
      await postSeatOrder(germany, gameId, {
        unit_id: 'GER_A_BER',
        unit_type: 'A',
        origin: 'BER',
        order_type: 'MOVE',
        target: 'MUN',
      });
      await api(france, `/api/finalize?game_id=${gameId}`, {
        power: 'FRANCE',
        force: true,
      });
      await api(germany, `/api/finalize?game_id=${gameId}`, {
        power: 'GERMANY',
        force: true,
      });

      // Fall 1901 Movement: Germany dislodges France A BUR; France takes BEL for a winter build
      await postSeatOrder(france, gameId, {
        unit_id: 'FRA_A_PAR',
        unit_type: 'A',
        origin: 'PIC',
        order_type: 'MOVE',
        target: 'BEL',
      });
      await postSeatOrder(germany, gameId, {
        unit_id: 'GER_A_MUN',
        unit_type: 'A',
        origin: 'RUH',
        order_type: 'MOVE',
        target: 'BUR',
      });
      await postSeatOrder(germany, gameId, {
        unit_id: 'GER_A_BER',
        unit_type: 'A',
        origin: 'MUN',
        order_type: 'SUPPORT',
        aux_unit_origin: 'RUH',
        target: 'BUR',
      });
      await api(france, `/api/finalize?game_id=${gameId}`, {
        power: 'FRANCE',
        force: true,
      });
      await api(germany, `/api/finalize?game_id=${gameId}`, {
        power: 'GERMANY',
        force: true,
      });

      // 1. Desktop: Fall 1901 Retreats
      await openMatch(page, france, gameId);
      const turnPill = page.locator('[data-testid="turn-chronicle-pill"]');
      await expect(turnPill).toContainText(/RETREATS/i, { timeout: 15000 });

      await page
        .locator('[data-testid="unit-token"][data-unit-id="FRA_A_MAR"]')
        .click();
      await page.locator('[data-testid="btn-order-retreat"]').click();
      await page.locator('[data-testid="select-retreat-target"]').click();
      await page.getByRole('option', { name: 'Gascony' }).click();

      await page.locator('[data-testid="btn-clear-all"]').click();
      const desktopHeader = page.locator('[data-testid="clear-all-header"]');
      await expect(desktopHeader).toContainText(
        'All retreat orders will be reset to Disband. Dislodged units will be removed unless ordered to retreat.',
      );
      await recorder.recordStep(page, '01_desktop_retreats_clear_all');
      await page.locator('[data-testid="btn-clear-all-cancel"]').click();

      // 2. Phone: Fall 1901 Retreats
      const phoneCtx = await browser.newContext(PHONE);
      const phonePage = await phoneCtx.newPage();
      recorder.attachListeners(phonePage);
      try {
        await openMatch(phonePage, france, gameId);
        await expect(
          phonePage.locator('[data-testid="turn-chronicle-pill"]'),
        ).toContainText(/RETREATS/i, { timeout: 15000 });
        await phonePage.locator('[data-testid="btn-clear-all"]').tap();
        await expect(
          phonePage.locator('[data-testid="clear-all-header"]'),
        ).toContainText(
          'All retreat orders will be reset to Disband. Dislodged units will be removed unless ordered to retreat.',
        );
        await recorder.recordStep(phonePage, '02_phone_retreats_clear_all');
        await phonePage.locator('[data-testid="btn-clear-all-cancel"]').tap();

        // Advance to Winter 1901 Adjustments
        await api(france, `/api/finalize?game_id=${gameId}`, {
          power: 'FRANCE',
          force: true,
        });
        await expect(turnPill).toContainText(/WINTER/i, { timeout: 15000 });
        await postSeatOrder(france, gameId, {
          unit_id: 'BUILD_FRANCE_PAR',
          unit_type: 'A',
          origin: 'PAR',
          order_type: 'BUILD',
        });

        // 3. Desktop: Winter 1901 Adjustments
        await page.locator('[data-testid="btn-clear-all"]').click();
        await expect(desktopHeader).toContainText(
          'All adjustment orders will be reset to default (Waive for builds, Keep for existing units).',
        );
        await recorder.recordStep(page, '03_desktop_winter_clear_all');
        await page.locator('[data-testid="btn-clear-all-cancel"]').click();

        // 4. Phone: Winter 1901 Adjustments
        await expect(
          phonePage.locator('[data-testid="turn-chronicle-pill"]'),
        ).toContainText(/WINTER/i, { timeout: 15000 });
        await phonePage.locator('[data-testid="btn-clear-all"]').tap();
        await expect(
          phonePage.locator('[data-testid="clear-all-header"]'),
        ).toContainText(
          'All adjustment orders will be reset to default (Waive for builds, Keep for existing units).',
        );
        await recorder.recordStep(phonePage, '04_phone_winter_clear_all');
      } finally {
        await phoneCtx.close();
      }

      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    }
  });
});
