// @vitest-environment jsdom

import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FRANCE_PROVINCES, orderFor, unitAt } from '../../../test/mapFixtures';
import type {
  Order,
  OrderResolution,
  SimulationResult,
  Unit,
} from '../../../types/diplomacy';
import type { Point } from '../../../types/mapPack';
import { getPieceFrame } from '../../MapPiece';
import { OrderOutcomeLabelsLayer } from './OrderOutcomeLabelsLayer';
import type { OrderLayerContext } from './orders/orderLayerContext';

const POINTS: Record<string, Point> = {
  PAR: { x: 560, y: 760 },
  BUR: { x: 640, y: 780 },
  PIC: { x: 560, y: 680 },
  GAS: { x: 480, y: 900 },
  BRE: { x: 420, y: 720 },
};

const A_PAR = unitAt('FRANCE', 'A', 'PAR');
const A_BUR = unitAt('GERMANY', 'A', 'BUR');
const A_PIC = unitAt('ENGLAND', 'A', 'PIC');
const A_BRE = unitAt('FRANCE', 'A', 'BRE');

const resolution = (
  unit: Unit,
  r: Partial<OrderResolution>,
): OrderResolution => ({
  unit_id: unit.id,
  origin: unit.province,
  order_type: 'MOVE',
  succeeded: true,
  bounced: false,
  cut: false,
  dislodged: false,
  attack_strength: 1,
  defense_strength: 1,
  reason: '',
  ...r,
});

function draw(
  units: Unit[],
  orders: Record<string, Order>,
  resolutions: Record<string, OrderResolution>,
  ctx: Partial<OrderLayerContext> = {},
) {
  const full: OrderLayerContext = {
    orders,
    provinces: FRANCE_PROVINCES,
    isUnitOrderVisible: () => true,
    issuesByUnit: {},
    supportCountByUnitId: {},
    moveMidpointsByOrigin: {},
    getUnitPoint: (u) => POINTS[u.province],
    getProvincePoint: (p) => POINTS[p],
    describePiece: () => ({
      frame: getPieceFrame('compact'),
    }),
    pieceStyle: 'compact',
    unitMark: 'letters',
    arrowScale: 1,
    selectedUnitId: null,
    hoveredUnitId: null,
    historyView: true,
    showSimulationOverlay: true,
    sandboxMode: false,
    simulationResult: { resolutions } as unknown as SimulationResult,
    ...ctx,
  };
  const { container } = render(
    <svg>
      <OrderOutcomeLabelsLayer units={units} ctx={full} />
    </svg>,
  );
  const labels = () =>
    Array.from(
      container.querySelectorAll<SVGGElement>('[data-testid="outcome-label"]'),
    );
  return { container, labels };
}

// Paris attacks Picardy alone; Picardy holds with Burgundy's support.
const BOUNCE_ORDERS = {
  [A_PAR.id]: orderFor(A_PAR, 'MOVE', { target: 'PIC' }),
  [A_PIC.id]: orderFor(A_PIC, 'HOLD'),
  [A_BUR.id]: orderFor(A_BUR, 'SUPPORT', {
    aux_unit_origin: 'PIC',
    target: 'PIC',
  }),
};
const BOUNCE_RESOLUTIONS = {
  [A_PAR.id]: resolution(A_PAR, { succeeded: false, bounced: true }),
  [A_PIC.id]: resolution(A_PIC, { order_type: 'HOLD', defense_strength: 2 }),
  [A_BUR.id]: resolution(A_BUR, { order_type: 'SUPPORT' }),
};

describe('OrderOutcomeLabelsLayer', () => {
  it("labels a bounce with both sides' strength", () => {
    const { labels } = draw(
      [A_PAR, A_PIC, A_BUR],
      BOUNCE_ORDERS,
      BOUNCE_RESOLUTIONS,
    );
    expect(labels()).toHaveLength(1);
    expect(labels()[0]).toHaveTextContent('✕ 1 vs 2');
  });

  it('labels a cut support, and a failed move with its supports', () => {
    const orders = {
      [A_PAR.id]: orderFor(A_PAR, 'MOVE', { target: 'GAS' }),
      [A_BRE.id]: orderFor(A_BRE, 'SUPPORT', {
        aux_unit_origin: 'PAR',
        target: 'GAS',
      }),
    };
    const { labels } = draw(
      [A_PAR, A_BRE],
      orders,
      {
        [A_PAR.id]: resolution(A_PAR, { succeeded: false, dislodged: true }),
        [A_BRE.id]: resolution(A_BRE, {
          order_type: 'SUPPORT',
          succeeded: false,
          cut: true,
        }),
      },
      { supportCountByUnitId: { [A_PAR.id]: 1 } },
    );
    const text = labels().map((l) => l.textContent);
    expect(text).toContain('CUT');
    expect(text).toContain('+1');
  });

  it('draws nothing for a successful move', () => {
    const { container } = draw(
      [A_PAR],
      { [A_PAR.id]: orderFor(A_PAR, 'MOVE', { target: 'PIC' }) },
      { [A_PAR.id]: resolution(A_PAR, {}) },
      { supportCountByUnitId: { [A_PAR.id]: 2 } },
    );
    expect(
      container.querySelector('[data-testid="outcome-labels"]'),
    ).toBeNull();
  });

  it('keeps a label off the pieces around it', () => {
    const { labels } = draw(
      [A_PAR, A_PIC, A_BUR],
      BOUNCE_ORDERS,
      BOUNCE_RESOLUTIONS,
    );
    const [, x, y] = /translate\(([-\d.]+), ([-\d.]+)\)/.exec(
      labels()[0].querySelector('g[transform]')!.getAttribute('transform')!,
    )!;
    // The classic token covers 18 around each unit point.
    for (const p of [POINTS.PAR, POINTS.PIC, POINTS.BUR]) {
      const clear =
        Math.abs(Number(x) - p.x) > 18 + 30 ||
        Math.abs(Number(y) - p.y) > 18 + 10;
      expect(clear).toBe(true);
    }
  });

  it('brings a hovered or tapped label to the front', () => {
    const orders = {
      [A_PAR.id]: orderFor(A_PAR, 'MOVE', { target: 'PIC' }),
      [A_BRE.id]: orderFor(A_BRE, 'MOVE', { target: 'PIC' }),
    };
    const { labels } = draw([A_PAR, A_BRE], orders, {
      [A_PAR.id]: resolution(A_PAR, { succeeded: false, bounced: true }),
      [A_BRE.id]: resolution(A_BRE, { succeeded: false, bounced: true }),
    });
    const first = labels()[0];
    const key = first.dataset.labelKey;
    fireEvent.pointerEnter(first, { pointerType: 'mouse' });
    expect(labels().at(-1)!.dataset.labelKey).toBe(key);
    expect(labels().at(-1)).toHaveAttribute('data-raised', 'true');

    const other = labels()[0];
    fireEvent.pointerDown(other, { pointerType: 'touch' });
    expect(labels().at(-1)!.dataset.labelKey).toBe(other.dataset.labelKey);
  });

  it('dims labels for orders other than the focused one', () => {
    const { labels } = draw(
      [A_PAR, A_PIC, A_BUR],
      BOUNCE_ORDERS,
      BOUNCE_RESOLUTIONS,
      { hoveredUnitId: A_BUR.id },
    );
    expect(labels()[0]).toHaveAttribute('opacity', '0.22');
  });

  it('labels failed convoys as NO CONVOY and void supports as VOID (#968)', () => {
    const orders = {
      [A_BRE.id]: orderFor(A_BRE, 'MOVE', {
        target: 'PIC',
        via_convoy: true,
      }),
      [A_BUR.id]: orderFor(A_BUR, 'SUPPORT', {
        aux_unit_origin: 'PAR',
        target: 'GAS',
      }),
    };
    const { labels } = draw([A_BRE, A_BUR], orders, {
      [A_BRE.id]: resolution(A_BRE, {
        succeeded: false,
        reason: 'Convoy path missing or disrupted moving to Picardy.',
      }),
      [A_BUR.id]: resolution(A_BUR, {
        order_type: 'SUPPORT',
        succeeded: false,
        cut: false,
        dislodged: false,
        reason: 'Support void: Paris did not move to Gascony.',
      }),
    });
    const text = labels().map((l) => l.textContent);
    expect(text).toContain('NO CONVOY');
    expect(text).toContain('VOID');
  });

  it('uses EB Garamond lining numerals and fits inkBrass slips to their text (#969)', () => {
    const { container } = draw(
      [A_PAR, A_PIC, A_BUR],
      BOUNCE_ORDERS,
      BOUNCE_RESOLUTIONS,
      { pieceStyle: 'kriegsspiel' },
    );
    const layer = container.querySelector('[data-testid="outcome-labels"]')!;
    const textEl = layer.querySelector('text')!;
    expect(textEl.getAttribute('font-family')).toContain('EB Garamond');
    expect(textEl.style.fontVariantNumeric).toBe('lining-nums');

    const cutOrders = {
      [A_BUR.id]: orderFor(A_BUR, 'SUPPORT', {
        aux_unit_origin: 'PIC',
        target: 'PIC',
      }),
    };
    const cutDraw = draw(
      [A_BUR],
      cutOrders,
      {
        [A_BUR.id]: resolution(A_BUR, {
          order_type: 'SUPPORT',
          succeeded: false,
          cut: true,
        }),
      },
      { pieceStyle: 'kriegsspiel' },
    );
    const cutPath = cutDraw.container
      .querySelector('[data-testid="outcome-label"] path[fill="#efe2c4"]')!
      .getAttribute('transform')!;
    const match = /scale\(([\d.]+), 1\)/.exec(cutPath);
    expect(match).not.toBeNull();
    // "CUT" (3 chars -> width 38) should be narrower than the base 66-unit slip.
    expect(Number(match![1])).toBeLessThan(1);
  });

  it('anchors a cut support-to-hold label toward a fleet on its split coast', () => {
    const F_STP_NC = unitAt('RUSSIA', 'F', 'STP', { coast: 'NC' });
    const A_FIN = unitAt('FRANCE', 'A', 'FIN');
    const stpDefault = { x: 900, y: 400 };
    const stpNc = { x: 940, y: 310 };
    const finPos = { x: 820, y: 330 };
    const expectedMidX = (finPos.x + stpNc.x) / 2;
    const expectedMidY = (finPos.y + stpNc.y) / 2;

    const { labels } = draw(
      [F_STP_NC, A_FIN],
      {
        [A_FIN.id]: orderFor(A_FIN, 'SUPPORT', {
          aux_unit_origin: 'STP',
          target: 'STP',
        }),
      },
      {
        [A_FIN.id]: resolution(A_FIN, {
          order_type: 'SUPPORT',
          succeeded: false,
          cut: true,
        }),
      },
      {
        getUnitPoint: (u) => {
          if (u.province === 'STP' && u.coast === 'NC') return stpNc;
          if (u.province === 'FIN') return finPos;
          return stpDefault;
        },
        getProvincePoint: (p, coast) => {
          if (p === 'STP') return coast === 'NC' ? stpNc : stpDefault;
          if (p === 'FIN') return finPos;
          return POINTS[p];
        },
      },
    );

    const cutLabel = labels()[0];
    expect(cutLabel).toHaveTextContent('CUT');
    const match = /translate\(([-\d.]+), ([-\d.]+)\)/.exec(
      cutLabel.querySelector('g[transform]')!.getAttribute('transform')!,
    )!;
    const lx = Number(match[1]);
    const ly = Number(match[2]);
    const defaultMidX = (finPos.x + stpDefault.x) / 2;
    const defaultMidY = (finPos.y + stpDefault.y) / 2;
    expect(Math.hypot(lx - expectedMidX, ly - expectedMidY)).toBeLessThan(
      Math.hypot(lx - defaultMidX, ly - defaultMidY),
    );
  });
});
