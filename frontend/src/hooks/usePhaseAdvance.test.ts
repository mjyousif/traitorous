// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LAST_SEEN_TURNS_KEY } from '../utils/lastSeenTurns';
import {
  type UsePhaseAdvanceOptions,
  usePhaseAdvance,
} from './usePhaseAdvance';

const SPRING = 'Spring|1902|Movement';
const FALL = 'Fall|1902|Movement';

function watch(initial: Partial<UsePhaseAdvanceOptions> = {}) {
  const onAdvance = vi.fn();
  const base: UsePhaseAdvanceOptions = {
    enabled: true,
    gameId: 'mp_1',
    turnKey: SPRING,
    hypothetical: false,
    centres: ['ANK', 'CON'],
    onAdvance,
    ...initial,
  };
  const view = renderHook((p: UsePhaseAdvanceOptions) => usePhaseAdvance(p), {
    initialProps: base,
  });
  const to = (over: Partial<UsePhaseAdvanceOptions>) =>
    view.rerender({ ...base, ...over });
  return { onAdvance, to };
}

beforeEach(() => localStorage.clear());

describe('usePhaseAdvance', () => {
  it('reports a turn that changes while the board is open, once', () => {
    const { onAdvance, to } = watch();
    expect(onAdvance).not.toHaveBeenCalled();
    to({ turnKey: FALL, centres: ['ANK'] });
    to({ turnKey: FALL, centres: ['ANK'] });
    expect(onAdvance).toHaveBeenCalledTimes(1);
    expect(onAdvance).toHaveBeenCalledWith({
      gameId: 'mp_1',
      from: { season: 'Spring', year: 1902, phase: 'Movement' },
      previousCentres: ['ANK', 'CON'],
      returned: false,
    });
  });

  it('reports a phase that resolved while the player was away', () => {
    watch().to({ enabled: false });
    // Reopened later: the board has moved on since this browser last saw it.
    const { onAdvance } = watch({ turnKey: FALL });
    expect(onAdvance).toHaveBeenCalledTimes(1);
    expect(onAdvance.mock.calls[0][0]).toMatchObject({
      from: { season: 'Spring' },
      previousCentres: ['ANK', 'CON'],
      returned: true,
    });
  });

  it('says nothing on a first visit, or for the turn last seen', () => {
    expect(watch().onAdvance).not.toHaveBeenCalled();
    expect(watch().onAdvance).not.toHaveBeenCalled();
  });

  it('ignores turns stepped in Hypothetical Mode, but reports the real one on return', () => {
    const { onAdvance, to } = watch();
    to({ gameId: 'sbx_1', turnKey: FALL, hypothetical: true });
    to({
      gameId: 'sbx_1',
      turnKey: 'Spring|1903|Movement',
      hypothetical: true,
    });
    expect(onAdvance).not.toHaveBeenCalled();
    to({ gameId: 'mp_1', turnKey: FALL, hypothetical: false });
    expect(onAdvance).toHaveBeenCalledTimes(1);
    expect(onAdvance.mock.calls[0][0].returned).toBe(false);
  });

  it('treats a rollback as no advance', () => {
    const { onAdvance, to } = watch({ turnKey: FALL });
    to({ turnKey: SPRING });
    expect(onAdvance).not.toHaveBeenCalled();
  });

  it('ignores a remembered value a player edited into nonsense', () => {
    localStorage.setItem(
      LAST_SEEN_TURNS_KEY,
      JSON.stringify({ mp_1: { turn: 'yesterday', at: 'soon' } }),
    );
    expect(watch({ turnKey: FALL }).onAdvance).not.toHaveBeenCalled();
    localStorage.setItem(LAST_SEEN_TURNS_KEY, '{not json');
    expect(watch({ turnKey: FALL }).onAdvance).not.toHaveBeenCalled();
  });
});
