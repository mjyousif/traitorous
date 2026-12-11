// @vitest-environment jsdom

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { getPowerMeta } from '../../map/mapPackStore';
import {
  A_BRE,
  A_PAR,
  ALL_UNITS,
  F_ENG,
  issue,
  MACRO_PROVINCES,
  OPTIONS_A_BRE,
  unitsByProvince,
} from '../../test/macroFixtures';
import { orderFor, unitAt } from '../../test/mapFixtures';

import { UnitMacroCard } from './UnitMacroCard';

type Props = Parameters<typeof UnitMacroCard>[0];

const card = (over: Partial<Props> = {}) => {
  const fns = {
    onSelectUnit: vi.fn(),
    onHoverUnit: vi.fn(),
    onHighlightProvinces: vi.fn(),
    onUpdateOrder: vi.fn(),
    handleOrderTypeChange: vi.fn(),
  };
  const props: Props = {
    unit: A_BRE,
    order: orderFor(A_BRE, 'HOLD', { is_explicit: false }),
    powerMeta: getPowerMeta('FRANCE'),
    provinces: MACRO_PROVINCES,
    units: ALL_UNITS,
    unitsByProv: unitsByProvince(ALL_UNITS),
    orders: {},
    reachable: [{ province: 'PAR', coasts: [] }],
    validRetreats: [],
    unitOptions: OPTIONS_A_BRE,
    summary: { verb: 'HOLD', targetText: 'Holding Brest', badgeColor: '#555' },
    unitIssues: [],
    simRes: null,
    isSelected: false,
    isHovered: false,
    hasError: false,
    hasWarn: false,
    isDisbanding: false,
    isRetreatPhase: false,
    isAdjustmentPhase: false,
    buildCount: 0,
    ...fns,
    ...over,
  };
  const view = render(<UnitMacroCard {...props} />);
  const root = view.container.firstElementChild as HTMLElement;
  return { ...view, root, ...fns };
};

const pill = (root: HTMLElement) =>
  root.querySelector('[data-testid="unit-mini-pill"]')?.textContent?.trim();

describe('UnitMacroCard header', () => {
  it("shows the province, the unit type and the unit's coast", () => {
    const fleet = unitAt('FRANCE', 'F', 'BRE', { coast: 'NC' });
    const { root } = card({ unit: fleet });
    expect(
      root.querySelector('[data-testid="unit-prov-title"]'),
    ).toHaveTextContent('Brest');
    expect(
      root.querySelector('[data-testid="unit-type-badge"]'),
    ).toHaveAttribute('data-unit-type', 'fleet');
    expect(
      card().root.querySelector('[data-testid="unit-type-badge"]'),
    ).toHaveAttribute('data-unit-type', 'army');
  });

  it('colours the icon by power, orange when dislodged, red when disbanding, and respects unitMark', () => {
    const badge = (r: HTMLElement) =>
      r.querySelector('[data-testid="unit-type-badge"]') as HTMLElement;
    expect(badge(card().root)).toHaveAttribute('data-unit-mark', 'icons');
    expect(badge(card({ unitMark: 'vehicles' }).root)).toHaveAttribute(
      'data-unit-mark',
      'vehicles',
    );
    const dislodged = unitAt('FRANCE', 'A', 'BRE', { is_dislodged: true });
    const d = card({ unit: dislodged });
    // The theme draws the stripe (orange and red in Default) from the card's accent.
    expect(d.root).toHaveAttribute('data-accent', 'warning');
    const x = card({ isDisbanding: true });
    expect(x.root).toHaveAttribute('data-accent', 'danger');
  });

  it.each<[string, Partial<Props>, string | undefined]>([
    ['unordered', {}, undefined],
    [
      'explicit',
      { order: orderFor(A_BRE, 'MOVE', { target: 'PAR' }) },
      undefined,
    ],
    [
      'a move with no destination yet',
      {
        order: orderFor(A_BRE, 'MOVE', { target: null }),
        hasError: true,
      },
      undefined,
    ],
    ['warning', { hasWarn: true }, undefined],
    ['error', { hasError: true, hasWarn: true }, undefined],
    ['disbanding', { isDisbanding: true, hasError: true }, 'Disbanding'],
    [
      'dislodged',
      {
        unit: unitAt('FRANCE', 'A', 'BRE', { is_dislodged: true }),
        isDisbanding: true,
      },
      'Dislodged',
    ],
    ['winter', { isAdjustmentPhase: true }, 'Retained'],
    [
      'a unit waiting out a retreat phase',
      { isRetreatPhase: true },
      'Retained',
    ],
  ])('status pill: %s', (_name, over, label) => {
    expect(pill(card(over).root)).toBe(label);
  });

  it('flags the card as selected, hovered, in error or in warning', () => {
    const { root } = card({
      isSelected: true,
      isHovered: true,
      hasError: true,
    });
    expect(root).toHaveAttribute('data-selected', 'true');
    expect(root).toHaveAttribute('data-hovered', 'true');
    expect(root).toHaveAttribute('data-status', 'error');
    expect(card({ hasWarn: true }).root).toHaveAttribute(
      'data-status',
      'warning',
    );
    expect(card({ hasError: true, hasWarn: true }).root).toHaveAttribute(
      'data-status',
      'error',
    );
  });

  it('omits the bottom behavior bar', () => {
    expect(
      card().root.querySelector('[data-testid="behavior-verb-tag"]'),
    ).toBeNull();

    const { root } = card({
      order: orderFor(A_BRE, 'MOVE', { target: 'PAR' }),
      summary: { verb: 'MOVE', targetText: 'to Paris', badgeColor: '#123456' },
    });
    expect(root.querySelector('[data-testid="behavior-verb-tag"]')).toBeNull();
    expect(
      root.querySelector('[data-testid="behavior-target-text"]'),
    ).toBeNull();
  });
});

describe('UnitMacroCard pointer behaviour', () => {
  it('selects on click and deselects a selected card', () => {
    const a = card();
    fireEvent.click(a.root);
    expect(a.onSelectUnit).toHaveBeenCalledWith(A_BRE.id);
    a.unmount();
    const b = card({ isSelected: true });
    fireEvent.click(b.root);
    expect(b.onSelectUnit).toHaveBeenCalledWith(null);
  });

  it("highlights the unit's province, target and supported unit while hovered", () => {
    const { root, onHoverUnit, onHighlightProvinces } = card({
      order: orderFor(A_BRE, 'SUPPORT', {
        target: 'PIC',
        aux_unit_origin: 'PAR',
      }),
    });
    fireEvent.pointerEnter(root, { pointerType: 'mouse' });
    expect(onHoverUnit).toHaveBeenCalledWith(A_BRE.id);
    expect(onHighlightProvinces).toHaveBeenCalledWith(['BRE', 'PIC', 'PAR']);
    fireEvent.pointerLeave(root, { pointerType: 'mouse' });
    expect(onHoverUnit).toHaveBeenLastCalledWith(null);
    expect(onHighlightProvinces).toHaveBeenLastCalledWith([]);
  });

  it('ignores a touch, so a tap leaves no hover behind', () => {
    const { root, onHoverUnit, onHighlightProvinces } = card();
    fireEvent.pointerEnter(root, { pointerType: 'touch' });
    fireEvent.pointerLeave(root, { pointerType: 'touch' });
    expect(onHoverUnit).not.toHaveBeenCalled();
    expect(onHighlightProvinces).not.toHaveBeenCalled();
  });

  it('picking an order type selects the unit once, and never deselects it', () => {
    const { onSelectUnit, handleOrderTypeChange } = card();
    fireEvent.click(screen.getByTestId('btn-order-type-MOVE'));
    expect(handleOrderTypeChange).toHaveBeenCalledWith(A_BRE, 'MOVE');
    expect(onSelectUnit).toHaveBeenCalledTimes(1);
    expect(onSelectUnit).toHaveBeenCalledWith(A_BRE.id);
  });

  it('leaves an already selected unit selected when an order type is picked', () => {
    const { onSelectUnit, handleOrderTypeChange } = card({ isSelected: true });
    fireEvent.click(screen.getByTestId('btn-order-type-SUPPORT'));
    expect(handleOrderTypeChange).toHaveBeenCalledWith(A_BRE, 'SUPPORT');
    expect(onSelectUnit).not.toHaveBeenCalled();
  });

  it('skips selecting the unit on order-type click when selectOnOrderTypeChange is false, while card click still selects', () => {
    const { root, onSelectUnit, handleOrderTypeChange } = card({
      selectOnOrderTypeChange: false,
    });
    fireEvent.click(screen.getByTestId('btn-order-type-MOVE'));
    expect(handleOrderTypeChange).toHaveBeenCalledWith(A_BRE, 'MOVE');
    expect(onSelectUnit).not.toHaveBeenCalled();
    fireEvent.click(root);
    expect(onSelectUnit).toHaveBeenCalledTimes(1);
    expect(onSelectUnit).toHaveBeenCalledWith(A_BRE.id);
  });
});

describe('UnitMacroCard order controls', () => {
  it("movement: tabs and the selects of the unit's order", () => {
    const { root } = card({
      order: orderFor(A_BRE, 'MOVE', { target: 'PAR' }),
    });
    const controls = root.querySelector(
      '[data-testid="unit-inline-controls"]',
    ) as HTMLElement;
    expect(controls.children[0]).toHaveAttribute(
      'data-testid',
      'order-type-tabs',
    );
    expect(
      controls.querySelector('[data-testid="select-order-target"]'),
    ).not.toBeNull();
  });

  it('movement: a hold has tabs and no selects', () => {
    const { root } = card();
    expect(root.querySelectorAll('select')).toHaveLength(0);
    expect(
      root.querySelectorAll('[data-testid="order-type-tabs"] button').length,
    ).toBeGreaterThan(0);
  });

  it('retreat: a dislodged unit gets the retreat tabs and its select', () => {
    const dislodged = unitAt('FRANCE', 'A', 'BRE', { is_dislodged: true });
    const { root } = card({
      unit: dislodged,
      isRetreatPhase: true,
      validRetreats: [{ province: 'PAR', coasts: [] }],
      order: orderFor(dislodged, 'RETREAT', { target: 'PAR' }),
    });
    expect(screen.getByTestId('btn-order-retreat')).toBeInTheDocument();
    expect(
      root.querySelector('[data-testid="select-retreat-target"]'),
    ).not.toBeNull();
  });

  it('retreat: a unit that stands gets nothing to choose', () => {
    const { root } = card({ isRetreatPhase: true });
    expect(
      root.querySelector('[data-testid="unit-inline-controls"]')?.innerHTML,
    ).toBe('');
  });

  it('winter: keep or disband only when units must go, and never a select', () => {
    const owed = card({
      isAdjustmentPhase: true,
      buildCount: -1,
      order: orderFor(A_BRE, 'MOVE', { target: 'PAR' }),
    });
    expect(screen.getByTestId('btn-adjustment-keep')).toBeInTheDocument();
    expect(owed.root.querySelectorAll('select')).toHaveLength(0);
    owed.unmount();
    const none = card({ isAdjustmentPhase: true, buildCount: 1 });
    expect(
      none.root.querySelector('[data-testid="unit-inline-controls"]')
        ?.innerHTML,
    ).toBe('');
  });
});

describe('UnitMacroCard diagnostics and simulation', () => {
  it('hides issues by default and reveals them when clicking the upper-right icon', () => {
    const { root } = card({
      hasError: true,
      unitIssues: [issue(A_PAR, 'error', 'e1'), issue(A_PAR, 'info', 'i1')],
    });
    expect(
      root.querySelectorAll('[data-testid="unit-diagnostic-alert"]'),
    ).toHaveLength(0);

    fireEvent.click(screen.getByTestId('btn-unit-warning-toggle'));
    const alerts = root.querySelectorAll(
      '[data-testid="unit-diagnostic-alert"]',
    );
    expect(alerts).toHaveLength(2);
    expect(alerts[0]).toHaveAttribute('data-severity', 'error');
    expect(alerts[0]).toHaveTextContent('Title e1: Message e1');
    expect(alerts[1]).toHaveAttribute('data-severity', 'info');
  });

  it('shows how a simulated order resolved', () => {
    const ok = card({
      simRes: {
        unit_id: A_BRE.id,
        origin: 'BRE',
        order_type: 'MOVE',
        succeeded: true,
        bounced: false,
        cut: false,
        dislodged: false,
        reason: 'Moved.',
      } as never,
    });
    expect(
      ok.root.querySelector('[data-testid="unit-sim-result-strip"]'),
    ).toHaveAttribute('data-outcome', 'ok');
    expect(
      ok.root.querySelector('[data-testid="unit-sim-result-strip"]'),
    ).toHaveTextContent('✓ SIMULATED: Moved.');
    ok.unmount();
    const bad = card({
      simRes: { succeeded: false, reason: 'Bounced.' } as never,
    });
    expect(
      bad.root.querySelector('[data-testid="unit-sim-result-strip"]'),
    ).toHaveAttribute('data-outcome', 'fail');
    expect(
      bad.root.querySelector('[data-testid="unit-sim-result-strip"]'),
    ).toHaveTextContent('✕ BOUNCED / CUT: Bounced.');
  });

  it('shows no strip without a result', () => {
    expect(
      card().root.querySelector('[data-testid="unit-sim-result-strip"]'),
    ).toBeNull();
  });
});

describe('UnitMacroCard convoy tab', () => {
  it('offers Convoy to a fleet at sea', () => {
    card({ unit: F_ENG, order: orderFor(F_ENG, 'HOLD') });
    expect(screen.getByTestId('btn-order-type-CONVOY')).toBeInTheDocument();
  });
});

describe('UnitMacroCard compact dropdown hover', () => {
  it('highlights the hovered dropdown option province on the map and restores on leave', () => {
    const { root, onHighlightProvinces } = card({
      compact: true,
      unitOptions: null,
      order: orderFor(A_BRE, 'SUPPORT', {
        target: 'PIC',
        aux_unit_origin: 'PAR',
      }),
    });
    fireEvent.pointerEnter(root, { pointerType: 'mouse' });
    expect(onHighlightProvinces).toHaveBeenLastCalledWith([
      'BRE',
      'PIC',
      'PAR',
    ]);

    fireEvent.click(screen.getByTestId('select-support-unit'));
    const parisOpt = screen.getByRole('option', { name: /Paris/ });
    fireEvent.pointerEnter(parisOpt, { pointerType: 'mouse' });
    expect(onHighlightProvinces).toHaveBeenLastCalledWith(['PAR']);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onHighlightProvinces).toHaveBeenLastCalledWith([
      'BRE',
      'PIC',
      'PAR',
    ]);
  });

  it('clears card hover when pointer moves outside after a dropdown option click unmounts the menu', () => {
    const { root, onHoverUnit, onHighlightProvinces } = card({
      compact: true,
      unitOptions: null,
      order: orderFor(A_BRE, 'SUPPORT', {
        target: 'PIC',
        aux_unit_origin: 'PAR',
      }),
    });
    fireEvent.pointerEnter(root, { pointerType: 'mouse' });
    fireEvent.click(screen.getByTestId('select-support-unit'));
    fireEvent.click(screen.getByRole('option', { name: /Paris/ }));

    // Simulate Chromium skipping pointerLeave after the clicked menu unmounts.
    fireEvent.pointerMove(document.body, { pointerType: 'mouse' });
    expect(onHoverUnit).toHaveBeenLastCalledWith(null);
    expect(onHighlightProvinces).toHaveBeenLastCalledWith([]);
  });

  it('uses native select elements when useNativeSelect is true (mobile sheet)', () => {
    const first = card({
      compact: true,
      useNativeSelect: true,
      unitOptions: null,
      order: orderFor(A_BRE, 'SUPPORT', {
        target: 'PIC',
        aux_unit_origin: 'PAR',
      }),
    });
    expect(screen.getByTestId('select-support-unit').tagName).toBe('SELECT');
    expect(screen.getByTestId('select-support-target').tagName).toBe('SELECT');
    first.unmount();

    card({
      compact: false,
      useNativeSelect: true,
      unitOptions: null,
      order: orderFor(A_BRE, 'SUPPORT', {
        target: 'PIC',
        aux_unit_origin: 'PAR',
      }),
    });
    expect(screen.getByTestId('select-support-unit').tagName).toBe('SELECT');
    expect(screen.getByTestId('select-support-target').tagName).toBe('SELECT');
  });
});

describe('UnitMacroCard compact warning toggle (#271)', () => {
  const warnRow = (over: Partial<Props> = {}) =>
    card({
      compact: true,
      hasWarn: true,
      unitIssues: [issue(A_BRE, 'warning', 'w1')],
      ...over,
    });
  const alerts = (root: HTMLElement) =>
    root.querySelectorAll('[data-testid="unit-diagnostic-alert"]');

  it('glows as a warning row with the explanation closed by default', () => {
    const { root } = warnRow();
    expect(root).toHaveAttribute('data-status', 'warning');
    expect(root).toHaveAttribute('data-compact', 'true');
    expect(alerts(root)).toHaveLength(0);
    expect(screen.queryByText(/Message w1/)).not.toBeInTheDocument();
    const toggle = screen.getByTestId('btn-unit-warning-toggle');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveAccessibleName('Show warning');
  });

  it('opens and closes the explanation without selecting the unit', () => {
    const { root, onSelectUnit } = warnRow();
    const toggle = screen.getByTestId('btn-unit-warning-toggle');

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle).toHaveAccessibleName('Hide warning');
    expect(alerts(root)).toHaveLength(1);
    expect(alerts(root)[0]).toHaveAttribute('data-severity', 'warning');
    expect(screen.getByText(/Message w1/)).toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(alerts(root)).toHaveLength(0);
    expect(onSelectUnit).not.toHaveBeenCalled();
  });

  it('keeps all alerts (including info) closed until toggled', () => {
    const { root } = warnRow({
      unitIssues: [issue(A_BRE, 'warning', 'w1'), issue(A_BRE, 'info', 'i1')],
    });
    expect(alerts(root)).toHaveLength(0);
    fireEvent.click(screen.getByTestId('btn-unit-warning-toggle'));
    expect(alerts(root)).toHaveLength(2);
    expect(alerts(root)[1]).toHaveAttribute('data-severity', 'info');
  });

  it('uses the clickable icon toggle for error rows and detailed cards too', () => {
    const errorRow = card({
      compact: true,
      hasError: true,
      hasWarn: true,
      unitIssues: [issue(A_BRE, 'error', 'e1'), issue(A_BRE, 'warning', 'w1')],
    });
    expect(alerts(errorRow.root)).toHaveLength(0);
    const errToggle = screen.getByTestId('btn-unit-warning-toggle');
    expect(errToggle).toHaveAttribute('data-severity', 'error');
    fireEvent.click(errToggle);
    expect(alerts(errorRow.root)).toHaveLength(2);
    errorRow.unmount();

    const detailed = warnRow({ compact: false });
    expect(alerts(detailed.root)).toHaveLength(0);
    const detToggle = screen.getByTestId('btn-unit-warning-toggle');
    expect(detToggle).toHaveAttribute('data-severity', 'warning');
    fireEvent.click(detToggle);
    expect(alerts(detailed.root)).toHaveLength(1);
  });
});

describe('UnitMacroCard compact mode in Adjustments and Retreats (#285)', () => {
  it('renders a compact Retained row in Adjustments when no disbands are needed', () => {
    const { root } = card({
      compact: true,
      isAdjustmentPhase: true,
      buildCount: 1,
    });
    expect(root).toHaveAttribute('data-compact', 'true');
    expect(screen.getByTestId('unit-compact-row')).toBeInTheDocument();
    expect(screen.getByTestId('unit-mini-pill')).toHaveTextContent('Retained');
    expect(screen.queryByTestId('order-type-tabs')).not.toBeInTheDocument();
  });

  it('renders compact Keep / Disband buttons in Adjustments when disbanding is required', () => {
    const { root, handleOrderTypeChange } = card({
      compact: true,
      isAdjustmentPhase: true,
      buildCount: -1,
    });
    expect(root).toHaveAttribute('data-compact', 'true');
    const keepBtn = screen.getByTestId('btn-adjustment-keep');
    const disbandBtn = screen.getByTestId('btn-adjustment-disband');
    expect(keepBtn).toHaveTextContent('Keep');
    expect(disbandBtn).toHaveTextContent('Disband');
    fireEvent.click(disbandBtn);
    expect(handleOrderTypeChange).toHaveBeenCalledWith(A_BRE, 'DISBAND');
  });

  it('renders a compact Retained row for non-dislodged units in Retreats', () => {
    const { root } = card({
      compact: true,
      isRetreatPhase: true,
    });
    expect(root).toHaveAttribute('data-compact', 'true');
    expect(screen.getByTestId('unit-compact-row')).toBeInTheDocument();
    expect(screen.getByTestId('unit-mini-pill')).toHaveTextContent('Retained');
  });

  it('renders compact icon tabs and retreat select below for dislodged units in Retreats', () => {
    const dislodged = unitAt('FRANCE', 'A', 'BRE', { is_dislodged: true });
    const { root, onUpdateOrder } = card({
      unit: dislodged,
      order: orderFor(dislodged, 'RETREAT', { target: 'PIC' }),
      compact: true,
      isRetreatPhase: true,
      validRetreats: [
        { province: 'PIC', coasts: [] },
        { province: 'PAR', coasts: [] },
      ],
    });
    expect(root).toHaveAttribute('data-compact', 'true');
    expect(screen.getByTestId('btn-order-retreat')).toHaveAttribute(
      'aria-label',
      'Retreat',
    );
    expect(screen.getByTestId('btn-order-disband')).toHaveAttribute(
      'aria-label',
      'Disband',
    );
    const sel = screen.getByTestId('select-retreat-target');
    expect(sel).toHaveAttribute('data-compact', 'true');
    fireEvent.click(sel);
    fireEvent.click(screen.getByRole('option', { name: 'Paris' }));
    expect(onUpdateOrder).toHaveBeenCalledWith(
      expect.objectContaining({ order_type: 'RETREAT', target: 'PAR' }),
    );
  });

  it('uses native select for retreats when useNativeSelect is true', () => {
    const dislodged = unitAt('FRANCE', 'A', 'BRE', { is_dislodged: true });
    const { onUpdateOrder } = card({
      unit: dislodged,
      order: orderFor(dislodged, 'RETREAT', { target: 'PIC' }),
      compact: true,
      useNativeSelect: true,
      isRetreatPhase: true,
      validRetreats: [
        { province: 'PIC', coasts: [] },
        { province: 'PAR', coasts: [] },
      ],
    });
    const sel = screen.getByTestId(
      'select-retreat-target',
    ) as HTMLSelectElement;
    expect(sel.tagName).toBe('SELECT');
    expect(sel).toHaveAttribute('data-compact', 'true');
    fireEvent.change(sel, { target: { value: 'PAR' } });
    expect(onUpdateOrder).toHaveBeenCalledWith(
      expect.objectContaining({ order_type: 'RETREAT', target: 'PAR' }),
    );
  });
});
