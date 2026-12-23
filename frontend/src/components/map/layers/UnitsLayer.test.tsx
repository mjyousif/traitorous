// @vitest-environment jsdom

import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FRANCE_PROVINCES, orderFor, unitAt } from '../../../test/mapFixtures';
import type {
  Order,
  OrderResolution,
  SimulationResult,
  Unit,
  ValidationIssue,
} from '../../../types/diplomacy';
import type { Point } from '../../../types/mapPack';
import {
  DEFAULT_RIM,
  getPieceFrame,
  HOVER_RIM,
  OWN_RIM,
  PIECE_LIFT_FILTER_ID,
  PieceScaleContext,
} from '../../MapPiece';
import { UnitsLayer } from './UnitsLayer';
import type { UnitLayerContext } from './units/unitLayerContext';

const POINTS: Record<string, Point> = {
  PAR: { x: 560, y: 760 },
  BUR: { x: 640, y: 780 },
  MAR: { x: 620, y: 1000 },
};
const A_PAR = unitAt('FRANCE', 'A', 'PAR');
const A_BUR_GER = unitAt('GERMANY', 'A', 'BUR');
const A_MAR = unitAt('FRANCE', 'A', 'MAR');

function draw(
  units: Unit[],
  ctx: Partial<UnitLayerContext> = {},
  pieceScale = 1,
) {
  const unitsByProv: Record<string, Unit> = {};
  for (const u of units) if (!u.is_dislodged) unitsByProv[u.province] = u;
  const controlPower = 'controlPower' in ctx ? ctx.controlPower : 'FRANCE';
  const full: UnitLayerContext = {
    canControl: (u) => Boolean(ctx.canEditAnyPower) || u.power === controlPower,
    orders: {},
    provinces: FRANCE_PROVINCES,
    ownership: {},
    unitsByProv,
    controlPower: 'FRANCE',
    canEditAnyPower: false,
    activePower: 'FRANCE',
    selectedUnit: null,
    hoveredUnitId: null,
    isUnitOrderVisible: (u) => u.power === 'FRANCE',
    issuesByUnit: {},
    supportCountByUnitId: {},
    showSimulationOverlay: false,
    sandboxMode: false,
    simulationResult: null,
    pieceStyle: 'compact',
    unitMark: 'letters',
    getUnitPoint: (u) => POINTS[u.province],
    describePiece: () => ({
      frame: getPieceFrame('compact'),
    }),
    touchHitRadius: () => 0,
    handleSelectUnitOnMap: vi.fn(),
    onHoverUnit: vi.fn(),
    ...ctx,
  };
  const { container } = render(
    <PieceScaleContext.Provider value={pieceScale}>
      <svg>
        <UnitsLayer units={units} ctx={full} />
      </svg>
    </PieceScaleContext.Provider>,
  );
  const token = (u: Unit) =>
    container.querySelector<SVGGElement>(
      `[data-unit-id="${u.id}"][data-testid="unit-token"]`,
    )!;
  return { container, token, ctx: full };
}

describe('UnitsLayer', () => {
  it('draws every unit where it stands, with what tests and the E2E runs read', () => {
    const { container, token } = draw([A_PAR, A_BUR_GER]);
    expect(
      container.querySelectorAll('[data-testid="unit-token"]'),
    ).toHaveLength(2);
    const par = token(A_PAR);
    expect(par).toHaveAttribute('transform', 'translate(560, 760)');
    expect(par.dataset).toMatchObject({
      unitPower: 'FRANCE',
      unitType: 'A',
      province: 'PAR',
      controllable: 'true',
    });
    expect(token(A_BUR_GER)).toHaveAttribute('data-locked', 'true');
    expect(token(A_BUR_GER).dataset.controllable).toBe('false');
  });

  it("draws each unit and what surrounds it at the player's unit size", () => {
    const { token } = draw([A_PAR], {}, 1.25);
    expect(token(A_PAR)).toHaveAttribute(
      'transform',
      'translate(560, 760) scale(1.25)',
    );
  });

  it('lets the sandbox command a foreign unit', () => {
    const { token } = draw([A_BUR_GER], { canEditAnyPower: true });
    expect(token(A_BUR_GER).dataset.controllable).toBe('true');
    expect(token(A_BUR_GER)).toHaveAttribute('data-locked', 'false');
  });

  it('marks the selected unit, and a hovered one only if it is controllable', () => {
    const selected = draw([A_PAR], { selectedUnit: A_PAR });
    expect(selected.token(A_PAR)).toHaveAttribute('data-selected', 'true');
    const hoverOwn = draw([A_PAR], { hoveredUnitId: A_PAR.id });
    expect(hoverOwn.token(A_PAR)).toHaveAttribute('data-hovered', 'true');
    const hoverForeign = draw([A_BUR_GER], { hoveredUnitId: A_BUR_GER.id });
    expect(hoverForeign.token(A_BUR_GER)).toHaveAttribute(
      'data-hovered',
      'false',
    );
  });

  it('selects on click and hovers with a mouse, never with a finger', () => {
    const { token, ctx } = draw([A_PAR]);
    fireEvent.click(token(A_PAR));
    expect(ctx.handleSelectUnitOnMap).toHaveBeenCalledWith(
      A_PAR,
      expect.anything(),
    );
    fireEvent.pointerEnter(token(A_PAR), { pointerType: 'touch' });
    expect(ctx.onHoverUnit).not.toHaveBeenCalled();
    fireEvent.pointerEnter(token(A_PAR), { pointerType: 'mouse' });
    fireEvent.pointerLeave(token(A_PAR), { pointerType: 'mouse' });
    expect(ctx.onHoverUnit).toHaveBeenNthCalledWith(1, A_PAR.id);
    expect(ctx.onHoverUnit).toHaveBeenNthCalledWith(2, null);
  });

  it('banners a dislodged unit, and a unit being disbanded instead', () => {
    const out = unitAt('FRANCE', 'A', 'BUR', { is_dislodged: true });
    const dislodged = draw([out]);
    expect(dislodged.token(out)).toHaveTextContent('DISLODGED!');
    expect(
      dislodged.container.querySelector(
        '[data-testid="dislodged-unit-indicator"]',
      ),
    ).not.toBeNull();

    const orders: Record<string, Order> = {
      [out.id]: orderFor(out, 'DISBAND', { is_explicit: true }),
    };
    const disbanding = draw([out], { orders });
    expect(disbanding.token(out)).toHaveTextContent('✕ DISBAND');
    expect(disbanding.token(out)).not.toHaveTextContent('DISLODGED!');
  });

  it("keeps a dislodged unit's default DISBAND off the board until it is chosen (#257)", () => {
    const out = unitAt('FRANCE', 'A', 'BUR', { is_dislodged: true });
    const orders: Record<string, Order> = {
      [out.id]: orderFor(out, 'DISBAND', { is_explicit: false }),
    };
    const live = draw([out], { orders });
    expect(live.token(out)).toHaveTextContent('DISLODGED!');
    expect(live.token(out)).not.toHaveTextContent('✕ DISBAND');

    // A past turn shows the disband that happened.
    const past = draw([out], { orders, controlPower: null });
    expect(past.token(out)).toHaveTextContent('✕ DISBAND');
  });

  it('badges supports to hold, and the worst issue', () => {
    const issue = (severity: 'error' | 'warning') =>
      ({ severity }) as ValidationIssue;
    const { token } = draw([A_PAR, A_MAR], {
      supportCountByUnitId: { [A_PAR.id]: 2 },
      issuesByUnit: {
        [A_PAR.id]: [issue('warning')],
        [A_MAR.id]: [issue('warning'), issue('error')],
      },
    });
    expect(token(A_PAR)).toHaveTextContent('+2');
    const badge = (u: Unit) =>
      Array.from(token(u).querySelectorAll('circle')).find(
        (c) => c.getAttribute('r') === '10.5',
      );
    expect(badge(A_PAR)).toHaveAttribute('fill', '#f59e0b');
    expect(badge(A_MAR)).toHaveAttribute('fill', '#dc2626');
  });

  it('shows hold-support +N badges on SUPPORT and CONVOY units without drawing a hold ring, and hides them on MOVE units', () => {
    const F_MAR = unitAt('FRANCE', 'F', 'MAR');
    const { token } = draw([A_PAR, A_MAR, F_MAR], {
      orders: {
        [A_PAR.id]: orderFor(A_PAR, 'SUPPORT', {
          aux_unit_origin: 'MAR',
          target: 'MAR',
        }),
        [F_MAR.id]: orderFor(F_MAR, 'CONVOY', {
          aux_unit_origin: 'PAR',
          target: 'BUR',
        }),
        [A_MAR.id]: orderFor(A_MAR, 'MOVE', { target: 'BUR' }),
      },
      supportCountByUnitId: {
        [A_PAR.id]: 1,
        [F_MAR.id]: 2,
        [A_MAR.id]: 1,
      },
    });
    expect(token(A_PAR)).toHaveTextContent('+1');
    expect(token(A_PAR).querySelector('polygon[stroke="#eab308"]')).toBeNull();
    expect(token(F_MAR)).toHaveTextContent('+2');
    expect(token(F_MAR).querySelector('polygon[stroke="#eab308"]')).toBeNull();
    expect(token(A_MAR)).not.toHaveTextContent('+1');
  });

  it("hides a foreign unit's issues and supports", () => {
    const { token } = draw([A_BUR_GER], {
      issuesByUnit: {
        [A_BUR_GER.id]: [{ severity: 'error' } as ValidationIssue],
      },
    });
    expect(token(A_BUR_GER)).not.toHaveTextContent('!');
  });

  it('fades a unit that a simulation moves away, unless it is selected', () => {
    const orders = { [A_PAR.id]: orderFor(A_PAR, 'MOVE', { target: 'BUR' }) };
    const sim = {
      resolutions: {
        [A_PAR.id]: { succeeded: true } as OrderResolution,
      },
    } as unknown as SimulationResult;
    expect(
      draw([A_PAR], { orders, simulationResult: sim }).token(A_PAR),
    ).toHaveAttribute('opacity', '1');
    const shown = draw([A_PAR], {
      orders,
      simulationResult: sim,
      showSimulationOverlay: true,
    });
    expect(shown.token(A_PAR)).toHaveAttribute('opacity', '0.62');
    const selected = draw([A_PAR], {
      orders,
      simulationResult: sim,
      showSimulationOverlay: true,
      selectedUnit: A_PAR,
    });
    expect(selected.token(A_PAR)).toHaveAttribute('opacity', '1');
  });
});

describe('UnitsLayer highlights', () => {
  // The body of a classic army: its rim colour shows ownership, selection and status.
  const rimOf = (g: SVGGElement) =>
    g.querySelector('circle[r="17"]')?.getAttribute('stroke');
  const liftOf = (g: SVGGElement) =>
    g.querySelector<SVGGElement>('[data-lift]')?.dataset.lift ?? null;

  it('gives your own pieces a gold rim and draws no ring around them', () => {
    const { token } = draw([A_PAR, A_BUR_GER]);
    expect(rimOf(token(A_PAR))).toBe(OWN_RIM);
    expect(rimOf(token(A_BUR_GER))).toBe(DEFAULT_RIM);
    // No "yours" ring and no dashed ring for a unit that has no order yet.
    expect(token(A_PAR).querySelector('[stroke="#fef08a"]')).toBeNull();
    expect(token(A_PAR).querySelector('polygon')).toBeNull();
    expect(token(A_PAR).querySelector('[stroke-dasharray]')).toBeNull();
    // Nothing to ring means no empty ring group either.
    const emptyGroups = Array.from(
      token(A_PAR).querySelectorAll(':scope > g'),
    ).filter((g) => g.children.length === 0);
    expect(emptyGroups).toHaveLength(0);
  });

  it('rings a unit only for an explicit hold, never a default one', () => {
    const implicit = draw([A_PAR], {
      orders: { [A_PAR.id]: orderFor(A_PAR, 'HOLD', { is_explicit: false }) },
    });
    expect(implicit.token(A_PAR).querySelector('polygon')).toBeNull();
    const explicit = draw([A_PAR], {
      orders: { [A_PAR.id]: orderFor(A_PAR, 'HOLD', { is_explicit: true }) },
    });
    expect(explicit.token(A_PAR).querySelector('polygon')).toHaveAttribute(
      'stroke',
      '#eab308',
    );
  });

  it('lifts the selected unit with a gold rim, draws it last and rings nothing', () => {
    const { container, token } = draw([A_PAR, A_MAR], {
      selectedUnit: A_PAR,
    });
    const lifted = token(A_PAR).querySelector('[data-lift]');
    expect(lifted).toHaveAttribute('data-lift', 'selected');
    expect(lifted).toHaveAttribute('transform', 'scale(1.25)');
    expect(lifted).toHaveAttribute('filter', `url(#${PIECE_LIFT_FILTER_ID})`);
    expect(rimOf(token(A_PAR))).toBe(OWN_RIM);
    expect(token(A_PAR).querySelector('[stroke="#f59e0b"]')).toBeNull();
    expect(liftOf(token(A_MAR))).toBeNull();
    const order = Array.from(
      container.querySelectorAll('[data-testid="unit-token"]'),
    ).map((g) => g.getAttribute('data-unit-id'));
    expect(order).toEqual([A_MAR.id, A_PAR.id]);
  });

  it('lifts a hovered unit a little, only if it can be ordered', () => {
    const own = draw([A_PAR], { hoveredUnitId: A_PAR.id });
    expect(liftOf(own.token(A_PAR))).toBe('hovered');
    expect(own.token(A_PAR).querySelector('[data-lift]')).toHaveAttribute(
      'transform',
      'scale(1.1)',
    );
    expect(rimOf(own.token(A_PAR))).toBe(HOVER_RIM);
    const foreign = draw([A_BUR_GER], { hoveredUnitId: A_BUR_GER.id });
    expect(liftOf(foreign.token(A_BUR_GER))).toBeNull();
  });

  it('lifts a past turn unit focused from the order list like a selected one', () => {
    const { token } = draw([A_BUR_GER], {
      controlPower: null,
      hoveredUnitId: A_BUR_GER.id,
    });
    expect(liftOf(token(A_BUR_GER))).toBe('selected');
  });

  it('keeps the dislodged and disband rims over every other rim', () => {
    const out = unitAt('FRANCE', 'A', 'BUR', { is_dislodged: true });
    const dislodged = draw([out], { selectedUnit: out });
    expect(rimOf(dislodged.token(out))).toBe('#fdba74');
    // A winter disband: the unit stands where it is, and is still your own.
    const disbanding = draw([A_PAR], {
      selectedUnit: A_PAR,
      orders: {
        [A_PAR.id]: orderFor(A_PAR, 'DISBAND', { is_explicit: true }),
      },
    });
    expect(rimOf(disbanding.token(A_PAR))).toBe('#fca5a5');
  });

  it('draws the hold ring only in the Movement phase (#970)', () => {
    const orders = {
      [A_PAR.id]: orderFor(A_PAR, 'HOLD', { is_explicit: true }),
    };
    expect(
      draw([A_PAR], { orders, phase: 'Movement' })
        .token(A_PAR)
        .querySelector('polygon[stroke="#eab308"]'),
    ).not.toBeNull();
    expect(
      draw([A_PAR], { orders, phase: 'Retreats' })
        .token(A_PAR)
        .querySelector('polygon[stroke="#eab308"]'),
    ).toBeNull();
    expect(
      draw([A_PAR], { orders, phase: 'Adjustments' })
        .token(A_PAR)
        .querySelector('polygon[stroke="#eab308"]'),
    ).toBeNull();
  });

  it('marks an auto-disbanded unit on a past turn even when its stored order is HOLD (#966)', () => {
    const orders = {
      [A_PAR.id]: orderFor(A_PAR, 'HOLD', { is_explicit: false }),
    };
    const sim = {
      resolutions: {
        [A_PAR.id]: {
          order_type: 'DISBAND',
          succeeded: true,
        } as OrderResolution,
      },
    } as unknown as SimulationResult;
    const past = draw([A_PAR], {
      controlPower: null,
      orders,
      showSimulationOverlay: true,
      simulationResult: sim,
      phase: 'Adjustments',
    });
    expect(past.token(A_PAR)).toHaveTextContent('✕ DISBAND');
    expect(rimOf(past.token(A_PAR))).toBe('#fca5a5');
  });

  it('treats simRes.dislodged like is_dislodged on a past turn and drops the hold ring (#965)', () => {
    const orders = {
      [A_PAR.id]: orderFor(A_PAR, 'HOLD', { is_explicit: true }),
    };
    const sim = {
      resolutions: {
        [A_PAR.id]: {
          order_type: 'HOLD',
          succeeded: false,
          dislodged: true,
        } as OrderResolution,
      },
    } as unknown as SimulationResult;
    const past = draw([A_PAR], {
      controlPower: null,
      orders,
      showSimulationOverlay: true,
      simulationResult: sim,
      phase: 'Movement',
    });
    expect(
      past
        .token(A_PAR)
        .querySelector('[data-testid="dislodged-unit-indicator"]'),
    ).not.toBeNull();
    expect(
      past.token(A_PAR).querySelector('polygon[stroke="#eab308"]'),
    ).toBeNull();
    expect(rimOf(past.token(A_PAR))).toBe('#fdba74');
  });
});
