// @scenario surrender
// @description Surrendering a seat in a live match: England surrenders from Game Settings and stays to watch (units in Civil Disorder taking no orders on the map or from the server, Finalize replaced by a Civil Disorder note, press read-only, no Surrender in the menu; the same seat on a phone), Germany on a phone opens the dialog and keeps the position, then surrenders and leaves for the lobby, and the host sees both countries marked CD in the standings.
import { expect, type Page, test } from '@playwright/test';
import { ScenarioRecorder } from './helpers';
import { createMatch, openMatchIn, type Player, postSeatOrder } from './match';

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
  test('surrender and watch, keep the position, then surrender and leave', async ({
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

      // 2. Surrender and stay to watch: the units stand in Civil Disorder.
      await dialog
        .getByRole('button', { name: /Surrender \(Spectate\)/ })
        .click();
      await expect(england.getByTestId('toast-banner')).toContainText(
        'Units stand in Civil Disorder.',
      );
      await expect(england.getByTestId('surrender-modal')).toHaveCount(0);
      // The server refuses the surrendered seat's orders.
      await expect(
        postSeatOrder(ENGLAND, gameId, {
          unit_id: 'ENG_F_LON',
          unit_type: 'F',
          origin: 'LON',
          order_type: 'HOLD',
        }),
      ).rejects.toThrow(/\(403\).*Civil Disorder/);
      // So the board offers none: the units take no clicks, and Finalize says why it is off.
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
      const finalize = england.getByTestId('btn-finalize-orders');
      await expect(finalize).toBeDisabled();
      await expect(finalize).toHaveText('Units in Civil Disorder');
      await expect(
        england
          .getByText('You surrendered, so you can read press but not send it.')
          .first(),
      ).toBeAttached();
      await england.getByTestId('game-settings-trigger').click();
      await expect(england.getByTestId('game-settings-surrender')).toHaveCount(
        0,
      );
      await england.keyboard.press('Escape');
      await rec.recordStep(england, '02_surrendered_watching');

      // 2b. The same seat on a phone: the sheet's button says Civil Disorder, and a tap on a
      //     unit selects nothing.
      const englandPhone = await openMatchIn(browser, ENGLAND, gameId, true);
      rec.attachListeners(englandPhone);
      const phoneFinalize = englandPhone.getByTestId('btn-finalize-orders');
      await expect(phoneFinalize).toBeDisabled();
      await expect(phoneFinalize).toHaveText('Civil Disorder');
      await englandPhone
        .locator('[data-testid="unit-token"][data-province="LON"]')
        .tap();
      await expect(
        englandPhone.locator(
          '[data-testid="unit-token"][data-selected="true"]',
        ),
      ).toHaveCount(0);
      await rec.recordStep(englandPhone, '02b_phone_surrendered_watching');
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

      rec.finalize('PASSED');
    } catch (err) {
      rec.finalize('FAILED');
      throw err;
    }
  });
});
