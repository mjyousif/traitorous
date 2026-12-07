import { describe, expect, it } from 'vitest';
import {
  defaultPace,
  describePace,
  paceProblem,
  paceSettings,
  sanitizePace,
  toggleVote,
} from './gamePace';

describe('a game pace (#436)', () => {
  it('starts long-term, three days for orders and a day for retreats and builds', () => {
    expect(paceSettings(defaultPace())).toEqual({
      mode: 'long',
      vote_minutes: [15, 20, 30],
      movement_minutes: 3 * 1440,
      retreat_minutes: 1440,
      adjustment_minutes: 1440,
      vote_window_seconds: 60,
    });
  });

  it('sends a live game its votes and minute lengths', () => {
    const pace = {
      ...defaultPace(),
      mode: 'live' as const,
      live: { votes: [10, 25, 60], retreats: 15, builds: 30 },
    };
    expect(paceSettings(pace)).toMatchObject({
      mode: 'live',
      vote_minutes: [10, 25, 60],
      retreat_minutes: 15,
      adjustment_minutes: 30,
    });
    expect(paceSettings({ ...pace, mode: 'off' }).mode).toBe('off');
  });

  it('keeps vote lengths in order and needs exactly three', () => {
    expect(toggleVote([10, 30], 20)).toEqual([10, 20, 30]);
    expect(toggleVote([10, 20, 30], 20)).toEqual([10, 30]);
    const live = { ...defaultPace(), mode: 'live' as const };
    expect(paceProblem(live)).toBeNull();
    expect(paceProblem({ ...live, live: { ...live.live, votes: [10] } })).toBe(
      'Pick 3 vote lengths for a live game.',
    );
    // A long-term game has no vote, so its unused picks do not matter.
    expect(
      paceProblem({ ...live, mode: 'long', live: { ...live.live, votes: [] } }),
    ).toBeNull();
  });

  it('resets anything stored that the page does not offer', () => {
    expect(
      sanitizePace({
        mode: 'live',
        live: { votes: [10, 10, 25, 60], retreats: 15, builds: 7 },
        long: { orders: 9, retreats: 2, builds: '3' },
      }),
    ).toEqual({
      mode: 'live',
      live: { votes: [10, 25, 60], retreats: 15, builds: 5 },
      long: { orders: 3, retreats: 2, builds: 1 },
    });
    expect(sanitizePace({ mode: 'weekly' })).toEqual(defaultPace());
    expect(sanitizePace('long')).toEqual(defaultPace());
  });

  it('describes each pace in a line', () => {
    expect(describePace(paceSettings(defaultPace()))).toEqual({
      label: 'Long-term',
      detail:
        'Orders 3 days, Retreats 1 day, Builds 1 day. Players can ask for another day or a pause.',
    });
    expect(
      describePace({ ...paceSettings(defaultPace()), mode: 'live' }).label,
    ).toBe('Live');
    expect(describePace(null).label).toBe('No clock');
  });
});
