// @vitest-environment jsdom

import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FRANCE_PROVINCES, orderFor, unitAt } from '../../../test/mapFixtures';
import type {
  Order,
  OrderResolution,
  SimulationResult,
  Unit,
  ValidationIssue,
} from '../../../types/diplomacy';
import type { Point } from '../../../types/mapPack';
import { getPieceFrame } from '../../MapPiece';
import { computeArrow, computeQuadraticCurve } from '../utils/curveGeometry';
import { OrderArrowsLayer } from './OrderArrowsLayer';
import type { OrderLayerContext } from './orders/orderLayerContext';

const POINTS: Record<string, Point> = {
  PAR: { x: 560, y: 760 },
  BUR: { x: 640, y: 780 },
  PIC: { x: 560, y: 680 },
  GAS: { x: 480, y: 900 },
  MAR: { x: 620, y: 1000 },
  BRE: { x: 420, y: 720 },
  ENG: { x: 430, y: 600 },
};

const A_PAR = unitAt('FRANCE', 'A', 'PAR');
const A_BUR = unitAt('FRANCE', 'A', 'BUR');
const A_BRE = unitAt('FRANCE', 'A', 'BRE');
const F_ENG = unitAt('FRANCE', 'F', 'ENG');

const resolution = (
  unit: Unit,
  r: Partial<OrderResolution>,
): OrderResolution => ({
  unit_id: unit.id,
  origin: unit.province,
  order_type: 'MOVE',
  succeeded: false,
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
  ctx: Partial<OrderLayerContext> = {},
) {
  const full: OrderLayerContext = {
    orders,
    provinces: FRANCE_PROVINCES,
    isUnitOrderVisible: (u) => u.power === 'FRANCE',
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
    showSimulationOverlay: false,
    sandboxMode: false,
    simulationResult: null,
    ...ctx,
  };
  const { container } = render(
    <svg>
      <OrderArrowsLayer units={units} ctx={full} />
    </svg>,
  );
  const arrows = Array.from(
    container.querySelectorAll<SVGGElement>('[data-testid="order-arrow"]'),
  );
  return {
    container,
    arrows: arrows.map((a) => [
      a.dataset.orderUnit,
      a.dataset.orderType,
      a.dataset.orderTarget,
    ]),
    arrow: (unit: Unit) =>
      container.querySelector<SVGGElement>(`[data-order-unit="${unit.id}"]`)!,
  };
}

const moveOf = (unit: Unit, target: string, extra: Partial<Order> = {}) =>
  orderFor(unit, 'MOVE', { target, ...extra });

describe('OrderArrowsLayer', () => {
  it('draws convoys under supports under moves, and nothing for holds', () => {
    const orders = {
      [A_PAR.id]: moveOf(A_PAR, 'PIC'),
      [A_BUR.id]: orderFor(A_BUR, 'SUPPORT', {
        aux_unit_origin: 'PAR',
        target: 'PIC',
      }),
      [F_ENG.id]: orderFor(F_ENG, 'CONVOY', {
        aux_unit_origin: 'BRE',
        target: 'PIC',
      }),
      [A_BRE.id]: orderFor(A_BRE, 'HOLD'),
    };
    const { arrows } = draw([A_PAR, A_BUR, A_BRE, F_ENG], orders);
    expect(arrows).toEqual([
      [F_ENG.id, 'CONVOY', 'PIC'],
      [A_BUR.id, 'SUPPORT', 'PIC'],
      [A_PAR.id, 'MOVE', 'PIC'],
    ]);
  });

  it('draws only the orders it may show', () => {
    const A_PIC_GER = unitAt('GERMANY', 'A', 'PIC');
    const { arrows } = draw([A_PAR, A_PIC_GER], {
      [A_PAR.id]: moveOf(A_PAR, 'BUR'),
      [A_PIC_GER.id]: moveOf(A_PIC_GER, 'BRE'),
    });
    expect(arrows).toEqual([[A_PAR.id, 'MOVE', 'BUR']]);
  });

  it("skips a dislodged unit's support and convoy, but draws its retreat", () => {
    const out = unitAt('FRANCE', 'A', 'BUR', { is_dislodged: true });
    const outFleet = unitAt('FRANCE', 'F', 'ENG', { is_dislodged: true });
    const { arrows } = draw([out, outFleet], {
      [out.id]: orderFor(out, 'SUPPORT', {
        aux_unit_origin: 'PAR',
        target: 'PAR',
      }),
      [outFleet.id]: orderFor(outFleet, 'CONVOY', {
        aux_unit_origin: 'BRE',
        target: 'PIC',
      }),
    });
    expect(arrows).toEqual([]);
    const retreat = draw([out], {
      [out.id]: orderFor(out, 'RETREAT', { target: 'GAS' }),
    });
    expect(retreat.arrows).toEqual([[out.id, 'RETREAT', 'GAS']]);
  });

  it('draws a retreat orange and dashed, and a convoyed move dashed', () => {
    const out = unitAt('FRANCE', 'A', 'BUR', { is_dislodged: true });
    const retreat = draw([out], {
      [out.id]: orderFor(out, 'RETREAT', { target: 'GAS' }),
    });
    const line = retreat.arrow(out).querySelectorAll('path')[1];
    expect(line).toHaveAttribute('stroke', '#ea580c');
    expect(line).toHaveAttribute('stroke-dasharray', '8 4');
    expect(
      retreat.arrow(out).querySelector('[data-testid="order-arrowhead"]'),
    ).toHaveAttribute('fill', '#ea580c');

    const convoyed = draw([A_BRE], {
      [A_BRE.id]: moveOf(A_BRE, 'PIC', { via_convoy: true }),
    });
    expect(convoyed.arrow(A_BRE).querySelectorAll('path')[1]).toHaveAttribute(
      'stroke-dasharray',
      '10 5',
    );
  });

  it('fills every arrowhead with its shaft color', () => {
    const plain = draw([A_PAR], { [A_PAR.id]: moveOf(A_PAR, 'BUR') });
    const shaft = plain.arrow(A_PAR).querySelectorAll('path')[1];
    const head = plain
      .arrow(A_PAR)
      .querySelector('[data-testid="order-arrowhead"]');
    expect(head).toHaveAttribute('fill', shaft.getAttribute('stroke')!);
    expect(plain.arrow(A_PAR).querySelector('[marker-end]')).toBeNull();
  });

  it('colors an arrow by its worst issue', () => {
    const problem = (severity: 'error' | 'warning') =>
      ({ severity }) as ValidationIssue;
    const orders = { [A_PAR.id]: moveOf(A_PAR, 'BUR') };
    const error = draw([A_PAR], orders, {
      issuesByUnit: { [A_PAR.id]: [problem('warning'), problem('error')] },
    });
    expect(
      error.arrow(A_PAR).querySelector('[data-testid="order-arrowhead"]'),
    ).toHaveAttribute('fill', '#dc2626');
    const warn = draw([A_PAR], orders, {
      issuesByUnit: { [A_PAR.id]: [problem('warning')] },
    });
    expect(warn.arrow(A_PAR).querySelectorAll('path')[1]).toHaveAttribute(
      'stroke',
      '#d97706',
    );
  });

  it('badges a supported move +N without making its arrow any thicker', () => {
    const orders = { [A_PAR.id]: moveOf(A_PAR, 'BUR') };
    const plain = draw([A_PAR], orders);
    expect(plain.arrow(A_PAR).querySelectorAll('path')[1]).toHaveAttribute(
      'stroke-width',
      '4.5',
    );
    const supported = draw([A_PAR], orders, {
      supportCountByUnitId: { [A_PAR.id]: 2 },
    });
    expect(supported.arrow(A_PAR).querySelectorAll('path')[1]).toHaveAttribute(
      'stroke-width',
      '4.5',
    );
    // Selecting still emphasizes the arrow, the same as with no support.
    const selected = draw([A_PAR], orders, {
      supportCountByUnitId: { [A_PAR.id]: 2 },
      selectedUnitId: A_PAR.id,
    });
    const line = selected.arrow(A_PAR).querySelectorAll('path')[1];
    expect(Number(line.getAttribute('stroke-width'))).toBeCloseTo(4.5 + 1.2);
    expect(supported.arrow(A_PAR)).toHaveTextContent('+2');
  });

  it('points a support at the middle of the move it supports, and rings a support to hold', () => {
    const mid = { x: 600, y: 700 };
    const toMove = draw(
      [A_PAR, A_BUR],
      {
        [A_PAR.id]: moveOf(A_PAR, 'PIC'),
        [A_BUR.id]: orderFor(A_BUR, 'SUPPORT', {
          aux_unit_origin: 'PAR',
          target: 'PIC',
        }),
      },
      { moveMidpointsByOrigin: { PAR: mid } },
    );
    const tip = toMove.arrow(A_BUR).querySelector('circle')!;
    expect([tip.getAttribute('cx'), tip.getAttribute('cy')]).toEqual([
      '600',
      '700',
    ]);
    expect(tip).toHaveAttribute('r', '8');

    const toHold = draw([A_BUR], {
      [A_BUR.id]: orderFor(A_BUR, 'SUPPORT', {
        aux_unit_origin: 'PAR',
        target: 'PAR',
      }),
    });
    const ring = toHold.arrow(A_BUR).querySelector('circle')!;
    // The ring stands on the supported piece, sized like the other rings around a piece.
    expect(ring.parentElement).toHaveAttribute(
      'transform',
      'translate(560, 760)',
    );
    expect(Number(ring.getAttribute('r'))).toBeCloseTo(
      24 * getPieceFrame('compact').ringScale,
    );
    expect(ring).toHaveAttribute('fill', 'none');
  });

  it('aims a support-to-hold at a fleet on its split coast, not the default province spot', () => {
    const F_STP_NC = unitAt('RUSSIA', 'F', 'STP', { coast: 'NC' });
    const A_FIN = unitAt('FRANCE', 'A', 'FIN');
    const stpDefault = { x: 900, y: 400 };
    const stpNc = { x: 940, y: 310 };
    const finPos = { x: 820, y: 330 };

    const { arrow } = draw(
      [F_STP_NC, A_FIN],
      {
        [A_FIN.id]: orderFor(A_FIN, 'SUPPORT', {
          aux_unit_origin: 'STP',
          target: 'STP',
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

    const line = arrow(A_FIN).querySelector('[data-testid="support-line"]')!;
    expect(line).toHaveAttribute(
      'd',
      `M ${finPos.x},${finPos.y} L ${stpNc.x},${stpNc.y}`,
    );
    const ring = arrow(A_FIN).querySelector('circle')!;
    expect(ring.parentElement).toHaveAttribute(
      'transform',
      `translate(${stpNc.x}, ${stpNc.y})`,
    );
  });

  it('draws a projected move arrow and +N badge when supporting a foreign unit move', () => {
    const F_PIC_GER = unitAt('GERMANY', 'F', 'PIC');
    const { arrow } = draw([F_PIC_GER, A_BUR, A_PAR], {
      [A_BUR.id]: orderFor(A_BUR, 'SUPPORT', {
        aux_unit_origin: 'PIC',
        target: 'BRE',
      }),
      [A_PAR.id]: orderFor(A_PAR, 'SUPPORT', {
        aux_unit_origin: 'PIC',
        target: 'BRE',
      }),
    });
    const first = arrow(A_BUR);
    const second = arrow(A_PAR);
    expect(
      first.querySelector('[data-testid="projected-support-move"]'),
    ).not.toBeNull();
    expect(first).toHaveTextContent('+2');
    // Only drawn once per (aux_unit_origin, target) pair
    expect(
      second.querySelector('[data-testid="projected-support-move"]'),
    ).toBeNull();
    expect(second).not.toHaveTextContent('+2');
  });

  it('shows a simulated outcome: a landing ghost, a bounce, and a cut support', () => {
    const orders = {
      [A_PAR.id]: moveOf(A_PAR, 'PIC'),
      [A_BRE.id]: moveOf(A_BRE, 'GAS'),
      [A_BUR.id]: orderFor(A_BUR, 'SUPPORT', {
        aux_unit_origin: 'PAR',
        target: 'PIC',
      }),
    };
    const sim = {
      resolutions: {
        [A_PAR.id]: resolution(A_PAR, { succeeded: true }),
        [A_BRE.id]: resolution(A_BRE, { bounced: true }),
        [A_BUR.id]: resolution(A_BUR, { order_type: 'SUPPORT', cut: true }),
      },
    } as unknown as SimulationResult;

    const hidden = draw([A_PAR, A_BRE, A_BUR], orders, {
      simulationResult: sim,
    });
    expect(hidden.container).not.toHaveTextContent('BOUNCED');

    const shown = draw([A_PAR, A_BRE, A_BUR], orders, {
      simulationResult: sim,
      showSimulationOverlay: true,
    });
    expect(
      shown.arrow(A_PAR).querySelector('[data-testid="order-arrowhead"]'),
    ).toHaveAttribute('fill', '#059669');
    expect(
      shown.arrow(A_PAR).querySelector('g[opacity="0.88"]'),
    ).not.toBeNull();
    expect(shown.arrow(A_BRE)).toHaveTextContent('✕ BOUNCED');
    expect(shown.arrow(A_BRE).querySelectorAll('path')[1]).toHaveAttribute(
      'stroke-dasharray',
      '7 5',
    );
    expect(shown.arrow(A_BUR).querySelector('text')).toHaveTextContent(/^CUT$/);
    expect(
      shown.arrow(A_BUR).querySelector('[data-testid="support-line"]'),
    ).toHaveAttribute('stroke', '#e11d48');
  });

  it('draws dislodged supports in crimson, void supports faintly, and omits projected +N when all supports fail', () => {
    const F_PIC_GER = unitAt('GERMANY', 'F', 'PIC');
    const orders = {
      [A_BUR.id]: orderFor(A_BUR, 'SUPPORT', {
        aux_unit_origin: 'PAR',
        target: 'PIC',
      }),
      [A_PAR.id]: orderFor(A_PAR, 'SUPPORT', {
        aux_unit_origin: 'PIC',
        target: 'BRE',
      }),
    };
    const sim = {
      resolutions: {
        [A_BUR.id]: resolution(A_BUR, {
          order_type: 'SUPPORT',
          succeeded: false,
          dislodged: true,
        }),
        [A_PAR.id]: resolution(A_PAR, {
          order_type: 'SUPPORT',
          succeeded: false,
          reason: 'Support void: Picardy did not move to Brest.',
        }),
      },
    } as unknown as SimulationResult;

    const { arrow } = draw([F_PIC_GER, A_BUR, A_PAR], orders, {
      simulationResult: sim,
      showSimulationOverlay: true,
    });
    expect(
      arrow(A_BUR).querySelector('[data-testid="support-line"]'),
    ).toHaveAttribute('stroke', '#e11d48');
    expect(arrow(A_PAR)).toHaveAttribute('opacity', '0.45');
    expect(
      arrow(A_PAR).querySelector('[data-testid="support-line"]'),
    ).toHaveAttribute('stroke', '#94a3b8');
    expect(
      arrow(A_PAR).querySelector('[data-testid="projected-support-move"]'),
    ).not.toBeNull();
    expect(arrow(A_PAR)).not.toHaveTextContent('+1');
    expect(arrow(A_PAR)).not.toHaveTextContent('+0');
  });

  it("leaves a past turn's outcome labels to the label layer and fades its failed orders", () => {
    const orders = {
      [A_PAR.id]: moveOf(A_PAR, 'PIC'),
      [A_BRE.id]: moveOf(A_BRE, 'GAS'),
      [A_BUR.id]: orderFor(A_BUR, 'SUPPORT', {
        aux_unit_origin: 'PAR',
        target: 'PIC',
      }),
    };
    const sim = {
      resolutions: {
        [A_PAR.id]: resolution(A_PAR, { succeeded: true }),
        [A_BRE.id]: resolution(A_BRE, { bounced: true }),
        [A_BUR.id]: resolution(A_BUR, { order_type: 'SUPPORT', cut: true }),
      },
    } as unknown as SimulationResult;
    const { container, arrow } = draw([A_PAR, A_BRE, A_BUR], orders, {
      simulationResult: sim,
      showSimulationOverlay: true,
      historyView: true,
      supportCountByUnitId: { [A_PAR.id]: 1 },
    });
    expect(container).not.toHaveTextContent('BOUNCED');
    expect(container).not.toHaveTextContent('CUT');
    // A successful move's support gets no in-arrow badge in a past turn.
    expect(arrow(A_PAR)).not.toHaveTextContent('+1');
    expect(arrow(A_PAR)).toHaveAttribute('opacity', '1');
    expect(arrow(A_BRE)).toHaveAttribute('opacity', '0.45');
    expect(arrow(A_BUR)).toHaveAttribute('opacity', '0.45');

    // A focused failure is drawn in full.
    const focused = draw([A_PAR, A_BRE, A_BUR], orders, {
      simulationResult: sim,
      showSimulationOverlay: true,
      historyView: true,
      hoveredUnitId: A_BRE.id,
    });
    expect(focused.arrow(A_BRE)).toHaveAttribute('opacity', '1');
  });

  it('rings the fleet on a convoy and runs the chain army → fleet → shore', () => {
    const { arrow } = draw([F_ENG], {
      [F_ENG.id]: orderFor(F_ENG, 'CONVOY', {
        aux_unit_origin: 'BRE',
        target: 'PIC',
      }),
    });
    expect(arrow(F_ENG).querySelector('path')).toHaveAttribute(
      'd',
      'M 420,720 L 430,600 L 560,680',
    );
    expect(arrow(F_ENG).querySelector('circle')).toHaveAttribute(
      'r',
      String(26 * getPieceFrame('compact').ringScale),
    );
  });

  it('fades a failed convoy chain in historyView (#968)', () => {
    const orders = {
      [F_ENG.id]: orderFor(F_ENG, 'CONVOY', {
        aux_unit_origin: 'BRE',
        target: 'PIC',
      }),
    };
    const sim = {
      resolutions: {
        [F_ENG.id]: resolution(F_ENG, {
          order_type: 'CONVOY',
          succeeded: false,
          dislodged: true,
        }),
      },
    } as unknown as SimulationResult;
    const faded = draw([F_ENG], orders, {
      historyView: true,
      showSimulationOverlay: true,
      simulationResult: sim,
    });
    expect(faded.arrow(F_ENG)).toHaveAttribute('opacity', '0.45');

    const focused = draw([F_ENG], orders, {
      historyView: true,
      showSimulationOverlay: true,
      simulationResult: sim,
      hoveredUnitId: F_ENG.id,
    });
    expect(focused.arrow(F_ENG)).toHaveAttribute('opacity', '1');
  });

  it('highlights the focused order and dims others in historyView', () => {
    const { arrow } = draw(
      [A_PAR, A_BUR],
      {
        [A_PAR.id]: moveOf(A_PAR, 'PIC'),
        [A_BUR.id]: moveOf(A_BUR, 'PAR'),
      },
      { historyView: true, hoveredUnitId: A_PAR.id },
    );
    expect(arrow(A_PAR)).toHaveAttribute('opacity', '1');
    expect(arrow(A_PAR).querySelectorAll('path')[0]).toHaveAttribute(
      'stroke',
      '#fde047',
    );
    expect(arrow(A_BUR)).toHaveAttribute('opacity', '0.22');
  });
});

describe('computeArrow', () => {
  const points = (s: string) =>
    s.split(' ').map((p) => p.split(',').map(Number) as [number, number]);
  const pathEnd = (d: string) => points(d.split(' Q ')[1]).at(-1)!;

  it('stops the shaft inside the head, with the tip ahead of it', () => {
    const p1 = { x: 100, y: 100 };
    const p2 = { x: 400, y: 100 };
    const width = 4.5;
    const { path, head, mid } = computeArrow(p1, p2, width);
    const [tip, left, notch, right] = points(head);
    const [ex, ey] = pathEnd(path);
    const along = (x: number, y: number) =>
      (x - ex) * (tip[0] - ex) + (y - ey) * (tip[1] - ey);
    // The shaft's round cap ends before the tip.
    expect(Math.hypot(tip[0] - ex, tip[1] - ey)).toBeGreaterThan(width / 2);
    // The shaft ends between the notch and the tip...
    expect(along(...notch)).toBeLessThan(0);
    // ...where the head is wider than the shaft.
    const headWidth = Math.hypot(left[0] - right[0], left[1] - right[1]);
    expect(headWidth).toBeGreaterThan(width * 2);
    // Badges keep sitting on the same midpoint as the plain curve.
    expect(mid).toEqual(computeQuadraticCurve(p1, p2).mid);
  });

  it('scales the head with the stroke width', () => {
    const p1 = { x: 100, y: 100 };
    const p2 = { x: 400, y: 300 };
    const size = (w: number) => {
      const [tip, left] = points(computeArrow(p1, p2, w).head);
      return Math.hypot(tip[0] - left[0], tip[1] - left[1]);
    };
    expect(size(9)).toBeCloseTo(size(4.5) * 2, 0);
  });
});
