// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { getLoadedMapPack } from '../../../map/mapPackStore';
import { FRANCE_PROVINCES, unitAt } from '../../../test/mapFixtures';
import type { ProvinceInfo, Unit } from '../../../types/diplomacy';
import type { PieceStyle } from '../../../utils/displayPrefs';
import { getPieceArrowScale } from '../../MapPiece';
import { usePieceGeometry } from './usePieceGeometry';

const PROVINCES: Record<string, ProvinceInfo> = {
  ...FRANCE_PROVINCES,
  STP: {
    ...FRANCE_PROVINCES.BRE,
    id: 'STP',
    name: 'St. Petersburg',
    coasts: ['NC', 'SC'],
  },
};

function geometry(
  units: Unit[],
  pieceStyle: PieceStyle = 'compact',
  builds: Parameters<typeof usePieceGeometry>[0]['builds'] = null,
  dislodgedIds?: ReadonlySet<string>,
) {
  return renderHook(() =>
    usePieceGeometry({
      units,
      provinces: PROVINCES,
      pieceStyle,
      activePower: 'FRANCE',
      builds,
      dislodgedIds,
    }),
  ).result.current;
}

const A_PAR = unitAt('FRANCE', 'A', 'PAR');
const A_MAR = unitAt('FRANCE', 'A', 'MAR');
const A_BUR_GER = unitAt('GERMANY', 'A', 'BUR');
const A_BUR_OUT = unitAt('FRANCE', 'A', 'BUR', { is_dislodged: true });

describe('usePieceGeometry', () => {
  it('indexes units by id, and by province apart from dislodged ones', () => {
    const g = geometry([A_PAR, A_BUR_GER, A_BUR_OUT]);
    expect(g.unitsById).toEqual({
      [A_PAR.id]: A_PAR,
      [A_BUR_GER.id]: A_BUR_GER,
      [A_BUR_OUT.id]: A_BUR_OUT,
    });
    expect(g.unitsByProv).toEqual({ PAR: A_PAR, BUR: A_BUR_GER });
    expect(g.dislodgedByProv).toEqual({ BUR: A_BUR_OUT });
  });

  it("puts a piece where the active style's layout says", () => {
    const { layout, provinceGeometry } = getLoadedMapPack();
    const g = geometry([], 'compact');
    expect(g.getProvincePoint('PAR')).toEqual(
      layout.PAR?.unit ?? provinceGeometry.PAR.unitPos,
    );
    expect(g.arrowScale).toBe(getPieceArrowScale('compact'));
  });

  it("puts a fleet on its coast's own point, and an unknown province mid-map", () => {
    const { provinceGeometry, centerX, centerY } = getLoadedMapPack();
    const g = geometry([]);
    expect(g.getProvincePoint('STP', 'NC')).toEqual(
      provinceGeometry.STP.coastPositions?.NC,
    );
    expect(g.getProvincePoint('XYZ')).toEqual({ x: centerX, y: centerY });
  });

  it('steps a dislodged unit aside, but only while another unit holds its province', () => {
    const shared = geometry([A_BUR_GER, A_BUR_OUT]);
    const base = shared.getProvincePoint('BUR');
    const { dislodgeOffset } = shared.describePiece('BUR', null).frame;
    expect(shared.getUnitPoint(A_BUR_OUT)).toEqual({
      x: base.x + dislodgeOffset.x,
      y: base.y + dislodgeOffset.y,
    });
    expect(shared.getUnitPoint(A_BUR_GER)).toEqual(base);

    const alone = geometry([A_BUR_OUT]);
    expect(alone.getUnitPoint(A_BUR_OUT)).toEqual(base);
  });

  it("centres a phone's camera on the player's own units", () => {
    const g = geometry([A_PAR, A_MAR, A_BUR_GER]);
    const par = g.getProvincePoint('PAR');
    const mar = g.getProvincePoint('MAR');
    expect(g.startPoint).toEqual({
      x: (par.x + mar.x) / 2,
      y: (par.y + mar.y) / 2,
    });
    expect(geometry([A_BUR_GER]).startPoint).toBeNull();
  });

  it('starts on the open home centres while builds are owed (#988)', () => {
    const slots = (count: number, homes: string[]) =>
      geometry([A_BUR_OUT, A_PAR], 'compact', { FRANCE: { count, homes } });
    const g = slots(2, ['BRE', 'MAR']);
    const bre = g.getProvincePoint('BRE');
    const mar = g.getProvincePoint('MAR');
    expect(g.startPoint).toEqual({
      x: (bre.x + mar.x) / 2,
      y: (bre.y + mar.y) / 2,
    });
    expect(slots(-1, []).startPoint).toEqual(g.getProvincePoint('PAR'));
  });

  it('steps a unit aside when its id is in dislodgedIds on a past turn (#965)', () => {
    const g = geometry([A_BUR_GER], 'compact', null, new Set([A_BUR_GER.id]));
    const base = g.getProvincePoint('BUR');
    const { dislodgeOffset } = g.describePiece('BUR', null).frame;
    expect(g.getUnitPoint(A_BUR_GER)).toEqual({
      x: base.x + dislodgeOffset.x,
      y: base.y + dislodgeOffset.y,
    });
  });
});
