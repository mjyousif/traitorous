// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Order, ProvinceInfo, Unit } from '../../types/diplomacy';
import { MacroSidebar, type MacroSidebarProps } from '../MacroSidebar';

const PROVINCES: Record<string, ProvinceInfo> = {
  PAR: {
    id: 'PAR',
    name: 'Paris',
    type: 'LAND',
    is_supply_center: true,
    home_power: 'FRANCE',
    coasts: [],
    army_adj: ['BUR', 'PIC'],
    fleet_adj: {},
  },
  MUN: {
    id: 'MUN',
    name: 'Munich',
    type: 'LAND',
    is_supply_center: true,
    home_power: 'GERMANY',
    coasts: [],
    army_adj: ['BUR', 'RUH'],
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

const STAGED_ORDER: Order = {
  unit_id: 'GER_A_MUN',
  power: 'GERMANY',
  unit_type: 'A',
  origin: 'MUN',
  order_type: 'MOVE',
  target: 'BUR',
  via_convoy: false,
  is_explicit: true,
};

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
    sandboxMode: false,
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
    ...overrides,
  };
}

describe('SuggestionDraftSidebar via MacroSidebar', () => {
  it('always shows all units for the suggested countries even before any order is staged', () => {
    render(
      <MacroSidebar
        {...baseProps({
          suggestionDraft: {
            label: 'your suggestion to Germany',
            editablePowers: ['FRANCE', 'GERMANY'],
            orders: [],
            boardOrders: {},
            onStageOrder: vi.fn(),
            onRemoveOrder: vi.fn(),
            onDiscard: vi.fn(),
          },
        })}
      />,
    );

    expect(screen.getByTestId('macro-sidebar')).toBeInTheDocument();
    expect(screen.getByTestId('suggestion-draft-context')).toHaveTextContent(
      'Writing your suggestion to Germany',
    );
    expect(screen.getByTestId('suggested-orders-FRANCE')).toHaveTextContent(
      'France',
    );
    expect(screen.getByTestId('suggested-orders-GERMANY')).toHaveTextContent(
      'Germany',
    );
    expect(screen.getAllByTestId('unit-macro-card')).toHaveLength(2);
    // Unstaged units have no Revert button yet.
    expect(screen.queryByRole('button', { name: /^Revert/ })).toBeNull();
  });

  it('shows Revert inside staged unit cards and supports editing and discarding', () => {
    const onStageOrder = vi.fn();
    const onRemoveOrder = vi.fn();
    const onDiscard = vi.fn();

    render(
      <MacroSidebar
        {...baseProps({
          suggestionDraft: {
            label: 'your suggestion to Germany',
            editablePowers: ['FRANCE', 'GERMANY'],
            orders: [STAGED_ORDER],
            boardOrders: { [STAGED_ORDER.unit_id]: STAGED_ORDER },
            onStageOrder,
            onRemoveOrder,
            onDiscard,
          },
        })}
      />,
    );

    expect(screen.getByTestId('suggestion-orders-section')).toBeInTheDocument();
    expect(screen.queryByText('Orders by Nation')).toBeNull();
    expect(screen.getByTestId('press-suggestion-discard')).toHaveAttribute(
      'aria-label',
      'Close suggestion',
    );
    expect(screen.getByTestId('press-suggestion-discard')).toHaveTextContent(
      '',
    );
    expect(screen.queryByTestId('press-suggestion-send')).toBeNull();
    const cards = screen.getAllByTestId('unit-macro-card');
    expect(cards).toHaveLength(2);

    const franceCard = within(
      screen.getByTestId('suggested-orders-FRANCE'),
    ).getByTestId('unit-macro-card');
    expect(
      within(franceCard).queryByRole('button', { name: /^Revert/ }),
    ).toBeNull();

    const germanyCard = within(
      screen.getByTestId('suggested-orders-GERMANY'),
    ).getByTestId('unit-macro-card');
    fireEvent.click(within(germanyCard).getByRole('button', { name: 'Hold' }));
    expect(onStageOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        unit_id: 'GER_A_MUN',
        order_type: 'HOLD',
      }),
    );

    expect(
      within(germanyCard).queryByRole('button', { name: /^Revert/ }),
    ).toBeNull();

    fireEvent.click(screen.getByTestId('press-suggestion-discard'));
    expect(onDiscard).toHaveBeenCalledTimes(1);
  });

  it('renders the suggestion draft in the phone bottom sheet with Press toggle', () => {
    const onOpenPress = vi.fn();
    const onDiscard = vi.fn();

    render(
      <MacroSidebar
        {...baseProps({
          variant: 'sheet',
          sheetSnap: 'half',
          onOpenPress,
          suggestionDraft: {
            label: 'your suggestion to Germany',
            editablePowers: ['GERMANY'],
            orders: [STAGED_ORDER],
            boardOrders: { [STAGED_ORDER.unit_id]: STAGED_ORDER },
            onStageOrder: vi.fn(),
            onRemoveOrder: vi.fn(),
            onDiscard,
          },
        })}
      />,
    );

    expect(screen.getByTestId('macro-sidebar')).toBeInTheDocument();
    expect(screen.getByTestId('suggested-orders-GERMANY')).toBeInTheDocument();
    expect(screen.getByTestId('unit-macro-card')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('mobile-press-toggle'));
    expect(onOpenPress).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('press-suggestion-discard'));
    expect(onDiscard).toHaveBeenCalledTimes(1);
  });

  it('still collapses to the rail when collapsed=true on desktop', () => {
    render(
      <MacroSidebar
        {...baseProps({
          collapsed: true,
          suggestionDraft: {
            label: 'your suggestion to Germany',
            editablePowers: ['GERMANY'],
            orders: [],
            boardOrders: {},
            onStageOrder: vi.fn(),
            onRemoveOrder: vi.fn(),
            onDiscard: vi.fn(),
          },
        })}
      />,
    );

    expect(screen.getByTestId('macro-sidebar-collapsed')).toBeInTheDocument();
    expect(screen.queryByTestId('press-suggestion-draft')).toBeNull();
  });

  it('filters displayed units by search query and nation chips', () => {
    render(
      <MacroSidebar
        {...baseProps({
          suggestionDraft: {
            label: 'your suggestion to Germany',
            editablePowers: ['FRANCE', 'GERMANY'],
            orders: [STAGED_ORDER],
            boardOrders: { [STAGED_ORDER.unit_id]: STAGED_ORDER },
            onStageOrder: vi.fn(),
            onRemoveOrder: vi.fn(),
            onDiscard: vi.fn(),
          },
        })}
      />,
    );

    expect(screen.queryByTestId('turn-history-action')).toBeNull();

    // Search by province name narrows to Munich only.
    fireEvent.change(screen.getByTestId('suggestion-search-input'), {
      target: { value: 'Munich' },
    });
    expect(screen.queryByTestId('suggested-orders-FRANCE')).toBeNull();
    expect(screen.getByTestId('suggested-orders-GERMANY')).toBeInTheDocument();

    // Combining Munich search with France chip yields no matches and shows Show all reset.
    const franceChip = screen
      .getAllByTestId('turn-history-power')
      .find((el) => el.getAttribute('data-power') === 'FRANCE');
    expect(franceChip).toBeDefined();
    if (franceChip) fireEvent.click(franceChip);
    expect(screen.getByTestId('suggestion-filter-empty')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('suggestion-filter-reset'));
    expect(screen.getByTestId('suggested-orders-FRANCE')).toBeInTheDocument();
    expect(screen.getByTestId('suggested-orders-GERMANY')).toBeInTheDocument();
  });

  it('disables Send when empty or incomplete, and calls onSend when staged orders are complete', async () => {
    const onSend = vi.fn().mockResolvedValue(undefined);
    const { rerender } = render(
      <MacroSidebar
        {...baseProps({
          suggestionDraft: {
            label: 'your suggestion to Germany',
            editablePowers: ['GERMANY'],
            orders: [],
            boardOrders: {},
            onStageOrder: vi.fn(),
            onRemoveOrder: vi.fn(),
            onDiscard: vi.fn(),
            onSend,
          },
        })}
      />,
    );

    expect(screen.getByTestId('press-suggestion-send')).toBeDisabled();

    rerender(
      <MacroSidebar
        {...baseProps({
          suggestionDraft: {
            label: 'your suggestion to Germany',
            editablePowers: ['GERMANY'],
            orders: [{ ...STAGED_ORDER, target: null }],
            boardOrders: {
              [STAGED_ORDER.unit_id]: { ...STAGED_ORDER, target: null },
            },
            onStageOrder: vi.fn(),
            onRemoveOrder: vi.fn(),
            onDiscard: vi.fn(),
            onSend,
          },
        })}
      />,
    );

    expect(screen.getByTestId('press-suggestion-send')).toBeDisabled();

    rerender(
      <MacroSidebar
        {...baseProps({
          suggestionDraft: {
            label: 'your suggestion to Germany',
            editablePowers: ['GERMANY'],
            orders: [STAGED_ORDER],
            boardOrders: { [STAGED_ORDER.unit_id]: STAGED_ORDER },
            onStageOrder: vi.fn(),
            onRemoveOrder: vi.fn(),
            onDiscard: vi.fn(),
            onSend,
          },
        })}
      />,
    );

    const sendBtn = screen.getByTestId('press-suggestion-send');
    expect(sendBtn).toBeEnabled();
    fireEvent.click(sendBtn);
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it('shows Viewing [country] and disables Send when loaded from a message with no changes yet', () => {
    render(
      <MacroSidebar
        {...baseProps({
          suggestionDraft: {
            label: "Germany's suggestion",
            headerPrefix: 'Viewing',
            hasChanges: false,
            editablePowers: ['FRANCE', 'GERMANY'],
            orders: [STAGED_ORDER],
            boardOrders: { [STAGED_ORDER.unit_id]: STAGED_ORDER },
            onStageOrder: vi.fn(),
            onRemoveOrder: vi.fn(),
            onDiscard: vi.fn(),
            onSend: vi.fn(),
          },
        })}
      />,
    );

    expect(screen.getByTestId('suggestion-draft-context')).toHaveTextContent(
      "Viewing Germany's suggestion",
    );
    expect(screen.queryByTestId('press-suggestion-send')).toBeNull();
  });

  it('renders incoming anonymous suggestions read-only with Accept and Decline (no Send or Revert)', () => {
    const onAcceptOrders = vi.fn(async () => null);
    const onDeclineOrders = vi.fn(async () => {});
    render(
      <MacroSidebar
        {...baseProps({
          suggestionDraft: {
            readOnly: true,
            label: 'anonymous suggestion',
            headerPrefix: 'Viewing',
            hasChanges: false,
            editablePowers: ['GERMANY'],
            orders: [STAGED_ORDER],
            boardOrders: { [STAGED_ORDER.unit_id]: STAGED_ORDER },
            onStageOrder: vi.fn(),
            onRemoveOrder: vi.fn(),
            onDiscard: vi.fn(),
            onAcceptOrders,
            onDeclineOrders,
          },
        })}
      />,
    );

    expect(screen.getByTestId('suggestion-draft-context')).toHaveTextContent(
      'Viewing anonymous suggestion',
    );
    expect(screen.getByTestId('suggestion-orders-section')).toHaveAttribute(
      'inert',
    );
    expect(screen.getByTestId('suggested-order')).toBeInTheDocument();
    expect(screen.getByTestId('suggestion-accept-btn')).toBeInTheDocument();
    expect(screen.getByTestId('suggestion-decline-btn')).toBeInTheDocument();
    expect(screen.queryByTestId('press-suggestion-send')).toBeNull();
    expect(screen.queryByTestId('press-suggestion-revert')).toBeNull();
  });

  it('shows Acknowledge / Decline with a hint when there are no orders for the viewer', () => {
    const onDiscard = vi.fn();
    const onDeclineOrders = vi.fn(async () => {});
    render(
      <MacroSidebar
        {...baseProps({
          suggestionDraft: {
            label: "Germany's suggestion",
            headerPrefix: 'Viewing',
            hasChanges: false,
            editablePowers: ['FRANCE', 'GERMANY'],
            orders: [STAGED_ORDER],
            boardOrders: { [STAGED_ORDER.unit_id]: STAGED_ORDER },
            onStageOrder: vi.fn(),
            onRemoveOrder: vi.fn(),
            onDiscard,
            onDeclineOrders,
          },
        })}
      />,
    );

    expect(screen.getByText(/No orders for your units/i)).toBeInTheDocument();
    expect(screen.queryByTestId('suggestion-accept-btn')).toBeNull();
    const ack = screen.getByTestId('suggestion-acknowledge-btn');
    expect(ack).toHaveTextContent('Acknowledge');
    expect(screen.getByTestId('suggestion-decline-btn')).toHaveTextContent(
      'Decline',
    );
    fireEvent.click(ack);
    expect(onDiscard).toHaveBeenCalledTimes(1);
    expect(onDeclineOrders).not.toHaveBeenCalled();
  });
});
