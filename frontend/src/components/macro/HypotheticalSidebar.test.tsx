// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ProvinceInfo, Unit } from '../../types/diplomacy';
import { MacroSidebar, type MacroSidebarProps } from '../MacroSidebar';

const PROVINCES: Record<string, ProvinceInfo> = {
  PAR: {
    id: 'PAR',
    name: 'Paris',
    type: 'LAND',
    is_supply_center: true,
    home_power: 'FRANCE',
    coasts: [],
    army_adj: ['BUR'],
    fleet_adj: {},
  },
  MUN: {
    id: 'MUN',
    name: 'Munich',
    type: 'LAND',
    is_supply_center: true,
    home_power: 'GERMANY',
    coasts: [],
    army_adj: ['BUR'],
    fleet_adj: {},
  },
  BUR: {
    id: 'BUR',
    name: 'Burgundy',
    type: 'LAND',
    is_supply_center: false,
    home_power: null,
    coasts: [],
    army_adj: ['MUN', 'PAR'],
    fleet_adj: {},
  },
};

const UNITS: Unit[] = [
  {
    id: 'FRA_A_PAR',
    power: 'FRANCE',
    unit_type: 'A',
    province: 'PAR',
    coast: null,
    is_dislodged: false,
  },
  {
    id: 'GER_A_MUN',
    power: 'GERMANY',
    unit_type: 'A',
    province: 'MUN',
    coast: null,
    is_dislodged: false,
  },
];

function baseProps(
  overrides: Partial<MacroSidebarProps> = {},
): MacroSidebarProps {
  return {
    provinces: PROVINCES,
    units: UNITS,
    orders: {},
    ownership: {},
    activePower: 'FRANCE',
    finalizedPowers: [],
    isMultiplayer: true,
    sandboxMode: true,
    selectedUnitId: null,
    hoveredUnitId: null,
    issues: [],
    simulationResult: null,
    showSimulationOverlay: false,
    onSelectUnit: vi.fn(),
    onHoverUnit: vi.fn(),
    onHighlightProvinces: vi.fn(),
    onUpdateOrder: vi.fn(),
    onClearAllOrders: vi.fn(),
    onFinalizeClick: vi.fn(),
    onUnfinalizeClick: vi.fn(),
    onAdjudicateTurn: vi.fn(),
    onToggleSandboxMode: vi.fn(),
    onSaveSandboxClick: vi.fn(),
    ...overrides,
  };
}

describe('HypotheticalSidebar via MacroSidebar', () => {
  it('renders all nations units, nation filter, search, Clear All, Resolve, Save, and Exit on desktop', () => {
    const onClearAllOrders = vi.fn();
    const onAdjudicateTurn = vi.fn();
    const onToggleSandboxMode = vi.fn();
    const onSaveSandboxClick = vi.fn();

    render(
      <MacroSidebar
        {...baseProps({
          onClearAllOrders,
          onAdjudicateTurn,
          onToggleSandboxMode,
          onSaveSandboxClick,
        })}
      />,
    );

    expect(screen.getByTestId('hypothetical-header')).toHaveTextContent(
      'Testing Spring 1901 Movement',
    );
    expect(screen.getByTestId('btn-adjudicate-phase')).toHaveTextContent(
      'Simulate Phase',
    );
    expect(screen.getByTestId('hypothetical-filter-header')).toHaveTextContent(
      'Filters',
    );
    expect(screen.getByTestId('suggested-orders-FRANCE')).toBeInTheDocument();
    expect(screen.getByTestId('suggested-orders-GERMANY')).toBeInTheDocument();
    expect(screen.getAllByTestId('unit-macro-card')).toHaveLength(2);
    expect(screen.queryByTestId('btn-clear-all')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Revert/ })).toBeNull();

    // Search bar lives inside the Filters section below Units.
    const header = screen.getByTestId('hypothetical-header');
    expect(header).toContainElement(
      screen.getByTestId('suggestion-search-input'),
    );

    // Filter by search
    fireEvent.change(screen.getByTestId('suggestion-search-input'), {
      target: { value: 'Munich' },
    });
    expect(screen.queryByTestId('suggested-orders-FRANCE')).toBeNull();
    expect(screen.getByTestId('suggested-orders-GERMANY')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('suggestion-search-clear'));
    expect(screen.getByTestId('suggested-orders-FRANCE')).toBeInTheDocument();

    // Filter by unit type (Army / Fleet; selecting both clears to neither highlighted)
    expect(screen.queryByTestId('unit-filter-all')).toBeNull();
    const fleetBtn = screen.getByTestId('unit-filter-fleet');
    const armyBtn = screen.getByTestId('unit-filter-army');
    fireEvent.click(fleetBtn);
    expect(fleetBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('hypothetical-filter-empty')).toBeInTheDocument();
    fireEvent.click(armyBtn);
    expect(fleetBtn).toHaveAttribute('aria-pressed', 'false');
    expect(armyBtn).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('suggested-orders-FRANCE')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('btn-adjudicate-phase'));
    expect(onAdjudicateTurn).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('hypothetical-exit-btn'));
    expect(onToggleSandboxMode).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('btn-save-sandbox'));
    expect(onSaveSandboxClick).toHaveBeenCalledTimes(1);
  });

  it('renders the hypothetical sheet on mobile with Exit, Resolve, and Press', () => {
    const onOpenPress = vi.fn();
    const onToggleSandboxMode = vi.fn();
    const onAdjudicateTurn = vi.fn();

    render(
      <MacroSidebar
        {...baseProps({
          variant: 'sheet',
          sheetSnap: 'half',
          onOpenPress,
          onToggleSandboxMode,
          onAdjudicateTurn,
        })}
      />,
    );

    expect(screen.getByTestId('macro-sidebar')).toBeInTheDocument();
    expect(screen.getByTestId('suggested-orders-FRANCE')).toBeInTheDocument();
    expect(screen.getByTestId('suggested-orders-GERMANY')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('mobile-press-toggle'));
    expect(onOpenPress).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('hypothetical-exit-btn'));
    expect(onToggleSandboxMode).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('btn-adjudicate-phase'));
    expect(onAdjudicateTurn).toHaveBeenCalledTimes(1);
  });

  it('renders the hypothetical mode eye button to the right of Openings in live multiplayer', () => {
    const onToggleSandboxMode = vi.fn();
    render(
      <MacroSidebar
        {...baseProps({
          isMultiplayer: true,
          sandboxMode: false,
          season: 'Spring',
          year: 1901,
          phase: 'Movement',
          onToggleSandboxMode,
        })}
      />,
    );

    const openingsBtn = screen.getByTestId('btn-openings');
    const hypotheticalBtn = screen.getByTestId('btn-toggle-sandbox');
    expect(
      openingsBtn.compareDocumentPosition(hypotheticalBtn) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    fireEvent.click(hypotheticalBtn);
    expect(onToggleSandboxMode).toHaveBeenCalledTimes(1);
  });

  it('renders Reset in Hypothetical Mode on desktop and phone, and omits it in Saved Sandbox', () => {
    const onResetSandbox = vi.fn();
    const { rerender } = render(
      <MacroSidebar
        {...baseProps({
          isMultiplayer: true,
          sandboxMode: true,
          onResetSandbox,
        })}
      />,
    );
    const resetBtn = screen.getByTestId('btn-reset-sandbox');
    fireEvent.click(resetBtn);
    expect(onResetSandbox).toHaveBeenCalledTimes(1);

    rerender(
      <MacroSidebar
        {...baseProps({
          variant: 'sheet',
          isMultiplayer: true,
          sandboxMode: true,
          onResetSandbox,
        })}
      />,
    );
    fireEvent.click(screen.getByTestId('btn-reset-sandbox'));
    expect(onResetSandbox).toHaveBeenCalledTimes(2);

    rerender(
      <MacroSidebar
        {...baseProps({
          isMultiplayer: false,
          sandboxMode: false,
          onResetSandbox,
        })}
      />,
    );
    expect(screen.queryByTestId('btn-reset-sandbox')).toBeNull();
  });
});
