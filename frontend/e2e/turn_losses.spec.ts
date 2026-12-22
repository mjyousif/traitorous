// @scenario losses
// @order 6
// @description What a retreat and a winter tell the player: a fleet destroyed with no retreat, the Retreat menu, disbands and builds not yet chosen, a waived centre, and the units a winter took, on desktop and phone.
import { expect, type Page, test } from './fixtures';
import { ScenarioRecorder, sheetSnap } from './helpers';
import {
  api,
  createMatch,
  openMatchIn,
  type Player,
  postSeatOrder,
} from './match';

// A run's own players: a reused local server still holds the games of earlier runs.
const RUN_TAG = Date.now().toString(36);

const FRANCE: Player = {
  id: `local_losses_france_${RUN_TAG}`,
  email: 'losses.france@example.com',
  name: 'Fiona',
  power: 'FRANCE',
};
const ENGLAND: Player = {
  id: `local_losses_england_${RUN_TAG}`,
  email: 'losses.england@example.com',
  name: 'Edgar',
  power: 'ENGLAND',
};
/** Still owes a build in the hard winter, so France's finalizing does not end the turn. */
const GERMANY: Player = {
  id: `local_losses_germany_${RUN_TAG}`,
  email: 'losses.germany@example.com',
  name: 'Greta',
  power: 'GERMANY',
};

interface Board {
  season: string;
  phase: string;
  /** Each piece as "A PAR" or "F BRE", by power. */
  units: Record<string, string[]>;
  centers: Record<string, string[]>;
}

const pieceId = (power: string, piece: string) =>
  `${power.slice(0, 3)}_${piece.replace(' ', '_')}`;

/** A match between the three, with this board put in place by its host and the notice read. */
async function matchWithBoard(name: string, board: Board): Promise<string> {
  const gameId = await createMatch(`${name} ${RUN_TAG}`, FRANCE, [
    ENGLAND,
    GERMANY,
  ]);
  const { state: start } = await api(
    FRANCE,
    `/api/game?game_id=${gameId}`,
  );
  await api(FRANCE, `/api/admin/board-edit?game_id=${gameId}`, {
    expected_revision: start.board_revision,
    expected_season: start.season,
    expected_year: start.year,
    expected_phase: start.phase,
    units: Object.entries(board.units).flatMap(([power, pieces]) =>
      pieces.map((piece) => ({
        id: pieceId(power, piece),
        power,
        unit_type: piece.slice(0, 1),
        province: piece.slice(2),
      })),
    ),
    ownership: Object.fromEntries(
      Object.entries(board.centers).flatMap(([power, homes]) =>
        homes.map((home) => [home, power]),
      ),
    ),
  });
  if (board.season !== start.season)
    await api(FRANCE, `/api/admin/set-turn?game_id=${gameId}`, {
      season: board.season,
      year: start.year,
      phase: board.phase,
    });
  for (const player of [FRANCE, ENGLAND, GERMANY])
    await api(player, `/api/admin/acknowledge?game_id=${gameId}`, {});
  return gameId;
}

async function raiseSheet(page: Page, snap: 'half' | 'full') {
  const handle = page.getByTestId('bottom-sheet-handle');
  await handle.tap();
  await expect.poll(() => sheetSnap(page)).toBe('half');
  if (snap === 'full') {
    await handle.tap();
    await expect.poll(() => sheetSnap(page)).toBe('full');
  }
}

const token = (page: Page, id: string) =>
  page.locator(`[data-testid="unit-token"][data-unit-id="${id}"]`);
const buildSlot = (page: Page, home: string) =>
  page.locator(`[data-testid="build-token"][data-home-province="${home}"]`);

test.describe('Units lost in retreats and winter', () => {
  test('says which unit was destroyed, and lights Retreat when it is pressed', async ({ browser }) => {
    const recorder = new ScenarioRecorder('losses_retreat');
    try {
      const gameId = await matchWithBoard('Lost fleet', {
        season: 'Spring',
        phase: 'Movement',
        units: {
          FRANCE: ['F BRE', 'A MAR', 'A PIC', 'A GAS'],
          ENGLAND: ['F ENG', 'F MAO', 'A BUR', 'A PIE'],
        },
        centers: { FRANCE: ['PAR', 'MAR', 'BRE'], ENGLAND: ['LON', 'EDI', 'LVP'] },
      });
      const order = (piece: string, rest: Record<string, string>) =>
        postSeatOrder(ENGLAND, gameId, {
          unit_id: pieceId('ENGLAND', piece),
          unit_type: piece.slice(0, 1),
          origin: piece.slice(2),
          ...rest,
        });
      await order('F ENG', { order_type: 'MOVE', target: 'BRE' });
      await order('F MAO', { order_type: 'SUPPORT', aux_unit_origin: 'ENG', target: 'BRE' });
      await order('A BUR', { order_type: 'MOVE', target: 'MAR' });
      await order('A PIE', { order_type: 'SUPPORT', aux_unit_origin: 'BUR', target: 'MAR' });

      const page = await openMatchIn(browser, FRANCE, gameId);
      const phone = await openMatchIn(browser, FRANCE, gameId, true);
      for (const p of [page, phone]) recorder.attachListeners(p);

      await api(FRANCE, `/api/adjudicate?game_id=${gameId}`, {});
      const lost = 'Your fleet in Brest had no retreat and was destroyed.';
      for (const p of [page, phone])
        await expect(p.getByText(lost).first()).toBeVisible({ timeout: 20000 });
      await recorder.recordStep(phone, '01_phone_fleet_destroyed_toast');
      await expect(page.getByTestId('unit-loss-notice')).toContainText(lost);
      await recorder.recordStep(page, '02_fleet_destroyed_notice');

      await token(page, 'FRA_A_MAR').click();
      const menu = page.getByTestId('unit-floating-menu');
      const retreat = menu.getByRole('button', { name: 'Retreat', exact: true });
      const disband = menu.getByRole('button', { name: 'Disband', exact: true });
      await recorder.recordStep(page, '03_retreat_menu_opened');
      await expect(retreat).not.toHaveAttribute('data-state', /./);
      await expect(disband).not.toHaveAttribute('data-state', /./);
      await retreat.click();
      await expect(retreat).toHaveAttribute('data-state', 'active');
      await expect(disband).not.toHaveAttribute('data-state', /./);
      await expect(menu).toContainText('Click a green province to Retreat');
      await recorder.recordStep(page, '04_retreat_menu_pressed');

      await token(phone, 'FRA_A_MAR').tap();
      const bar = phone.getByTestId('unit-docked-bar');
      await bar.getByRole('button', { name: 'Retreat', exact: true }).tap();
      await recorder.recordStep(phone, '05_phone_retreat_bar_pressed');
      await bar.getByTestId('floating-close-btn').tap();
      await raiseSheet(phone, 'half');
      await expect(phone.getByTestId('unit-loss-notice')).toContainText(lost);
      await recorder.recordStep(phone, '06_phone_fleet_destroyed_notice');
      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    }
  });

  test('leaves disbands open until picked, and says what the winter took', async ({ browser }) => {
    const recorder = new ScenarioRecorder('losses_disbands');
    try {
      const gameId = await matchWithBoard('Hard winter', {
        season: 'Winter',
        phase: 'Adjustments',
        units: {
          FRANCE: ['A PAR', 'A MUN', 'F MAO', 'A SPA'],
          ENGLAND: ['F LON', 'F EDI', 'A LVP'],
          GERMANY: ['A KIE'],
        },
        centers: {
          FRANCE: ['PAR', 'MAR'],
          ENGLAND: ['LON', 'EDI', 'LVP', 'BRE'],
          GERMANY: ['KIE', 'BER'],
        },
      });
      const page = await openMatchIn(browser, FRANCE, gameId);
      const phone = await openMatchIn(browser, FRANCE, gameId, true);
      const england = await openMatchIn(browser, ENGLAND, gameId);
      for (const p of [page, phone, england]) recorder.attachListeners(p);

      // Nothing is picked, so no unit is lit as kept.
      const box = page.getByTestId('macro-phase-context-box');
      await recorder.recordStep(page, '01_disbands_not_chosen');
      await expect(page.locator('[data-testid="btn-adjustment-keep"][data-active="true"]')).toHaveCount(0);
      await raiseSheet(phone, 'full');
      await recorder.recordStep(phone, '02_phone_disbands_not_chosen');

      // England is owed a build and has nowhere to put it.
      await recorder.recordStep(england, '03_build_owed_no_open_home');
      await expect(england.getByTestId('macro-phase-context-box')).toContainText(
        'You are owed 1 build, but have no open home center to build in.',
      );

      await page.getByTestId('btn-finalize-orders').click();
      await expect(page.getByText(/the game disbands the units farthest from home/).first()).toBeVisible();
      await recorder.recordStep(page, '04_finalize_warns_who_is_disbanded');
      await page.getByTestId('btn-sanity-force-confirm').click();
      await expect(box).toContainText('The game will disband 2 more units for you');
      await recorder.recordStep(page, '05_finalized_game_will_choose');

      for (const player of [ENGLAND, GERMANY])
        await api(player, `/api/finalize?game_id=${gameId}`, {
          power: player.power,
          force: true,
        });
      const notice = page.getByTestId('unit-loss-notice');
      await expect(notice).toContainText('disbanded', { timeout: 20000 });
      await recorder.recordStep(page, '06_spring_says_what_was_disbanded');
      await expect(phone.getByTestId('unit-loss-notice')).toContainText('disbanded', { timeout: 20000 });
      await recorder.recordStep(phone, '07_phone_spring_says_what_was_disbanded');
      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    }
  });

  test('marks a waived centre, and opens the phone on the centres to build in', async ({ browser }) => {
    const recorder = new ScenarioRecorder('losses_builds');
    try {
      const gameId = await matchWithBoard('Good winter', {
        season: 'Winter',
        phase: 'Adjustments',
        units: { FRANCE: ['A BEL', 'F POR'], ENGLAND: ['F LON', 'F EDI', 'A LVP'] },
        centers: {
          FRANCE: ['PAR', 'MAR', 'BRE', 'BEL', 'POR'],
          ENGLAND: ['LON', 'EDI', 'LVP'],
        },
      });
      const page = await openMatchIn(browser, FRANCE, gameId);
      const phone = await openMatchIn(browser, FRANCE, gameId, true);
      for (const p of [page, phone]) recorder.attachListeners(p);

      await recorder.recordStep(phone, '01_phone_opens_on_home_centres');
      for (const home of ['PAR', 'MAR', 'BRE'])
        await expect(buildSlot(phone, home)).toBeInViewport();

      await buildSlot(page, 'PAR').click();
      await page.getByTestId('unit-floating-menu').getByRole('button', { name: 'Waive', exact: true }).click();
      await expect(buildSlot(page, 'PAR')).toHaveAttribute('data-waived', 'true');
      await buildSlot(page, 'BRE').click();
      await page.getByTestId('unit-floating-menu').getByRole('button', { name: '+ Fleet' }).click();
      await recorder.recordStep(page, '02_paris_waived_on_the_map');
      await expect(buildSlot(phone, 'PAR')).toHaveAttribute('data-waived', 'true', { timeout: 20000 });
      await recorder.recordStep(phone, '03_phone_paris_waived_on_the_map');

      // Paris was left empty on purpose, so only Marseilles is unused.
      await page.getByTestId('btn-finalize-orders').click();
      await expect(page.getByTestId('btn-sanity-force-confirm')).toBeVisible();
      await recorder.recordStep(page, '04_finalize_counts_only_the_unused_build');
      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    }
  });
});
