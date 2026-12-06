// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { getLoadedMapPack, setLoadedMapPack } from '../../../map/mapPackStore';
import { FRANCE_PROVINCES, orderFor, unitAt } from '../../../test/mapFixtures';
import type { Order, Unit } from '../../../types/diplomacy';
import type { LoadedMapPack, Point } from '../../../types/mapPack';
import { getPieceFrame } from '../../MapPiece';
import { MapNamesLayer } from './MapNamesLayer';
import { OrderArrowsLayer } from './OrderArrowsLayer';
import type { OrderLayerContext } from './orders/orderLayerContext';
import { ProvincesLayer } from './ProvincesLayer';
import { StaticForegroundLayer } from './StaticLayers';

/** The renderer options a map look can set (overlay, hatching, fonts, arrows), on Europe's pack. */
const BASE = getLoadedMapPack();

function useLook(change: (pack: LoadedMapPack) => LoadedMapPack) {
  setLoadedMapPack(change(structuredClone(BASE)));
}

afterEach(() => {
  setLoadedMapPack(BASE);
});

const POINTS: Record<string, Point> = {
  PAR: { x: 560, y: 760 },
  BUR: { x: 640, y: 780 },
  PIC: { x: 560, y: 680 },
};
const A_PAR = unitAt('FRANCE', 'A', 'PAR');
const A_BUR = unitAt('FRANCE', 'A', 'BUR');

function drawArrows(units: Unit[], orders: Record<string, Order>) {
  const ctx: OrderLayerContext = {
    orders,
    provinces: FRANCE_PROVINCES,
    isUnitOrderVisible: () => true,
    issuesByUnit: {},
    supportCountByUnitId: {},
    moveMidpointsByOrigin: {},
    getUnitPoint: (u) => POINTS[u.province],
    getProvincePoint: (p) => POINTS[p],
    describePiece: () => ({
      flagDirection: 1,
      frame: getPieceFrame('classic'),
    }),
    pieceStyle: 'classic',
    unitMark: 'letters',
    arrowScale: 1,
    selectedUnitId: null,
    hoveredUnitId: null,
    showSimulationOverlay: false,
    sandboxMode: false,
    simulationResult: null,
  };
  const { container } = render(
    <svg>
      <OrderArrowsLayer units={units} ctx={ctx} />
    </svg>,
  );
  return (unit: Unit) =>
    container.querySelector<SVGGElement>(`[data-order-unit="${unit.id}"]`)!;
}

const moveOrders = {
  [A_PAR.id]: orderFor(A_PAR, 'MOVE', { target: 'PIC' }),
};

describe('map look renderer options', () => {
  it('draws standard arrows when the look sets no arrow style', () => {
    const arrow = drawArrows([A_PAR], moveOrders)(A_PAR);
    const [halo, shaft] = arrow.querySelectorAll('path');
    expect(shaft.getAttribute('d')).toMatch(/^M [\d.]+,[\d.]+ Q /);
    expect(halo.getAttribute('stroke')).toBe('#fef3c7');
    expect(shaft.getAttribute('stroke-width')).toBe('4.5');
  });

  it("draws a look's hand-drawn arrows: wobbled, wider, without the halo, in the look's colour", () => {
    useLook((pack) => {
      pack.style.theme.arrows = {
        wobble: 1.5,
        widthScale: 2,
        halo: false,
        opacity: 0.9,
      };
      pack.powerStyles.FRANCE = {
        ...pack.powerStyles.FRANCE,
        arrowColor: '#1d4fa8',
      };
      return pack;
    });
    const arrow = drawArrows([A_PAR], moveOrders)(A_PAR);
    const paths = arrow.querySelectorAll('path');
    expect(paths).toHaveLength(1);
    expect(paths[0].getAttribute('d')).toMatch(/^M [\d.]+,[\d.]+ L /);
    expect(paths[0].getAttribute('stroke')).toBe('#1d4fa8');
    expect(paths[0].getAttribute('stroke-width')).toBe('9');
    expect(arrow.getAttribute('opacity')).toBe('0.9');
  });

  it("uses the look's dash for supports", () => {
    useLook((pack) => {
      pack.style.theme.arrows = { supportDasharray: '1 1.8' };
      return pack;
    });
    const arrow = drawArrows([A_PAR, A_BUR], {
      ...moveOrders,
      [A_BUR.id]: orderFor(A_BUR, 'SUPPORT', {
        aux_unit_origin: 'PAR',
        target: 'PIC',
      }),
    })(A_BUR);
    expect(arrow.querySelector('[data-testid="support-line"]')).toHaveAttribute(
      'stroke-dasharray',
      '1 1.8',
    );
  });

  function drawProvinces(
    ownership: Record<string, 'FRANCE'>,
    hovered: string | null = null,
  ) {
    const { container } = render(
      <svg>
        <ProvincesLayer
          provinces={FRANCE_PROVINCES}
          ownership={ownership}
          isAdjustmentPhase={false}
          buildHomes={{}}
          selectedUnit={null}
          selectedBuildProv={null}
          reachableMap={{}}
          interactionMode="MOVE"
          hoveredProv={hovered}
          highlightedProvinces={['BUR']}
          issuesByProvince={{}}
          onClickProvince={() => {}}
          onHoverProvince={() => {}}
        />
      </svg>,
    );
    return container;
  }

  it('lays a hatched power pattern over its plain tint, never over a highlight', () => {
    useLook((pack) => {
      pack.powerStyles.FRANCE = {
        ...pack.powerStyles.FRANCE,
        pattern: { angle: 30, spacing: 5, width: 0.8, opacity: 0.5 },
      };
      return pack;
    });
    const root = drawProvinces({ PAR: 'FRANCE', BUR: 'FRANCE' });
    const pattern = root.querySelector('#power-hatch-FRANCE');
    expect(pattern).toHaveAttribute('patternTransform', 'rotate(30)');
    expect(pattern?.querySelector('line')).toHaveAttribute(
      'stroke-opacity',
      '0.5',
    );
    const hatched = [
      ...root.querySelectorAll('[data-testid="province-hatch"]'),
    ];
    expect(hatched).toHaveLength(1);
    expect(hatched[0]).toHaveAttribute('fill', 'url(#power-hatch-FRANCE)');
    expect(hatched[0]).toHaveAttribute('pointer-events', 'none');
  });

  it('draws no hatching for a pack without patterns', () => {
    const root = drawProvinces({ PAR: 'FRANCE' });
    expect(
      root.querySelector('[data-testid="power-hatch-pattern"]'),
    ).toBeNull();
    expect(root.querySelector('[data-testid="province-hatch"]')).toBeNull();
  });

  it("sets names in the look's font for that name type only", () => {
    useLook((pack) => {
      pack.style.typography.SEA = {
        ...pack.style.typography.SEA,
        fontFamily: "'Courier Prime', monospace",
      };
      return pack;
    });
    const { container } = render(
      <svg>
        <MapNamesLayer
          pieceStyle="classic"
          provinces={{
            ...FRANCE_PROVINCES,
            NTH: {
              ...FRANCE_PROVINCES.PAR,
              id: 'NTH',
              name: 'North Sea',
              type: 'SEA',
            },
          }}
          occupied=""
        />
      </svg>,
    );
    const font = (name: string) =>
      [...container.querySelectorAll('text')]
        .find((t) => t.textContent === name)
        ?.getAttribute('font-family');
    expect(font('NORTH SEA')).toBe("'Courier Prime', monospace");
    expect(font('Paris')).toBe("'Libre Baskerville', Georgia, serif");
  });

  function drawNames() {
    return render(
      <svg>
        <MapNamesLayer
          pieceStyle="classic"
          provinces={FRANCE_PROVINCES}
          occupied=""
        />
      </svg>,
    ).container;
  }

  it("inks names and coast tags in a dark look's light colours", () => {
    useLook((pack) => {
      for (const kind of ['LAND', 'COAST'] as const) {
        pack.style.typography[kind] = {
          ...pack.style.typography[kind],
          color: '#efe4c8',
          haloColor: 'rgba(23, 18, 13, 0.75)',
          fontFamily: "'Courier Prime', monospace",
        };
      }
      return pack;
    });
    const container = drawNames();
    const paris = [...container.querySelectorAll('text')].find(
      (t) => t.textContent === 'Paris',
    );
    expect(paris?.style.fill).toBe('rgb(239, 228, 200)');
    expect(paris?.style.stroke).toBe('rgba(23, 18, 13, 0.75)');
    const tags = container.querySelector('[data-ink]') as SVGGElement;
    expect(tags.style.getPropertyValue('--coast-tag-ink')).toBe('#efe4c8');
    expect(tags.style.getPropertyValue('--coast-tag-font')).toBe(
      "'Courier Prime', monospace",
    );
    expect(tags).toHaveAttribute('data-font');
  });

  it('leaves names and coast tags in their own ink without a look', () => {
    const container = drawNames();
    const paris = [...container.querySelectorAll('text')].find(
      (t) => t.textContent === 'Paris',
    );
    expect(paris?.getAttribute('style')).toBeNull();
    expect(container.querySelector('[data-ink]')).toBeNull();
    expect(container.querySelector('[data-font]')).toBeNull();
  });

  it('draws the overlay texture under the foreground art, out of the pointer’s way', () => {
    useLook((pack) => {
      pack.art.overlay = {
        kind: 'svg',
        svg: '<rect id="grain" width="10" height="10"/>',
      };
      return pack;
    });
    const { container } = render(
      <svg>
        <StaticForegroundLayer />
      </svg>,
    );
    const overlay = container.querySelector(
      '[data-testid="map-overlay-layer"]',
    );
    expect(overlay).toHaveAttribute('pointer-events', 'none');
    expect(overlay?.querySelector('#grain')).not.toBeNull();
    const foreground = container.querySelector('.authentic-foreground-layer');
    expect(
      overlay!.compareDocumentPosition(foreground!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});
