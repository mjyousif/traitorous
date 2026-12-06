// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Unit } from '../../../types/diplomacy';
import {
  type UseMapSelectionOptions,
  useMapSelection,
} from './useMapSelection';

const FRA_A_PAR: Unit = {
  id: 'FRA_A_PAR',
  power: 'FRANCE',
  unit_type: 'A',
  province: 'PAR',
  coast: null,
  is_dislodged: false,
};
const ENG_F_LON: Unit = {
  id: 'ENG_F_LON',
  power: 'ENGLAND',
  unit_type: 'F',
  province: 'LON',
  coast: null,
  is_dislodged: false,
};

const options = (
  over: Partial<UseMapSelectionOptions> = {},
): UseMapSelectionOptions => ({
  selectedUnitId: null,
  orders: {},
  unitsById: { FRA_A_PAR, ENG_F_LON },
  provinces: {},
  retreats: null,
  activePower: 'FRANCE',
  sandboxMode: false,
  directEditActive: false,
  historyView: false,
  isAdjustmentPhase: false,
  isRetreatPhase: false,
  ...over,
});

describe('useMapSelection', () => {
  it('lets a player pick up only their own units in a match', () => {
    const { result } = renderHook(() => useMapSelection(options()));
    expect(result.current.canEditAnyPower).toBe(false);
    expect(result.current.canControl(FRA_A_PAR)).toBe(true);
    expect(result.current.canControl(ENG_F_LON)).toBe(false);
  });

  it('lets a sandbox player pick up every power’s units and build slots', () => {
    const { result } = renderHook(() =>
      useMapSelection(
        options({
          commandAllPowers: true,
          isAdjustmentPhase: true,
          selectedUnitId: 'BUILD_RUSSIA_STP',
          orders: {
            BUILD_RUSSIA_STP: {
              unit_id: 'BUILD_RUSSIA_STP',
              power: 'RUSSIA',
              unit_type: 'F',
              origin: 'STP',
              origin_coast: 'NC',
              order_type: 'BUILD',
              via_convoy: false,
              is_explicit: true,
            },
          },
        }),
      ),
    );
    expect(result.current.canEditAnyPower).toBe(true);
    expect(result.current.canControl(ENG_F_LON)).toBe(true);
    expect(result.current.selectedBuildProv).toBe('STP');
  });

  it('keeps a past turn read-only, even in a sandbox', () => {
    const { result } = renderHook(() =>
      useMapSelection(options({ commandAllPowers: true, historyView: true })),
    );
    expect(result.current.canEditAnyPower).toBe(false);
    expect(result.current.canControl(FRA_A_PAR)).toBe(false);
  });
});
