// @scenario clock_votes
// @alias votes
// @description The players' side of the turn clock, with four players: a live match's vote on the turn's length (a vote changed, a tie going to the longer length, the clock starting once everyone has voted), asking for 5 more minutes and taking it back until a supermajority adds them, and a long-term match paused by a supermajority's request and resumed once every player has readied up with the top bar's clock button (a ready-up undone first), keeping the time it had left. Desktop and phone.
import { type Browser, expect, type Page, test } from '@playwright/test';
import { ScenarioRecorder } from './helpers';
import { api, createMatch, openMatchIn, type Player } from './match';

const stamp = Date.now().toString(36);
const player = (power: string, name: string): Player => ({
  id: `local_votes_${power.toLowerCase()}_${stamp}`,
  email: `votes.${power.toLowerCase()}.${stamp}@example.com`,
  name,
  power,
});
const FRANCE = player('FRANCE', 'Fouché');
const ENGLAND = player('ENGLAND', 'Pitt');
const GERMANY = player('GERMANY', 'Bismarck');
const ITALY = player('ITALY', 'Cavour');

/** Opens the top bar's turn clock, if it is not open already. */
async function openClock(page: Page, phone = false) {
  const popover = page.getByTestId('top-bar-timer-popover');
  if ((await popover.count()) === 0) {
    const trigger = page.getByTestId('top-bar-timer-trigger');
    await (phone ? trigger.tap() : trigger.click());
  }
  await expect(popover).toBeVisible();
  return page.getByTestId('phase-timer-widget');
}

function voteButton(page: Page, label: RegExp) {
  return page
    .getByTestId('phase-timer-widget')
    .getByRole('button', { name: label });
}

async function openAll(browser: Browser, gameId: string) {
  const england = await openMatchIn(browser, ENGLAND, gameId);
  const germany = await openMatchIn(browser, GERMANY, gameId, true);
  return { england, germany };
}

test.describe('Scenario: Players vote on the turn clock', () => {
  test('a live vote, an extension and a long-term pause, each by the players', async ({
    browser,
  }) => {
    const rec = new ScenarioRecorder('clock_votes');
    try {
      // A live match: the clock opens with a vote at Start.
      const liveId = await createMatch(
        `Clock Votes ${stamp}`,
        FRANCE,
        [ENGLAND, GERMANY, ITALY],
        { clock: { mode: 'live' } },
      );
      const { england, germany } = await openAll(browser, liveId);
      rec.attachListeners(england);
      rec.attachListeners(germany);

      // 1. England votes for 30 minutes; the others are yet to vote.
      const widget = await openClock(england);
      await expect(
        widget.getByText('Vote on how long this turn should last:'),
      ).toBeVisible();
      await voteButton(england, /^30 min/).click();
      await expect(voteButton(england, /^30 min/)).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(voteButton(england, /^30 min/)).toContainText('1');
      await expect(widget).toContainText('Yet to vote:');
      await expect(widget).not.toContainText(/Yet to vote:.*England/);
      await rec.recordStep(england, '01_live_vote_cast');

      // 2. England changes the vote to 20: 30 loses its vote.
      await voteButton(england, /^20 min/).click();
      await expect(voteButton(england, /^20 min/)).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(voteButton(england, /^30 min/)).toHaveAttribute(
        'aria-pressed',
        'false',
      );
      await expect(voteButton(england, /^30 min/).locator('strong')).toHaveText(
        '0',
      );
      await rec.recordStep(england, '02_live_vote_changed');

      // 3. Germany votes 30 on a phone.
      await openClock(germany, true);
      await voteButton(germany, /^30 min/).tap();
      await expect(voteButton(germany, /^30 min/)).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await rec.recordStep(germany, '03_phone_vote');

      // 4. France votes 30 and Italy 20: a 2–2 tie goes to the longer length, and the clock
      //    starts once everyone has voted.
      await api(FRANCE, `/api/games/${liveId}/timer/vote`, {
        power: 'FRANCE',
        choice: '30',
      });
      await expect(voteButton(england, /^20 min/).locator('strong')).toHaveText(
        '1',
      );
      await api(ITALY, `/api/games/${liveId}/timer/vote`, {
        power: 'ITALY',
        choice: '20',
      });
      // The popover closes when the clock changes stage, so it is opened again.
      await expect(england.getByTestId('top-bar-timer-trigger')).toContainText(
        /^(30:00|29:\d\d)/,
      );
      await openClock(england);
      const extend = england.getByTestId('btn-timer-extend');
      await expect(extend).toContainText('5 Minutes (0/3)');
      await rec.recordStep(england, '04_tie_goes_to_30_minutes');

      // 5. Asking for more time, and taking it back, before three of the four ask.
      await extend.click();
      await expect(extend).toContainText('5 Minutes (1/3)');
      await expect(extend).toHaveAttribute('aria-pressed', 'true');
      await extend.click();
      await expect(extend).toContainText('5 Minutes (0/3)');
      await expect(extend).toHaveAttribute('aria-pressed', 'false');
      await extend.click();
      await expect(extend).toContainText('5 Minutes (1/3)');
      await openClock(germany, true);
      await germany.getByTestId('btn-timer-extend').tap();
      await expect(germany.getByTestId('btn-timer-extend')).toContainText(
        '5 Minutes (2/3)',
      );
      await rec.recordStep(germany, '05_phone_asks_for_time');
      await expect(extend).toContainText('5 Minutes (2/3)');
      await rec.recordStep(england, '06_two_of_three_asked');

      // 6. France's ask makes three: five minutes are added and the asks start over.
      await api(FRANCE, `/api/games/${liveId}/timer/extend`, {
        power: 'FRANCE',
        active: true,
      });
      await expect(england.getByTestId('top-bar-timer-trigger')).toContainText(
        /^3[45]:/,
      );
      await openClock(england);
      await expect(extend).toContainText('5 Minutes (0/3)');
      await rec.recordStep(england, '07_five_minutes_added');
      await england.context().close();
      await germany.context().close();

      // A long-term match: three days a phase, and a pause by request.
      const longId = await createMatch(
        `Clock Pause ${stamp}`,
        FRANCE,
        [ENGLAND, GERMANY, ITALY],
        {
          clock: {
            mode: 'long',
            movement_minutes: 3 * 24 * 60,
            retreat_minutes: 24 * 60,
            adjustment_minutes: 24 * 60,
          },
        },
      );
      const long = await openAll(browser, longId);
      rec.attachListeners(long.england);
      rec.attachListeners(long.germany);

      // 7. England and Germany ask to pause; France's ask makes three of four.
      await openClock(long.england);
      const pause = long.england.getByTestId('btn-timer-pause');
      await expect(
        long.england.getByTestId('phase-timer-widget'),
      ).toContainText(/Ends \w{3} /);
      await pause.click();
      await expect(pause).toContainText('Pause (1/3)');
      await openClock(long.germany, true);
      await long.germany.getByTestId('btn-timer-pause').tap();
      await expect(long.germany.getByTestId('btn-timer-pause')).toContainText(
        'Pause (2/3)',
      );
      await rec.recordStep(long.england, '08_long_term_pause_asked');
      await api(FRANCE, `/api/games/${longId}/timer/pause`, {
        power: 'FRANCE',
        active: true,
      });
      // While the players' pause holds, the top bar's clock is the Ready Up button.
      const trigger = long.england.getByTestId('top-bar-timer-trigger');
      await expect(trigger).toContainText('Ready Up');
      await expect(trigger).toHaveAttribute('data-needs-ready', 'true');
      await expect(
        long.england.getByTestId('top-bar-timer-popover'),
      ).toHaveCount(0);
      await rec.recordStep(long.england, '09_paused_by_players');

      // 8. England readies up, takes it back and readies again; Germany readies on the phone.
      await trigger.click();
      await expect(trigger).toHaveAttribute('aria-pressed', 'true');
      await expect(
        long.england.getByTestId('top-bar-timer-check'),
      ).toBeVisible();
      await rec.recordStep(long.england, '10_ready');
      await trigger.click();
      await expect(trigger).toContainText('Ready Up');
      await expect(trigger).toHaveAttribute('aria-pressed', 'false');
      await trigger.click();
      await expect(trigger).toHaveAttribute('aria-pressed', 'true');
      const phoneTrigger = long.germany.getByTestId('top-bar-timer-trigger');
      await expect(phoneTrigger).toContainText('Ready Up');
      await phoneTrigger.tap();
      await expect(phoneTrigger).toHaveAttribute('aria-pressed', 'true');
      await rec.recordStep(long.germany, '11_phone_ready');
      const { state: paused } = await api(
        ENGLAND,
        `/api/game?game_id=${longId}`,
      );
      expect(paused.timer.stage).toBe('paused');
      expect([...paused.timer.ready_powers].sort()).toEqual([
        'ENGLAND',
        'GERMANY',
      ]);

      // 9. Once all four are ready the clock runs again, with the days it had left.
      for (const p of [FRANCE, ITALY]) {
        await api(p, `/api/games/${longId}/timer/ready`, {
          power: p.power,
          active: true,
        });
      }
      await expect(trigger).toContainText(/^(3d 0:00:|2d 23:5\d:)/);
      await openClock(long.england);
      await expect(
        long.england.getByTestId('phase-timer-widget'),
      ).toContainText(/Ends \w{3} /);
      await expect(long.england.getByTestId('btn-timer-pause')).toContainText(
        'Pause (0/3)',
      );
      await rec.recordStep(long.england, '12_resumed_with_time_left');
      await openClock(long.germany, true);
      await rec.recordStep(long.germany, '13_phone_resumed');

      rec.finalize('PASSED');
    } catch (err) {
      rec.finalize('FAILED');
      throw err;
    }
  });
});
