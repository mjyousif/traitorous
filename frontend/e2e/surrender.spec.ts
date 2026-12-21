// @scenario surrender
// @description Surrendering a seat in a live match: England surrenders from Game Settings and stays to watch as a spectator (seat freed, spectator bar shown with no Claim button, units taking no orders on the map or from the server, join refused with 403, no Surrender in the menu; the same on a phone), Germany on a phone opens the dialog and keeps the position, then surrenders and leaves for the lobby, the host sees both countries marked CD in the standings, and a new player claims England's freed seat.
import { expect, type Page, test } from './fixtures';
import { ScenarioRecorder } from './helpers';
import {
  api,
  createMatch,
  openMatchIn,
  type Player,
  postSeatOrder,
} from './match';

const stamp = Date.now().toString(36);
const player = (power: string, name: string): Player => ({
  id: `local_surrender_${power.toLowerCase()}_${stamp}`,
  email: `surrender.${power.toLowerCase()}.${stamp}@example.com`,
  name,
  power,
});
const FRANCE = player('FRANCE', 'Richelieu');
const ENGLAND = player('ENGLAND', 'Grey');
const GERMANY = player('GERMANY', 'Bülow');
const REPLACEMENT: Player = {
  id: `local_surrender_replacement_${stamp}`,
  email: `surrender.replacement.${stamp}@example.com`,
  name: 'Pitt',
  power: 'ENGLAND',
};

function standing(page: Page, country: string) {
  return page.getByTestId('power-standing-card').filter({ hasText: country });
}

async function openSurrender(page: Page, phone = false) {
  const press = (id: string) =>
    phone ? page.getByTestId(id).tap() : page.getByTestId(id).click();
  await press('game-settings-trigger');
  await press('game-settings-surrender');
  const dialog = page.getByTestId('surrender-modal');
  await expect(dialog).toContainText('SURRENDER SOVEREIGN COMMAND');
  return dialog;
}

test.describe('Scenario: Surrender', () => {
  test('surrender is final: spectate, phone leave, host standings, and replacement claim', async ({
    browser,
  }) => {
    const rec = new ScenarioRecorder('surrender');
    try {
      const gameId = await createMatch(`Capitulation ${stamp}`, FRANCE, [
        ENGLAND,
        GERMANY,
      ]);
      const host = await openMatchIn(browser, FRANCE, gameId);
      const england = await openMatchIn(browser, ENGLAND, gameId);
      const germany = await openMatchIn(browser, GERMANY, gameId, true);
      for (const page of [host, england, germany]) rec.attachListeners(page);

      // 1. England's own units are theirs to order before the surrender.
      const ownUnits = england.locator(
        '[data-testid="unit-token"][data-unit-power="ENGLAND"]',
      );
      await expect(ownUnits.first()).toHaveAttribute(
        'data-controllable',
        'true',
      );
      const dialog = await openSurrender(england);
      await expect(dialog).toContainText('Surrender & Leave England?');
      await rec.recordStep(england, '01_surrender_dialog');

      // 2. Surrender and stay to watch: England becomes a spectator, seat is freed, orders/join refused.
      await dialog
        .getByRole('button', { name: /Surrender \(Spectate\)/ })
        .click();
      await expect(england.getByTestId('toast-banner')).toContainText(
        'Units stand in Civil Disorder.',
      );
      await expect(england.getByTestId('surrender-modal')).toHaveCount(0);
      await expect(england.getByTestId('spectator-bar')).toBeVisible();
      await expect(england.getByTestId('spectator-claim')).toHaveCount(0);
      await expect(england.getByTestId('btn-finalize-orders')).toHaveCount(0);

      // The server refuses the surrendered player's orders and rejoin attempts.
      await expect(
        postSeatOrder(ENGLAND, gameId, {
          unit_id: 'ENG_F_LON',
          unit_type: 'F',
          origin: 'LON',
          order_type: 'HOLD',
        }),
      ).rejects.toThrow(/\(403\)/);
      await expect(
        api(ENGLAND, `/api/games/${gameId}/join`, {
          power: 'ENGLAND',
          user_id: ENGLAND.id,
          display_name: ENGLAND.name,
        }),
      ).rejects.toThrow(/\(403\)/);

      // Units take no clicks on the map.
      await expect(ownUnits).toHaveCount(3);
      for (const unit of await ownUnits.all()) {
        await expect(unit).toHaveAttribute('data-controllable', 'false');
      }
      await england
        .locator('[data-testid="unit-token"][data-province="LON"]')
        .click();
      await expect(
        england.locator('[data-testid="unit-token"][data-selected="true"]'),
      ).toHaveCount(0);
      await england.getByTestId('game-settings-trigger').click();
      await expect(england.getByTestId('game-settings-surrender')).toHaveCount(
        0,
      );
      await england.keyboard.press('Escape');
      await rec.recordStep(england, '02_surrendered_spectating');

      // 2b. Re-opening on a phone shows the same spectator view (no Claim button, no Finalize, taps ignored).
      const englandPhone = await openMatchIn(browser, ENGLAND, gameId, true);
      rec.attachListeners(englandPhone);
      await expect(englandPhone.getByTestId('spectator-bar')).toBeVisible();
      await expect(englandPhone.getByTestId('spectator-claim')).toHaveCount(
        0,
      );
      await expect(
        englandPhone.getByTestId('btn-finalize-orders'),
      ).toHaveCount(0);
      await englandPhone
        .locator('[data-testid="unit-token"][data-province="LON"]')
        .tap();
      await expect(
        englandPhone.locator(
          '[data-testid="unit-token"][data-selected="true"]',
        ),
      ).toHaveCount(0);
      await rec.recordStep(englandPhone, '02b_phone_surrendered_spectating');
      await englandPhone.context().close();

      // 3. The host sees England in Civil Disorder.
      await expect(
        standing(host, 'England').locator('[data-status="surrendered"]'),
      ).toBeVisible();
      await rec.recordStep(host, '03_host_sees_england_cd');

      // 4. On a phone Germany opens the dialog and keeps the position.
      let phoneDialog = await openSurrender(germany, true);
      await rec.recordStep(germany, '04_phone_surrender_dialog');
      await phoneDialog
        .getByRole('button', { name: 'Cancel & Keep Position' })
        .tap();
      await expect(germany.getByTestId('surrender-modal')).toHaveCount(0);
      await expect(
        germany
          .locator('[data-testid="unit-token"][data-unit-power="GERMANY"]')
          .first(),
      ).toHaveAttribute('data-controllable', 'true');
      await rec.recordStep(germany, '05_phone_kept_position');

      // 5. Then surrenders and leaves: back to the lobby, and the host sees Germany in CD too.
      phoneDialog = await openSurrender(germany, true);
      await phoneDialog
        .getByRole('button', { name: /Surrender & Leave Game/ })
        .tap();
      await expect(germany.getByTestId('toast-banner')).toContainText(
        'Surrendered command of Germany and left match.',
      );
      await expect(germany.locator('[data-testid="unit-token"]')).toHaveCount(
        0,
      );
      await rec.recordStep(germany, '06_phone_left_for_lobby');
      await expect(
        standing(host, 'Germany').locator('[data-status="surrendered"]'),
      ).toBeVisible();
      await rec.recordStep(host, '07_host_sees_both_cd');

      // 6. A different player can claim England's freed seat from the Watching bar and command its units.
      const replacement = await openMatchIn(browser, REPLACEMENT, gameId);
      rec.attachListeners(replacement);
      await replacement
        .getByRole('button', { name: "Show England's units" })
        .click();
      await replacement.getByTestId('spectator-claim').click();
      await expect(
        replacement
          .locator('[data-testid="unit-token"][data-unit-power="ENGLAND"]')
          .first(),
      ).toHaveAttribute('data-controllable', 'true');
      await expect(
        replacement.getByTestId('btn-finalize-orders'),
      ).toBeEnabled();
      await rec.recordStep(replacement, '08_replacement_claims_england');
      await replacement.context().close();

      rec.finalize('PASSED');
    } catch (err) {
      rec.finalize('FAILED');
      throw err;
    }
  });
});
