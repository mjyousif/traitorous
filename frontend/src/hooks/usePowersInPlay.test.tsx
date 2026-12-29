// @vitest-environment jsdom

import { render, renderHook, screen } from '@testing-library/react';
import type React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { PressRecipientBar } from '../components/tools/press/PressRecipientBar';
import type { GameState } from '../types/diplomacy';
import { getSupplyCenterCounts } from '../utils/gameOverHelpers';
import { rankPowers } from '../utils/powerHelpers';
import { powersInPlay } from '../utils/powersInPlay';
import { MatchRulesContext } from './useMatchRules';
import { usePowersInPlay } from './usePowersInPlay';

const OUT = ['ITALY', 'GERMANY'];
const sittingOut = ({ children }: { children: React.ReactNode }) => (
  <MatchRulesContext.Provider
    value={{
      inactive: OUT,
      customStart: false,
      setupTurn: false,
      endYear: null,
    }}
  >
    {children}
  </MatchRulesContext.Provider>
);

describe('powersInPlay', () => {
  it("keeps the map's order and drops the countries left out", () => {
    expect(
      powersInPlay(['ENGLAND', 'GERMANY', 'FRANCE', 'ITALY'], OUT),
    ).toEqual(['ENGLAND', 'FRANCE']);
    expect(powersInPlay(['ENGLAND', 'FRANCE'], undefined)).toEqual([
      'ENGLAND',
      'FRANCE',
    ]);
  });
});

describe('usePowersInPlay', () => {
  it('lists every power outside a game, and drops the open game’s left-out ones', () => {
    const all = renderHook(() => usePowersInPlay()).result.current;
    expect(all).toContain('ITALY');
    const inPlay = renderHook(() => usePowersInPlay(), { wrapper: sittingOut })
      .result.current;
    expect(inPlay).toEqual(all.filter((p) => !OUT.includes(p)));
  });

  it('keeps a country left out off the press recipients', () => {
    render(
      <PressRecipientBar
        viewer="FRANCE"
        recipients={[]}
        unreadByThread={{}}
        onSelectPublic={vi.fn()}
        onTogglePower={vi.fn()}
      />,
      { wrapper: sittingOut },
    );
    expect(screen.getByTestId('press-recipient-ENGLAND')).toBeInTheDocument();
    expect(screen.queryByTestId('press-recipient-ITALY')).toBeNull();
    expect(screen.queryByTestId('press-recipient-GERMANY')).toBeNull();
  });
});

describe('rankPowers', () => {
  it('ranks only the countries it is given', () => {
    const ranked = rankPowers({ FRANCE: 3 }, { FRANCE: 3 }, [
      'ENGLAND',
      'FRANCE',
    ]);
    expect(ranked.map((r) => r.power)).toEqual(['FRANCE', 'ENGLAND']);
  });
});

describe('getSupplyCenterCounts', () => {
  it('leaves countries that sat out off the standings', () => {
    const state = {
      map_id: 'europe_1901',
      ownership: { PAR: 'FRANCE' },
      rules: { press: 'full', inactive_powers: OUT },
    } as unknown as GameState;
    const powers = getSupplyCenterCounts(state, {}).map((s) => s.power);
    expect(powers).toContain('FRANCE');
    expect(powers).not.toContain('ITALY');
    expect(powers).not.toContain('GERMANY');
  });
});
