// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { buildLoadedMapPack } from '../../map/buildMapLayout';
import { getLoadedMapPack, setLoadedMapPack } from '../../map/mapPackStore';
import type { BoardPreview } from '../../types/diplomacy';
import type { LoadedMapPack } from '../../types/mapPack';
import { MiniMap } from './MiniMap';

const BOARD: BoardPreview = {
  ownership: { PAR: 'FRANCE', BUR: 'FRANCE', MUN: 'GERMANY' },
  units: [
    { power: 'FRANCE', unit_type: 'A', province: 'PAR' },
    { power: 'FRANCE', unit_type: 'F', province: 'BRE' },
    { power: 'GERMANY', unit_type: 'A', province: 'MUN' },
  ],
};

const province = (id: string) =>
  screen.getByTestId('mini-map').querySelector(`[data-province-id="${id}"]`);

describe('MiniMap', () => {
  it('draws every land province and outlines every sea, named for a screen reader', () => {
    render(<MiniMap board={BOARD} label="Board of Vienna" />);
    const map = screen.getByRole('img', { name: 'Board of Vienna' });
    expect(map).toHaveAttribute('data-has-board', 'true');
    expect(
      map.querySelectorAll('[data-province-id]:not([data-sea])'),
    ).toHaveLength(56);
    expect(map.querySelectorAll('[data-sea="true"]')).toHaveLength(19);
    expect(province('PAR')).not.toHaveAttribute('data-sea');
    expect(province('NTH')).toHaveAttribute('data-sea', 'true');
    expect(province('MAO')).toHaveAttribute('data-sea', 'true');
  });

  it('draws land nobody can enter, Switzerland included, apart from neutral land', () => {
    render(<MiniMap board={BOARD} label="Board" />);
    const map = screen.getByTestId('mini-map');
    const ids = [...map.querySelectorAll('[data-impassable-id]')].map((el) =>
      el.getAttribute('data-impassable-id'),
    );
    expect(ids).toEqual(
      expect.arrayContaining(['iceland', 'ireland', 'swiss', 'cyprus']),
    );
    // Switzerland is not also drawn as a parchment province.
    expect(province('SWI')).toBeNull();
    // They share one flat fill, which is not the neutral parchment of a playable province.
    expect(map.querySelectorAll('pattern')).toHaveLength(0);
    expect(map.querySelectorAll('[fill^="url("]')).toHaveLength(0);
  });

  it("leans to the edge's colour on a map whose land is painted, dim inside", () => {
    const base = getLoadedMapPack();
    const draw = (painted: boolean) => {
      const pack = structuredClone(base);
      pack.powerMeta.FRANCE.fillColor = '#203040';
      pack.powerStyles.FRANCE = {
        ...pack.powerStyles.FRANCE,
        fillColor: '#203040',
        washColor: '#2a6384',
      };
      if (painted) pack.style.theme.landPaint = { washWidth: 12 };
      setLoadedMapPack(pack);
      const { unmount } = render(<MiniMap board={BOARD} label="Board" />);
      const fill = province('PAR')?.getAttribute('fill');
      unmount();
      return fill;
    };
    try {
      expect(draw(true)).toBe('rgb(40, 86, 115)');
      expect(draw(false)).not.toBe(draw(true));
    } finally {
      setLoadedMapPack(base);
    }
  });

  it('lays the board stripes over impassable land only when asked', () => {
    render(<MiniMap board={BOARD} stripedLand label="Board" />);
    const map = screen.getByTestId('mini-map');
    expect(map.querySelectorAll('pattern')).toHaveLength(1);
    const patternId = map.querySelector('pattern')?.getAttribute('id');
    const striped = map.querySelectorAll(`[fill="url(#${patternId})"]`);
    expect(striped.length).toBeGreaterThan(0);
    expect(striped).toHaveLength(
      map.querySelectorAll('[data-impassable-id]').length / 2,
    );
  });

  it('draws the seas under the land and never gives one an owner', () => {
    render(<MiniMap board={BOARD} label="Board" />);
    const ids = [
      ...screen.getByTestId('mini-map').querySelectorAll('[data-province-id]'),
    ];
    const lastSea = ids
      .map((el) => el.hasAttribute('data-sea'))
      .lastIndexOf(true);
    const firstLand = ids.findIndex((el) => !el.hasAttribute('data-sea'));
    expect(lastSea).toBeLessThan(firstLand);
    expect(province('NTH')).not.toHaveAttribute('data-owner');
  });

  it('colours a province by its owner and leaves the rest parchment', () => {
    render(<MiniMap board={BOARD} label="Board" />);
    expect(province('PAR')).toHaveAttribute('data-owner', 'FRANCE');
    expect(province('MUN')).toHaveAttribute('data-owner', 'GERMANY');
    expect(province('SPA')).not.toHaveAttribute('data-owner');
    const fill = (id: string) => province(id)?.getAttribute('fill');
    expect(fill('PAR')).toBe(fill('BUR'));
    expect(fill('PAR')).not.toBe(fill('MUN'));
    expect(fill('PAR')).not.toBe(fill('SPA'));
    expect(fill('SPA')).toBe(fill('POR'));
  });

  it('draws a circle per army and a pentagon per fleet, and rings the viewer own units', () => {
    render(<MiniMap board={BOARD} viewerPower="FRANCE" label="Board" />);
    const units = screen.getAllByTestId('mini-map-unit');
    expect(units.map((u) => u.tagName.toLowerCase())).toEqual([
      'circle',
      'polygon',
      'circle',
    ]);
    // A pentagon has five points, and no unit carries a letter or an icon.
    expect(units[1].getAttribute('points')?.split(' ')).toHaveLength(5);
    expect(units.every((u) => u.textContent === '')).toBe(true);
    expect(units.map((u) => u.getAttribute('data-mine'))).toEqual([
      'true',
      'true',
      null,
    ]);
  });

  it('rings no unit when the viewer holds no seat', () => {
    render(<MiniMap board={BOARD} label="Board" />);
    expect(
      screen
        .getAllByTestId('mini-map-unit')
        .every((u) => !u.hasAttribute('data-mine')),
    ).toBe(true);
  });

  it('leaves the units off a thumbnail', () => {
    render(<MiniMap board={BOARD} showUnits={false} label="Board" />);
    expect(screen.queryByTestId('mini-map-unit')).toBeNull();
    expect(province('PAR')).toHaveAttribute('data-owner', 'FRANCE');
  });

  it('draws the bare map when a game has no board yet', () => {
    render(<MiniMap board={null} label="Board" />);
    const map = screen.getByTestId('mini-map');
    expect(map).toHaveAttribute('data-has-board', 'false');
    expect(map.querySelectorAll('[data-owner]')).toHaveLength(0);
    expect(screen.queryByTestId('mini-map-unit')).toBeNull();
  });

  it('skips a unit in a province the map does not know', () => {
    render(
      <MiniMap
        board={{
          ownership: {},
          units: [{ power: 'ITALY', unit_type: 'A', province: 'XXX' }],
        }}
        label="Board"
      />,
    );
    expect(screen.queryByTestId('mini-map-unit')).toBeNull();
  });

  describe('a map look', () => {
    const europePack = getLoadedMapPack('europe_1901');

    afterEach(() => {
      setLoadedMapPack(europePack);
    });

    it('keeps its own sage under the seas when the look names no sea backdrop', () => {
      render(<MiniMap board={BOARD} label="Board" />);
      expect(screen.getByTestId('mini-map').style.background).toBe('');
      // Each sea carries the look's own sea colour, which the stylesheet no longer overrides.
      expect(province('NTH')).toHaveAttribute(
        'fill',
        europePack.style.theme.seaFill,
      );
    });

    it("lays the seas over the look's sea backdrop, as the board lays them over its art", () => {
      setLoadedMapPack({
        ...europePack,
        style: {
          ...europePack.style,
          theme: {
            ...europePack.style.theme,
            seaFill: '#1b1611',
            seaBackdrop: '#1d1711',
          },
        },
      });
      render(<MiniMap board={BOARD} label="Board" />);
      expect(screen.getByTestId('mini-map').style.background).toBe(
        'rgb(29, 23, 17)',
      );
      expect(province('NTH')).toHaveAttribute('fill', '#1b1611');
    });

    it("paints impassable land in the look's stone, and the stylesheet's pale stone without one", () => {
      const stone = () =>
        screen
          .getByTestId('mini-map-impassable')
          .querySelector<SVGElement>('[data-impassable-id]');
      const { unmount } = render(<MiniMap board={BOARD} label="Board" />);
      expect(stone()?.style.fill).toBe('');
      unmount();
      setLoadedMapPack({
        ...europePack,
        style: {
          ...europePack.style,
          theme: { ...europePack.style.theme, impassableFill: '#4a4134' },
        },
      });
      render(<MiniMap board={BOARD} label="Board" />);
      expect(stone()?.style.fill).toBe('rgb(74, 65, 52)');
    });
  });

  describe('Multi-map MiniMap rendering', () => {
    const europePack = getLoadedMapPack('europe_1901');

    afterEach(() => {
      setLoadedMapPack(europePack);
    });

    it('renders two different mapIds simultaneously and synthesizes impassables cleanly', () => {
      const typo = {
        fontStyle: 'normal' as const,
        fontWeight: 600,
        uppercase: false,
        halo: false,
      };
      const altPack: LoadedMapPack = buildLoadedMapPack({
        manifest: {
          schemaVersion: 1,
          id: 'alt_minimap',
          version: '1.0.0',
          name: 'Alt MiniMap',
          viewBox: { x: 0, y: 0, width: 200, height: 200 },
          victoryCenters: 2,
          startSeason: 'Spring',
          startYear: 800,
          layers: { nodes: 'n', geometry: 'g', style: 's', art: {} },
        },
        nodes: {
          powers: [
            {
              id: 'ATHENS',
              name: 'Athens',
              shortName: 'Athens',
              adjective: 'Athenian',
            },
            {
              id: 'SPARTA',
              name: 'Sparta',
              shortName: 'Sparta',
              adjective: 'Spartan',
            },
          ],
          provinces: {
            ATH: {
              id: 'ATH',
              name: 'Attica',
              type: 'LAND',
              isSupplyCenter: true,
              homePower: 'ATHENS',
              coasts: [],
              armyAdj: [],
              fleetAdj: {},
            },
            OLY: {
              id: 'OLY',
              name: 'Olympus',
              type: 'IMPASSABLE',
              isSupplyCenter: false,
              homePower: null,
              coasts: [],
              armyAdj: [],
              fleetAdj: {},
            },
          },
          startingUnits: [],
        },
        geometry: {
          provinces: {
            ATH: { path: 'M0,0 L40,0 L40,40 Z' },
            OLY: { path: 'M60,0 L90,0 L90,40 Z' },
          },
          impassableShapes: [],
        },
        style: {
          theme: {
            parchment: '#f3ead8',
            neutralFill: '#e0d6be',
            neutralHoverFill: '#efe8d6',
            seaFill: '#9cc4d9',
            defaultFillOpacity: 0.5,
            defaultHoverOpacity: 0.65,
            defaultShiftOpacity: 0.55,
          },
          typography: { LAND: typo, COAST: typo, SEA: typo, IMPASSABLE: typo },
          powers: {
            ATHENS: {
              color: '#2563eb',
              fillColor: '#60a5fa',
              borderColor: '#1d4ed8',
              lightBg: '#dbeafe',
            },
            SPARTA: {
              color: '#b91c1c',
              fillColor: '#f87171',
              borderColor: '#991b1b',
              lightBg: '#fee2e2',
            },
          },
          provinces: { ATH: { unit: [20, 20] } },
          coastTags: [],
        },
        art: {},
        flags: {},
        openings: { openings: [] },
      });

      setLoadedMapPack(altPack);
      setLoadedMapPack(europePack);

      render(
        <div>
          <MiniMap mapId="europe_1901" board={BOARD} label="Europe Board" />
          <MiniMap
            mapId="alt_minimap"
            board={{
              ownership: { ATH: 'ATHENS' },
              units: [
                { power: 'UNKNOWN_PWR', unit_type: 'A', province: 'ATH' },
              ],
            }}
            label="Alt Board"
          />
        </div>,
      );

      const europeSvg = screen.getByRole('img', { name: 'Europe Board' });
      const altSvg = screen.getByRole('img', { name: 'Alt Board' });
      expect(
        europeSvg.querySelector('[data-province-id="PAR"]'),
      ).not.toBeNull();
      expect(altSvg.querySelector('[data-province-id="ATH"]')).not.toBeNull();
      expect(altSvg.querySelector('[data-impassable-id="OLY"]')).not.toBeNull();
      const unit = altSvg.querySelector('[data-testid="mini-map-unit"]');
      expect(unit?.getAttribute('fill')).toBe('#64748b');
    });
  });
});
