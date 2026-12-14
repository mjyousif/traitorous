// @vitest-environment jsdom

import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { getPowerMeta } from '../../map/mapPackStore';
import {
  A_BRE,
  A_PAR,
  ALL_UNITS,
  F_ENG,
  HOLD_ORDERS,
  issue,
  MACRO_PROVINCES,
  OPTIONS_A_BRE,
  progressFor,
} from '../../test/macroFixtures';
import { orderFor, unitAt } from '../../test/mapFixtures';
import type { SimulationResult } from '../../types/diplomacy';
import { UnitOrderList } from './UnitOrderList';

type Props = Parameters<typeof UnitOrderList>[0];

const list = (
  over: Partial<Props> = {},
  progressOver: Parameters<typeof progressFor>[0] = {},
) => {
  const fns = {
    onSelectUnit: vi.fn(),
    onHoverUnit: vi.fn(),
    onHighlightProvinces: vi.fn(),
    onUpdateOrder: vi.fn(),
  };
  const orders = over.orders ?? HOLD_ORDERS;
  const view = render(
    <UnitOrderList
      activePower="FRANCE"
      powerMeta={getPowerMeta('FRANCE')}
      progress={progressFor({ orders, ...progressOver })}
      provinces={MACRO_PROVINCES}
      units={ALL_UNITS}
      orders={orders}
      retreats={null}
      unitOptions={null}
      selectedUnitId={null}
      hoveredUnitId={null}
      simulationResult={null}
      simActive={false}
      isAdjustmentPhase={false}
      isRetreatPhase={false}
      isSheet={false}
      {...fns}
      {...over}
    />,
  );
  return { ...view, ...fns };
};

const cards = (c: HTMLElement) =>
  Array.from(
    c.querySelectorAll<HTMLElement>('[data-testid="unit-macro-card"]'),
  );

describe('UnitOrderList', () => {
  it('lists a card per unit of the power, headed by the unit count', () => {
    const { container } = list();
    expect(cards(container).map((c) => c.dataset.unitId)).toEqual([
      A_PAR.id,
      A_BRE.id,
      F_ENG.id,
    ]);
    expect(
      container.querySelector('[data-testid="macro-list-header"]'),
    ).toBeNull();
  });

  it('marks the selected and the hovered card', () => {
    const { container } = list({
      selectedUnitId: A_BRE.id,
      hoveredUnitId: F_ENG.id,
    });
    const [par, bre, eng] = cards(container);
    expect(par).not.toHaveAttribute('data-selected');
    expect(par).not.toHaveAttribute('data-hovered');
    expect(bre).toHaveAttribute('data-selected', 'true');
    expect(eng).toHaveAttribute('data-hovered', 'true');
  });

  it('hands each card its own issues and colours it by severity', () => {
    const { container } = list(
      {},
      { issues: [issue(A_PAR, 'error'), issue(A_BRE, 'warning')] },
    );
    const [par, bre, eng] = cards(container);
    expect(par).toHaveAttribute('data-status', 'error');
    expect(
      par.querySelector('[data-testid="btn-unit-warning-toggle"]'),
    ).toHaveAttribute('data-severity', 'error');
    expect(bre).toHaveAttribute('data-status', 'warning');
    expect(
      bre.querySelector('[data-testid="btn-unit-warning-toggle"]'),
    ).toHaveAttribute('data-severity', 'warning');
    expect(eng).not.toHaveAttribute('data-status');
    expect(
      eng.querySelector('[data-testid="btn-unit-warning-toggle"]'),
    ).toBeNull();
  });

  it('holds back the warning for the selected unit until its order is finished or it is deselected', () => {
    const blank = {
      ...orderFor(A_BRE, 'MOVE', { target: 'PAR' }),
      target: null,
    };
    const orders = { ...HOLD_ORDERS, [A_BRE.id]: blank };
    const issues = [issue(A_BRE, 'error')];
    const picked = list({ orders, selectedUnitId: A_BRE.id }, { issues });
    expect(cards(picked.container)[1]).not.toHaveAttribute('data-status');
    picked.unmount();
    const off = list({ orders, selectedUnitId: null }, { issues });
    expect(cards(off.container)[1]).toHaveAttribute('data-status', 'error');
  });

  it('shows the simulation result only while the simulation is on', () => {
    const simulationResult = {
      resolutions: {
        [A_PAR.id]: { succeeded: true, reason: 'Held.' },
      },
    } as unknown as SimulationResult;
    expect(
      list({ simulationResult, simActive: false }).container.querySelector(
        '[data-testid="unit-sim-result-strip"]',
      ),
    ).toBeNull();
    const { container } = list({ simulationResult, simActive: true });
    expect(
      container.querySelectorAll('[data-testid="unit-sim-result-strip"]'),
    ).toHaveLength(1);
    expect(
      cards(container)[0].querySelector(
        '[data-testid="unit-sim-result-strip"]',
      ),
    ).not.toBeNull();
  });

  it('puts the dislodged unit first in a retreat phase and offers it a retreat', () => {
    const dislodged = unitAt('FRANCE', 'A', 'MAR', { is_dislodged: true });
    const units = [A_PAR, dislodged];
    const { container } = list(
      {
        units,
        isRetreatPhase: true,
        retreats: { FRANCE: { 'A MAR': ['GAS'] } } as never,
        unitOptions: {
          [dislodged.id]: { ...OPTIONS_A_BRE, direct_moves: ['GAS'] },
        },
      },
      { units, isRetreatPhase: true },
    );
    expect(cards(container)[0].dataset.unitId).toBe(dislodged.id);
    expect(screen.getByTestId('btn-order-retreat')).toBeInTheDocument();
  });

  describe('picking an order type', () => {
    it('opens a MOVE with no destination, even when the unit has options', () => {
      const { onUpdateOrder } = list({
        unitOptions: {
          [A_BRE.id]: { ...OPTIONS_A_BRE, direct_moves: ['GAS'] },
        },
      });
      const bre = cards(document.body)[1];
      fireEvent.click(
        bre.querySelector('[data-testid="btn-order-type-MOVE"]') as HTMLElement,
      );
      expect(onUpdateOrder).toHaveBeenCalledWith(
        orderFor(A_BRE, 'MOVE', { target: null, via_convoy: false }),
      );
    });

    it('sends a hold, without options, for Hold', () => {
      const { onUpdateOrder } = list({
        orders: {
          ...HOLD_ORDERS,
          [A_PAR.id]: orderFor(A_PAR, 'MOVE', { target: 'BUR' }),
        },
      });
      fireEvent.click(
        cards(document.body)[0].querySelector(
          '[data-testid="btn-order-type-HOLD"]',
        ) as HTMLElement,
      );
      expect(onUpdateOrder).toHaveBeenCalledWith(orderFor(A_PAR, 'HOLD'));
    });
  });

  it('opens an incomplete RETREAT draft without auto-picking a destination', () => {
    const dislodged = unitAt('FRANCE', 'A', 'MAR', { is_dislodged: true });
    const units = [A_PAR, dislodged];
    const { onUpdateOrder } = list(
      {
        units,
        isRetreatPhase: true,
        retreats: { FRANCE: { 'A MAR': ['GAS', 'BUR'] } } as never,
      },
      { units, isRetreatPhase: true },
    );
    fireEvent.click(screen.getByTestId('btn-order-retreat'));
    expect(onUpdateOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        order_type: 'RETREAT',
        target: null,
        target_coast: null,
      }),
    );
  });

  describe('in winter', () => {
    const owed = (count: number, homes: string[]) => ({
      FRANCE: { count, homes },
    });

    it('lists a build slot per open home, headed by how many are assigned', () => {
      const builds = owed(2, ['MAR', 'BRE']) as never;
      const { container } = list(
        { isAdjustmentPhase: true },
        { isAdjustmentPhase: true, builds },
      );
      const headers = container.querySelectorAll(
        '[data-testid="macro-list-header"]',
      );
      expect(headers).toHaveLength(1);
      expect(headers[0]).toHaveTextContent('HOME BUILDS (0/2 ASSIGNED)');
      expect(
        Array.from(
          container.querySelectorAll<HTMLElement>(
            '[data-testid="build-macro-card"]',
          ),
        ).map((c) => c.dataset.homeProvince),
      ).toEqual(['MAR', 'BRE']);
    });

    it('words the build hint for a finger on the phone sheet', () => {
      const { container } = list(
        { isAdjustmentPhase: true, isSheet: true },
        { isAdjustmentPhase: true, builds: owed(1, ['MAR']) as never },
      );
      expect(
        container.querySelector(
          '[data-testid="macro-builds-wrapper"] [data-testid="macro-hint"]',
        ),
      ).toHaveTextContent('Tap a card or the map');
    });

    it('has no build slots when no home is free', () => {
      const { container } = list(
        { isAdjustmentPhase: true },
        { isAdjustmentPhase: true, builds: owed(1, []) as never },
      );
      expect(
        container.querySelector('[data-testid="macro-builds-wrapper"]'),
      ).toBeNull();
    });

    it('headlines the disbands when units must go', () => {
      const { container } = list(
        { isAdjustmentPhase: true },
        { isAdjustmentPhase: true, builds: owed(-1, []) as never },
      );
      const header = container.querySelector(
        '[data-testid="macro-list-header"]',
      ) as HTMLElement;
      expect(header).toHaveTextContent('DISBAND UNITS (0/1 SELECTED)');
      expect(header.dataset.sticky).toBe('true');
      expect(within(header).getByTestId('macro-unit-counts')).toHaveTextContent(
        '3 Units • 3 SCs',
      );
    });

    it('adds dislodged units to the disband header count', () => {
      const dislodged = unitAt('FRANCE', 'A', 'MAR', { is_dislodged: true });
      list(
        { isAdjustmentPhase: true },
        {
          units: [A_PAR, dislodged],
          isAdjustmentPhase: true,
          builds: owed(-1, []) as never,
        },
      );
      expect(screen.getAllByTestId('macro-unit-counts')[0]).toHaveTextContent(
        '1 Units (+1 Dislodged) • 3 SCs',
      );
    });

    it('words the build hint for desktop', () => {
      expect(
        list(
          { isAdjustmentPhase: true },
          { isAdjustmentPhase: true, builds: owed(1, ['MAR']) as never },
        ).container.querySelector('[data-testid="macro-hint"]'),
      ).toHaveTextContent('Click card or map');
    });

    it('gives each card the keep and disband choice when units must go', () => {
      list(
        { isAdjustmentPhase: true },
        { isAdjustmentPhase: true, builds: owed(-1, []) as never },
      );
      expect(screen.getAllByTestId('btn-adjustment-keep')).toHaveLength(3);
    });

    it('selects a build slot by its id', () => {
      const { onSelectUnit } = list(
        { isAdjustmentPhase: true },
        { isAdjustmentPhase: true, builds: owed(1, ['MAR']) as never },
      );
      fireEvent.click(screen.getByTestId('build-macro-card'));
      expect(onSelectUnit).toHaveBeenCalledWith('BUILD_FRANCE_MAR');
    });

    it('renders compact build and retained rows in winter when compactOrders is true', () => {
      const { container } = list(
        {
          isAdjustmentPhase: true,
          compactOrders: true,
        },
        { isAdjustmentPhase: true, builds: owed(1, ['MAR']) as never },
      );
      expect(screen.queryByTestId('btn-toggle-compact-orders')).toBeNull();
      expect(screen.getByTestId('build-compact-row')).toBeInTheDocument();
      expect(screen.getByTestId('btn-build-army')).toHaveAccessibleName(
        'Build Army',
      );
      expect(screen.getByTestId('btn-build-waive')).toHaveAccessibleName(
        'Waive build',
      );
      expect(
        container.querySelectorAll('[data-testid="unit-compact-row"]'),
      ).toHaveLength(3);
    });
  });

  it('does not render a compact toggle in retreats', () => {
    list(
      {
        isRetreatPhase: true,
        compactOrders: true,
      },
      { isRetreatPhase: true },
    );
    expect(screen.queryByTestId('btn-toggle-compact-orders')).toBeNull();
  });

  it('filters units by search query and army/fleet toggle', () => {
    list();
    expect(screen.getAllByTestId('unit-macro-card')).toHaveLength(3);

    fireEvent.click(screen.getByTestId('unit-filter-fleet'));
    expect(screen.getAllByTestId('unit-macro-card')).toHaveLength(1);
    expect(screen.getByTestId('unit-prov-title')).toHaveTextContent(
      'English Channel',
    );

    fireEvent.click(screen.getByTestId('unit-filter-army'));
    expect(screen.getAllByTestId('unit-macro-card')).toHaveLength(2);

    const search = screen.getByTestId('unit-search-input');
    fireEvent.change(search, { target: { value: 'par' } });
    expect(screen.getAllByTestId('unit-macro-card')).toHaveLength(1);
    expect(screen.getByTestId('unit-prov-title')).toHaveTextContent('Paris');

    fireEvent.change(search, { target: { value: 'xyz' } });
    expect(screen.queryAllByTestId('unit-macro-card')).toHaveLength(0);
    expect(screen.getByTestId('unit-filter-empty')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('unit-filter-reset'));
    expect(screen.getAllByTestId('unit-macro-card')).toHaveLength(3);
  });
});
