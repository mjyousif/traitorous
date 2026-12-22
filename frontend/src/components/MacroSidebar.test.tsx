// @vitest-environment jsdom
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  A_BRE,
  A_PAR,
  ALL_UNITS,
  FRENCH_OWNERSHIP,
  HOLD_ORDERS,
  issue,
  MACRO_PROVINCES,
  participantsFor,
} from '../test/macroFixtures';
import { orderFor, unitAt } from '../test/mapFixtures';
import type { TurnRecord } from '../types/diplomacy';
import { MacroSidebar, type MacroSidebarProps } from './MacroSidebar';
import { clearAllWarningText } from './macro/ClearAllBar';

const fns = () => ({
  onSelectUnit: vi.fn(),
  onHoverUnit: vi.fn(),
  onHighlightProvinces: vi.fn(),
  onUpdateOrder: vi.fn(),
  onClearAllOrders: vi.fn(),
  onFinalizeClick: vi.fn(),
  onUnfinalizeClick: vi.fn(),
  onAdjudicateTurn: vi.fn(),
});

const baseProps = (): MacroSidebarProps => ({
  provinces: MACRO_PROVINCES,
  units: ALL_UNITS,
  orders: HOLD_ORDERS,
  ownership: FRENCH_OWNERSHIP,
  activePower: 'FRANCE',
  finalizedPowers: [],
  isMultiplayer: true,
  sandboxMode: false,
  selectedUnitId: null,
  hoveredUnitId: null,
  issues: [],
  simulationResult: null,
  showSimulationOverlay: false,
  ...fns(),
});

const sidebar = (over: Partial<MacroSidebarProps> = {}) => {
  const props = { ...baseProps(), ...over };
  const view = render(<MacroSidebar {...props} />);
  return { ...view, props };
};

/** A sidebar that collapses and expands itself, as the workspace's rail toggle does. */
function Toggle(over: Partial<MacroSidebarProps> = {}) {
  const [collapsed, setCollapsed] = useState(false);
  return (
    <MacroSidebar
      {...baseProps()}
      {...over}
      collapsed={collapsed}
      cameraPosition="top-left"
      onToggleCollapse={() => setCollapsed((c) => !c)}
    />
  );
}

describe('MacroSidebar panel', () => {
  it('shows the power, its orders and the footer, in that order', () => {
    const { container } = sidebar();
    const aside = container.querySelector('aside') as HTMLElement;
    expect(aside).toHaveAttribute('data-expanded', 'true');
    const body = within(aside).getByTestId('sidebar-body');
    expect(
      Array.from(body.children).map((c) => c.getAttribute('data-testid')),
    ).toEqual([
      'active-power-banner',
      'macro-units-scroll-area',
      'macro-footer-actions',
    ]);
    expect(screen.queryByTitle(/Build revision:/)).toBeNull();
    expect(
      aside
        .querySelector('[data-testid="active-power-banner"]')
        ?.getAttribute('style'),
    ).toBeNull();
    expect(screen.getAllByTestId('unit-macro-card')).toHaveLength(3);
    expect(screen.getByTestId('btn-finalize-orders')).toBeInTheDocument();
  });

  it('wires Clear All and Finalize to their handlers', () => {
    const { props } = sidebar();
    fireEvent.click(screen.getByTestId('btn-clear-all'));
    fireEvent.click(screen.getByTestId('btn-clear-all-confirm'));
    fireEvent.click(screen.getByTestId('btn-finalize-orders'));
    expect(props.onClearAllOrders).toHaveBeenCalledTimes(1);
    expect(props.onFinalizeClick).toHaveBeenCalledTimes(1);
  });

  it('renders HypotheticalSidebar in Saved Sandbox mode with Resolve Phase and no Save/Exit', () => {
    const { props } = sidebar({ isMultiplayer: false });
    expect(screen.getByTestId('sandbox-header')).toHaveTextContent(
      'Testing Spring 1901 Movement',
    );
    expect(screen.queryByTestId('hypothetical-exit-btn')).toBeNull();
    expect(screen.queryByTestId('btn-save-sandbox')).toBeNull();
    fireEvent.click(screen.getByTestId('btn-adjudicate-phase'));
    expect(props.onAdjudicateTurn).toHaveBeenCalledTimes(1);
  });

  it('shows Orders Finalized button without a Finalized header pill', () => {
    const { props } = sidebar({ finalizedPowers: ['FRANCE'] });
    const btn = screen.getByTestId('btn-unfinalize-orders');
    expect(btn).toHaveTextContent('Orders Finalized');
    fireEvent.click(btn);
    expect(props.onUnfinalizeClick).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('status-badge')).toBeNull();
  });

  it('counts the blocking issues on Finalize without showing an issues status pill', () => {
    sidebar({ issues: [issue(A_PAR, 'error'), issue(A_BRE, 'info')] });
    expect(screen.queryByTestId('status-badge')).toBeNull();
    expect(screen.getByTestId('btn-finalize-orders')).toHaveTextContent(
      'Finalize France (1 Warning)',
    );
  });

  it('shows Civil Disorder for a surrendered power', () => {
    sidebar({ surrenderedPowers: ['FRANCE'] });
    expect(screen.getByText('Civil Disorder')).toBeInTheDocument();
  });

  it('does not render Surrender inside the right order sidebar', () => {
    const mp = sidebar({ isMultiplayer: true });
    expect(mp.container).not.toHaveTextContent('Surrender');
  });

  it('deselects the selected unit when clicking empty space in the unit list', () => {
    const { props } = sidebar({ selectedUnitId: A_PAR.id });
    fireEvent.click(screen.getByTestId('macro-units-scroll-area'));
    expect(props.onSelectUnit).toHaveBeenCalledWith(null);
  });

  it('puts the phase context in the banner during winter and retreats', () => {
    const winter = sidebar({ season: 'Winter', phase: 'Adjustments' });
    expect(
      winter.container.querySelector(
        '[data-testid="active-power-banner"] [data-testid="macro-phase-context-box"]',
      ),
    ).toHaveAttribute('data-phase', 'adjustment');
    winter.unmount();
    const retreat = sidebar({ phase: 'Retreats', season: 'Fall' });
    expect(
      retreat.container.querySelector(
        '[data-testid="active-power-banner"] [data-testid="macro-phase-context-box"]',
      ),
    ).toHaveAttribute('data-phase', 'retreat');
  });

  it("shows the unit cards' controls for a dislodged unit in a retreat phase", () => {
    const dislodged = unitAt('FRANCE', 'A', 'MAR', { is_dislodged: true });
    sidebar({
      phase: 'Retreats',
      season: 'Fall',
      units: [A_PAR, dislodged],
      orders: {
        [dislodged.id]: orderFor(dislodged, 'RETREAT', { target: 'GAS' }),
      },
      retreats: { FRANCE: { 'A MAR': ['GAS'] } } as never,
    });
    expect(screen.getByTestId('select-retreat-target')).toBeInTheDocument();
  });

  it('shows the sandbox simulation strips only when simulating', () => {
    const simulationResult = {
      resolutions: { [A_PAR.id]: { succeeded: true, reason: 'Held.' } },
    } as never;
    const off = sidebar({ simulationResult });
    expect(
      off.container.querySelector('[data-testid="unit-sim-result-strip"]'),
    ).toBeNull();
    off.unmount();
    expect(
      sidebar({
        simulationResult,
        showSimulationOverlay: true,
      }).container.querySelector('[data-testid="unit-sim-result-strip"]'),
    ).not.toBeNull();
  });

  it('does not highlight provinces by itself outside the phone sheet', () => {
    const { props } = sidebar({ selectedUnitId: A_PAR.id });
    expect(props.onHighlightProvinces).not.toHaveBeenCalled();
  });

  describe('a past turn', () => {
    it('adds a bar leading back to live and makes the orders inert', () => {
      const onReturnToLive = vi.fn();
      const { container } = sidebar({
        historyLabel: 'Fall 1901 Movement',
        onReturnToLive,
      });
      expect(container.querySelector('aside')).toHaveAttribute(
        'data-history-locked',
        'true',
      );
      expect(
        container.querySelector('[data-testid="active-power-banner"]'),
      ).toHaveAttribute('inert');
      expect(
        container.querySelector('[data-testid="macro-units-scroll-area"]'),
      ).toHaveAttribute('inert');
      expect(
        container.querySelector('[data-testid="macro-footer-actions"]'),
      ).toHaveAttribute('inert');
      fireEvent.click(screen.getByTestId('history-lock-live-btn'));
      expect(onReturnToLive).toHaveBeenCalledTimes(1);
    });

    it('leaves the live panel alone', () => {
      const { container } = sidebar();
      expect(container.querySelector('aside')).not.toHaveAttribute(
        'data-history-locked',
      );
      expect(container.querySelector('[inert]')).toBeNull();
      expect(screen.queryByTestId('history-lock-bar')).toBeNull();
    });

    it('replaces grayed-out live controls with the past turn log when historyTurn is provided', () => {
      const turn = {
        index: 0,
        season: 'Spring',
        year: 1901,
        phase: 'Movement',
        ownership: {},
        units: [A_PAR],
        orders: {
          [A_PAR.id]: {
            unit_id: A_PAR.id,
            power: 'FRANCE',
            unit_type: 'A',
            origin: 'PAR',
            order_type: 'HOLD',
            via_convoy: false,
            is_explicit: true,
          },
        },
        resolution: {
          summary: [],
          new_units: [],
          new_ownership: {},
          resolutions: {},
        },
      } as unknown as TurnRecord;
      const { container } = sidebar({
        historyTurn: turn,
        historyLabel: 'Spring 1901 Movement',
        historyPowers: ['FRANCE'],
      });
      expect(container.querySelector('aside')).toHaveAttribute(
        'data-history-view',
        'true',
      );
      expect(container.querySelector('aside')).not.toHaveAttribute(
        'data-history-locked',
      );
      expect(container.querySelector('[inert]')).toBeNull();
      expect(screen.getByTestId('history-orders-list')).toBeInTheDocument();
      expect(screen.queryByTestId('active-power-banner')).toBeNull();
      expect(screen.queryByTestId('btn-clear-all')).toBeNull();
      expect(screen.queryByTestId('macro-footer-actions')).toBeNull();
    });
  });

  describe('collapsing', () => {
    it('has a collapse button when cameraPosition is top-left', () => {
      const onToggleCollapse = vi.fn();
      sidebar({ onToggleCollapse, cameraPosition: 'top-left' });
      fireEvent.click(screen.getByTestId('macro-sidebar-collapse-btn'));
      expect(onToggleCollapse).toHaveBeenCalledTimes(1);
    });

    it('omits the corner collapse button when cameraPosition is top-right', () => {
      sidebar({ onToggleCollapse: vi.fn(), cameraPosition: 'top-right' });
      expect(screen.queryByTestId('macro-sidebar-collapse-btn')).toBeNull();
    });

    it('keeps the top-right corner collapse and expand buttons when cameraPosition is bottom-right', () => {
      const onToggleCollapse = vi.fn();
      sidebar({ onToggleCollapse, cameraPosition: 'bottom-right' });
      fireEvent.click(screen.getByTestId('macro-sidebar-collapse-btn'));
      expect(onToggleCollapse).toHaveBeenCalledTimes(1);

      sidebar({
        collapsed: true,
        onToggleCollapse,
        cameraPosition: 'bottom-right',
      });
      expect(
        screen.getByTestId('macro-sidebar-expand-btn'),
      ).toBeInTheDocument();
    });

    it('shows the rail when collapsed', () => {
      const { container } = sidebar({
        collapsed: true,
        cameraPosition: 'top-left',
        onToggleCollapse: vi.fn(),
      });
      const aside = container.querySelector('aside') as HTMLElement;
      expect(aside).toHaveAttribute('data-testid', 'macro-sidebar-collapsed');
      expect(
        screen.getByTestId('macro-sidebar-expand-btn'),
      ).toBeInTheDocument();
      expect(screen.queryByTestId('unit-macro-card')).toBeNull();
    });

    it('keeps one <aside> as it collapses and expands, so its width transition plays', () => {
      const { container } = render(<Toggle />);
      const aside = container.querySelector('aside');
      fireEvent.click(screen.getByTestId('macro-sidebar-collapse-btn'));
      expect(container.querySelector('aside')).toBe(aside);
      expect(aside).toHaveAttribute('data-testid', 'macro-sidebar-collapsed');
      fireEvent.click(screen.getByTestId('macro-sidebar-expand-btn'));
      expect(container.querySelector('aside')).toBe(aside);
      expect(aside).toHaveAttribute('data-testid', 'macro-sidebar');
    });

    it('keeps one <aside> in Saved Sandbox mode as it collapses and expands', () => {
      const { container } = render(<Toggle isMultiplayer={false} />);
      const aside = container.querySelector('aside');
      fireEvent.click(screen.getByTestId('macro-sidebar-collapse-btn'));
      expect(container.querySelector('aside')).toBe(aside);
      expect(aside).toHaveAttribute('data-testid', 'macro-sidebar-collapsed');
      fireEvent.click(screen.getByTestId('macro-sidebar-expand-btn'));
      expect(container.querySelector('aside')).toBe(aside);
      expect(aside).toHaveAttribute('data-testid', 'macro-sidebar');
    });
  });
});

describe('MacroSidebar Clear All confirmation', () => {
  it('asks first: the first click clears nothing and focuses Cancel', () => {
    const { props } = sidebar();
    fireEvent.click(screen.getByTestId('btn-clear-all'));
    expect(props.onClearAllOrders).not.toHaveBeenCalled();
    expect(screen.queryByTestId('btn-clear-all')).toBeNull();
    expect(screen.getByTestId('clear-all-header')).toBeInTheDocument();
    expect(screen.getByTestId('btn-clear-all-confirm')).toBeInTheDocument();
    expect(screen.getByTestId('btn-clear-all-cancel')).toHaveFocus();
  });

  it('Yes clears once and puts the button back', () => {
    const { props } = sidebar();
    fireEvent.click(screen.getByTestId('btn-clear-all'));
    fireEvent.click(screen.getByTestId('btn-clear-all-confirm'));
    expect(props.onClearAllOrders).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('clear-all-header')).toBeNull();
    expect(screen.getByTestId('btn-clear-all')).toHaveFocus();
  });

  it('Cancel and Escape put the button back without clearing', () => {
    const { props } = sidebar();
    fireEvent.click(screen.getByTestId('btn-clear-all'));
    fireEvent.click(screen.getByTestId('btn-clear-all-cancel'));
    expect(screen.getByTestId('btn-clear-all')).toHaveFocus();
    fireEvent.click(screen.getByTestId('btn-clear-all'));
    fireEvent.keyDown(screen.getByTestId('btn-clear-all-cancel'), {
      key: 'Escape',
    });
    expect(screen.getByTestId('btn-clear-all')).toBeInTheDocument();
    expect(screen.queryByTestId('clear-all-header')).toBeNull();
    expect(props.onClearAllOrders).not.toHaveBeenCalled();
  });

  it('shows the red-tinted Clear All header bar with warning and Clear All footer while keeping orders in the sidebar', () => {
    const { container } = sidebar({
      season: 'Spring',
      year: 1901,
      phase: 'Movement',
    });
    expect(screen.getByTestId('power-banner-title')).toBeInTheDocument();
    expect(screen.getByTestId('btn-openings')).toBeInTheDocument();
    expect(screen.getByTestId('btn-finalize-orders')).toBeInTheDocument();
    expect(screen.getByTestId('unit-search-input')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('btn-clear-all'));
    expect(screen.queryByTestId('power-banner-title')).toBeNull();
    expect(screen.queryByTestId('btn-openings')).toBeNull();
    expect(screen.queryByTestId('btn-finalize-orders')).toBeNull();
    expect(screen.queryByTestId('unit-search-input')).toBeNull();
    expect(screen.getByTestId('macro-sidebar')).toHaveAttribute(
      'data-clearing-locked',
      'true',
    );
    const headerBar = screen.getByTestId('clear-all-header');
    expect(headerBar).toHaveAttribute('data-clearing', 'true');
    expect(headerBar).toHaveTextContent(
      'All orders for this phase will be reset to default (Hold).',
    );
    expect(screen.getByTestId('btn-clear-all-confirm')).toHaveTextContent(
      'Clear All',
    );
    expect(screen.getByTestId('btn-clear-all-cancel')).toHaveAccessibleName(
      'Cancel and keep orders',
    );
    const scrollArea = container.querySelector(
      '[data-testid="macro-units-scroll-area"]',
    ) as HTMLElement;
    expect(scrollArea).not.toBeNull();
    expect(scrollArea).toHaveAttribute('inert');

    fireEvent.click(screen.getByTestId('btn-clear-all-cancel'));
    expect(screen.getByTestId('power-banner-title')).toBeInTheDocument();
    expect(screen.getByTestId('btn-openings')).toBeInTheDocument();
    expect(screen.getByTestId('btn-finalize-orders')).toBeInTheDocument();
    expect(screen.getByTestId('unit-search-input')).toBeInTheDocument();
    expect(screen.getByTestId('macro-sidebar')).not.toHaveAttribute(
      'data-clearing-locked',
    );
  });

  it('warns that Retreats reset dislodged units to Disband', () => {
    sidebar({
      season: 'Fall',
      year: 1901,
      phase: 'Retreats',
    });
    fireEvent.click(screen.getByTestId('btn-clear-all'));
    expect(screen.getByTestId('clear-all-header')).toHaveTextContent(
      'All retreat orders will be reset to Disband. Dislodged units will be removed unless ordered to retreat.',
    );
  });

  it('warns that Winter Adjustments reset builds to Waive and units to Keep', () => {
    sidebar({
      season: 'Winter',
      year: 1901,
      phase: 'Adjustments',
    });
    fireEvent.click(screen.getByTestId('btn-clear-all'));
    expect(screen.getByTestId('clear-all-header')).toHaveTextContent(
      'All adjustment orders will be reset to default (Waive for builds, Keep for existing units).',
    );
  });

  it('warns that Setup resets picks to usual starting units (even though it is an Adjustments phase)', () => {
    expect(
      clearAllWarningText({
        isAdjustmentPhase: true,
        isSetupTurn: true,
      }),
    ).toBe(
      'All picks for this turn will be reset to their usual starting units.',
    );
  });

  it('does not carry an open question into the next phase', () => {
    const { props, rerender } = sidebar();
    fireEvent.click(screen.getByTestId('btn-clear-all'));
    rerender(<MacroSidebar {...props} phase="Retreats" />);
    expect(screen.getByTestId('btn-clear-all')).toBeInTheDocument();
    expect(screen.queryByTestId('clear-all-header')).toBeNull();
  });

  it('renders the red-tinted Clear All bar and Clear All footer in the sheet peek and keeps orders in the sheet', () => {
    const { container } = sidebar({ variant: 'sheet', sheetSnap: 'half' });
    fireEvent.click(screen.getByTestId('btn-clear-all'));
    const peek = container.querySelector(
      '[data-testid="macro-sheet-peek"]',
    ) as HTMLElement;
    expect(
      peek.querySelector(
        '[data-testid="clear-all-header"][data-clearing="true"]',
      ),
    ).not.toBeNull();
    expect(
      peek.querySelector('[data-testid="btn-clear-all-confirm"]'),
    ).not.toBeNull();
    expect(
      peek.querySelector('[data-testid="btn-finalize-orders"]'),
    ).toBeNull();
    expect(
      container.querySelector('[data-testid="macro-units-scroll-area"]'),
    ).not.toBeNull();
    const sheetBody = container.querySelector(
      '[data-testid="macro-sheet-body"]',
    ) as HTMLElement;
    expect(sheetBody).toHaveAttribute('data-clearing-locked', 'true');
    expect(sheetBody).toHaveAttribute('inert');
    expect(screen.queryByTestId('unit-search-input')).toBeNull();
  });
});

describe('MacroSidebar sheet', () => {
  afterEach(() => vi.restoreAllMocks());

  const sheet = (over: Partial<MacroSidebarProps> = {}) =>
    sidebar({ variant: 'sheet', ...over });

  it('keeps the slim peek focused on primary actions and puts cards in the body', () => {
    const { container } = sheet();
    const peek = container.querySelector(
      '[data-testid="macro-sheet-peek"]',
    ) as HTMLElement;
    expect(
      peek.querySelector('[data-testid="macro-sheet-status-row"]'),
    ).not.toBeNull();
    const controls = peek.querySelector(
      '[data-testid="macro-sheet-controls"]',
    ) as HTMLElement;
    expect(
      Array.from(controls.children).map((c) => c.getAttribute('data-testid')),
    ).toEqual(['btn-finalize-orders']);
    expect(peek.querySelector('[data-testid="btn-clear-all"]')).not.toBeNull();
    const body = container.querySelector(
      '[data-testid="macro-sheet-body"]',
    ) as HTMLElement;
    expect(
      body.querySelector('[data-testid="macro-sheet-utility-bar"]'),
    ).toBeNull();
    expect(
      body.querySelectorAll('[data-testid="unit-macro-card"]'),
    ).toHaveLength(3);
  });

  it('puts Press in the multiplayer peek bar', () => {
    const onOpenPress = vi.fn();
    const { container } = sheet({
      isMultiplayer: true,
      participants: participantsFor(['FRANCE', 'ENGLAND']),
      onOpenPress,
    });
    const peek = container.querySelector(
      '[data-testid="macro-sheet-peek"]',
    ) as HTMLElement;
    const pressBtn = screen.getByTestId('mobile-press-toggle');
    expect(peek).toContainElement(pressBtn);
    fireEvent.click(pressBtn);
    expect(onOpenPress).toHaveBeenCalledTimes(1);
  });

  it('uses HypotheticalSidebar in Saved Sandbox and Hypothetical Mode on the phone sheet, and single-power sheet in live multiplayer', () => {
    const { rerender } = render(
      <MacroSidebar
        {...baseProps()}
        variant="sheet"
        isMultiplayer={false}
        sandboxMode={false}
      />,
    );
    expect(
      screen.queryByTestId('sheet-power-switcher-trigger'),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(
        (_, el) =>
          el?.tagName === 'SPAN' &&
          el.textContent === 'Testing Spring 1901 Movement',
      ),
    ).toBeInTheDocument();

    // Hypothetical mode in multiplayer also renders HypotheticalSidebar.
    rerender(
      <MacroSidebar
        {...baseProps()}
        variant="sheet"
        isMultiplayer={true}
        sandboxMode={true}
      />,
    );
    expect(
      screen.queryByTestId('sheet-power-switcher-trigger'),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(
        (_, el) =>
          el?.tagName === 'SPAN' &&
          el.textContent === 'Testing Spring 1901 Movement',
      ),
    ).toBeInTheDocument();

    // Live multiplayer without sandboxMode renders the single-power sheet with no power switcher.
    rerender(
      <MacroSidebar
        {...baseProps()}
        variant="sheet"
        isMultiplayer={true}
        sandboxMode={false}
      />,
    );
    expect(
      screen.queryByTestId('sheet-power-switcher-trigger'),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('btn-finalize-orders')).toBeInTheDocument();
  });

  it('shows the lock bar in the peek and goes inert for a past turn (except Press)', () => {
    const onOpenPress = vi.fn();
    const { container } = sheet({
      isMultiplayer: true,
      historyLabel: 'Fall 1901 Movement',
      onOpenPress,
    });
    const peek = container.querySelector(
      '[data-testid="macro-sheet-peek"]',
    ) as HTMLElement;
    expect(peek).toHaveAttribute('data-history-locked', 'true');
    expect(peek.firstElementChild).toHaveAttribute(
      'data-testid',
      'history-lock-bar',
    );
    expect(
      peek.querySelector('[data-testid="macro-sheet-status-row"]'),
    ).toHaveAttribute('inert');
    expect(
      peek.querySelector('[data-testid="macro-sheet-controls"]'),
    ).toHaveAttribute('inert');
    expect(
      container.querySelector('[data-testid="macro-sheet-body"]'),
    ).toHaveAttribute('inert');
    const pressBtn = screen.getByTestId('mobile-press-toggle');
    expect(pressBtn).not.toHaveAttribute('inert');
    fireEvent.click(pressBtn);
    expect(onOpenPress).toHaveBeenCalledTimes(1);
  });

  it("lights up the selected unit's provinces, as a finger has no hover", () => {
    const { props } = sheet({ selectedUnitId: A_PAR.id });
    expect(props.onHighlightProvinces).toHaveBeenLastCalledWith(['PAR']);
  });

  it("scrolls the selected unit's card up when the sheet is raised", () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: Element) {
        const el = this as HTMLElement;
        const top =
          el.dataset.testid === 'bottom-sheet-body'
            ? 100
            : el.dataset.unitId === A_BRE.id
              ? 500
              : 0;
        return {
          top,
          bottom: top,
          left: 0,
          right: 0,
          width: 0,
          height: 0,
          x: 0,
          y: top,
          toJSON() {},
        };
      },
    );
    const { container } = sheet({
      sheetSnap: 'half',
      selectedUnitId: A_BRE.id,
    });
    expect(
      (
        container.querySelector(
          '[data-testid="bottom-sheet-body"]',
        ) as HTMLElement
      ).scrollTop,
    ).toBe(500 - 100 - 8);
  });

  it('steps the sheet through its stops from the handle', () => {
    const onSheetSnapChange = vi.fn();
    sheet({ onSheetSnapChange });
    fireEvent.click(screen.getByTestId('bottom-sheet-handle'));
    expect(onSheetSnapChange).toHaveBeenCalledWith('half');
  });

  it('repurposes the right sidebar into Turn and Clock Settings when opened', async () => {
    const onClose = vi.fn();
    sidebar({
      onToggleCollapse: vi.fn(),
      cameraPosition: 'top-left',
      turnClockSettings: {
        isOpen: true,
        onClose,
        gameId: 'saved_1',
        gameState: {
          game_id: 'saved_1',
          scenario_id: 'standard_1901',
          season: 'Spring',
          year: 1901,
          phase: 'Movement',
          units: ALL_UNITS,
          orders: HOLD_ORDERS,
          ownership: FRENCH_OWNERSHIP,
          active_power: 'FRANCE',
          finalized_powers: [],
          surrendered_powers: [],
          issues: [],
          turn_history: [],
          preview: null,
          winner: null,
        },
        user: null,
        onStateUpdated: vi.fn(),
        onToast: vi.fn(),
      },
    });
    expect(await screen.findByTestId('admin-tools-modal')).toBeInTheDocument();
    expect(screen.getByText('Turn and Clock Settings')).toBeInTheDocument();
    expect(
      screen.queryByText('Spring 1901 — Movement'),
    ).not.toBeInTheDocument();
    expect(screen.getByText('Revert to Past Turn')).toBeInTheDocument();
    expect(
      screen.getByText('Revert the game to a previously played turn snapshot.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Adjust Game Clock & Season')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apply' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Collapse Right Sidebar' }),
    ).toBeInTheDocument();

    const yearInput = screen.getByTestId('input-admin-year');
    const yearUpBtn = screen.getByTestId('btn-admin-year-up');
    const yearDownBtn = screen.getByTestId('btn-admin-year-down');
    expect(yearInput).toHaveValue(1901);
    expect(yearDownBtn).toBeDisabled();
    fireEvent.click(yearUpBtn);
    expect(yearInput).toHaveValue(1902);
    expect(yearDownBtn).toBeEnabled();
    fireEvent.click(yearDownBtn);
    expect(yearInput).toHaveValue(1901);

    const seasonSelect = screen.getByTestId('select-admin-season');
    expect(seasonSelect).toHaveTextContent('Spring');
    fireEvent.click(seasonSelect);
    fireEvent.click(screen.getByTestId('select-admin-season-option-fall'));
    expect(seasonSelect).toHaveTextContent('Fall');

    const phaseSelect = screen.getByTestId('select-admin-phase');
    expect(phaseSelect).toHaveTextContent('Movement');
    fireEvent.click(phaseSelect);
    fireEvent.click(screen.getByTestId('select-admin-phase-option-retreats'));
    expect(phaseSelect).toHaveTextContent('Retreats');

    expect(
      screen.queryByTestId('admin-turn-clock-actions-row'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Use this if a player forgot to enter orders/),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('select-admin-rollback-snapshot')).toBeDisabled();
    const rollbackBtn = screen.getByTestId('btn-admin-rollback');
    expect(rollbackBtn).toHaveTextContent('Revert');
    expect(rollbackBtn).toBeDisabled();
  });

  it('lists available snapshots newest-first and rolls back to the chosen snapshot', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation((url) => {
        const target = String(url);
        if (target.includes('/api/admin/status')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                is_creator: true,
                can_rollback: true,
                history_count: 2,
                history_entries: [
                  { index: 0, season: 'Spring', year: 1901, phase: 'Movement' },
                  { index: 1, season: 'Fall', year: 1901, phase: 'Movement' },
                ],
                creator_id: 'guest',
              }),
              { status: 200 },
            ),
          );
        }
        if (target.includes('/api/admin/rollback')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                game_id: 'saved_1',
                scenario_id: 'standard_1901',
                season: 'Spring',
                year: 1901,
                phase: 'Movement',
                units: ALL_UNITS,
                orders: HOLD_ORDERS,
                ownership: FRENCH_OWNERSHIP,
                active_power: 'FRANCE',
                finalized_powers: [],
                surrendered_powers: [],
                issues: [],
                turn_history: [],
                preview: null,
                winner: null,
              }),
              { status: 200 },
            ),
          );
        }
        return Promise.reject(new Error(`Unexpected fetch: ${target}`));
      });

    const onStateUpdated = vi.fn();
    sidebar({
      onToggleCollapse: vi.fn(),
      cameraPosition: 'top-left',
      turnClockSettings: {
        isOpen: true,
        onClose: vi.fn(),
        gameId: 'saved_1',
        gameState: {
          game_id: 'saved_1',
          scenario_id: 'standard_1901',
          season: 'Winter',
          year: 1901,
          phase: 'Adjustments',
          units: ALL_UNITS,
          orders: HOLD_ORDERS,
          ownership: FRENCH_OWNERSHIP,
          active_power: 'FRANCE',
          finalized_powers: [],
          surrendered_powers: [],
          issues: [],
          turn_history: [],
          preview: null,
          winner: null,
        },
        user: null,
        onStateUpdated,
        onToast: vi.fn(),
      },
    });

    const snapshotSelect = await screen.findByTestId(
      'select-admin-rollback-snapshot',
    );
    await waitFor(() => {
      expect(snapshotSelect).toBeEnabled();
      expect(snapshotSelect).toHaveTextContent('Fall 1901 Movement');
    });

    fireEvent.click(snapshotSelect);
    fireEvent.click(
      screen.getByTestId('select-admin-rollback-snapshot-option-0'),
    );
    expect(snapshotSelect).toHaveTextContent('Spring 1901 Movement');

    const rollbackBtn = screen.getByTestId('btn-admin-rollback');
    expect(rollbackBtn).toHaveTextContent('Revert');
    fireEvent.click(rollbackBtn, { shiftKey: true });

    await waitFor(() => {
      const rollbackCall = fetchMock.mock.calls.find(([reqUrl]) =>
        String(reqUrl).includes('/api/admin/rollback'),
      );
      expect(rollbackCall).toBeDefined();
      const body = JSON.parse(String(rollbackCall?.[1]?.body));
      expect(body.snapshot_index).toBe(0);
      expect(onStateUpdated).toHaveBeenCalled();
    });

    fetchMock.mockRestore();
  });
});

describe('MacroSidebar: auto-scroll and compact orders', () => {
  it('scrolls the desktop order list when a unit outside the viewport is selected', () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: Element) {
        const el = this as HTMLElement;
        if (el.dataset.testid === 'macro-units-scroll-area') {
          return {
            top: 100,
            bottom: 300,
            left: 0,
            right: 0,
            width: 0,
            height: 200,
            x: 0,
            y: 100,
            toJSON() {},
          };
        }
        if (el.dataset.unitId === A_BRE.id) {
          return {
            top: 420,
            bottom: 480,
            left: 0,
            right: 0,
            width: 0,
            height: 60,
            x: 0,
            y: 420,
            toJSON() {},
          };
        }
        return {
          top: 120,
          bottom: 180,
          left: 0,
          right: 0,
          width: 0,
          height: 60,
          x: 0,
          y: 120,
          toJSON() {},
        };
      },
    );
    const { container } = sidebar({ selectedUnitId: A_BRE.id });
    expect(
      (
        container.querySelector(
          '[data-testid="macro-units-scroll-area"]',
        ) as HTMLElement
      ).scrollTop,
    ).toBe(480 - 300 + 8);
  });

  it('ignores an old compact-orders choice left in storage and follows Spacing alone', () => {
    localStorage.setItem('traitorous_compact_orders', '1');
    const { container } = sidebar({});
    expect(
      container.querySelector('[data-testid="unit-compact-row"]'),
    ).toBeNull();
    localStorage.removeItem('traitorous_compact_orders');
  });

  it('renders detailed or compact one-line order rows based on uiSpacing', () => {
    const onUpdateOrder = vi.fn();
    const orderMap = {
      [A_PAR.id]: {
        unit_id: A_PAR.id,
        power: 'FRANCE',
        unit_type: 'A' as const,
        origin: 'PAR',
        order_type: 'MOVE' as const,
        target: 'PIC',
        via_convoy: false,
        is_explicit: true,
      },
    };
    const normalView = sidebar({
      uiSpacing: 'normal',
      orders: orderMap,
      onUpdateOrder,
    });

    expect(screen.queryByTestId('btn-toggle-compact-orders')).toBeNull();
    expect(
      normalView.container.querySelector('[data-testid="unit-compact-row"]'),
    ).toBeNull();
    normalView.unmount();

    const { container } = sidebar({
      uiSpacing: 'compact',
      orders: orderMap,
      onUpdateOrder,
    });
    expect(
      container.querySelectorAll('[data-testid="unit-compact-row"]'),
    ).toHaveLength(3);

    const cards = container.querySelectorAll('[data-testid="unit-macro-card"]');
    const firstCard = cards[0] as HTMLElement;
    const secondCard = cards[1] as HTMLElement;
    expect(firstCard).toHaveAttribute('data-compact', 'true');
    expect(
      firstCard.querySelectorAll(
        '[data-testid="order-type-tabs"] button[data-compact="true"]',
      ),
    ).toHaveLength(4);
    expect(
      secondCard.querySelector('[data-testid="select-order-target"]'),
    ).toBeNull();

    const targetTrigger = firstCard.querySelector(
      '[data-testid="select-order-target"]',
    ) as HTMLButtonElement;
    fireEvent.click(targetTrigger);
    fireEvent.click(screen.getByRole('option', { name: 'Burgundy' }));
    expect(onUpdateOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        unit_id: A_PAR.id,
        order_type: 'MOVE',
        target: 'BUR',
      }),
    );
  });
});

describe('MacroSidebar phone direct-edit sheet', () => {
  it('drops the phone sheet to peek when relocatingUnitId becomes active', async () => {
    const onSheetSnapChange = vi.fn();
    const directEditBase = {
      inspectedProvince: 'BRE',
      setInspectedProvince: vi.fn(),
      relocatingUnitId: null as string | null,
      setRelocatingUnitId: vi.fn(),
      onStageRelocateUnit: vi.fn(() => true),
      onStageSpawnOrUpdateUnit: vi.fn(() => true),
      onStageDestroyUnit: vi.fn(),
      onStageOwnership: vi.fn(),
      onStageUnitOrder: vi.fn(),
    };

    const { rerender } = render(
      <MacroSidebar
        {...baseProps()}
        variant="sheet"
        sheetSnap="half"
        onSheetSnapChange={onSheetSnapChange}
        directEditActive
        directEdit={directEditBase}
      />,
    );
    await screen.findByTestId('admin-tile-inspector');
    expect(onSheetSnapChange).not.toHaveBeenCalled();

    rerender(
      <MacroSidebar
        {...baseProps()}
        variant="sheet"
        sheetSnap="half"
        onSheetSnapChange={onSheetSnapChange}
        directEditActive
        directEdit={{ ...directEditBase, relocatingUnitId: A_BRE.id }}
      />,
    );
    await waitFor(() => expect(onSheetSnapChange).toHaveBeenCalledWith('peek'));
  });
});

describe('MacroSidebar draw panel', () => {
  const drawProps = (
    over: Partial<NonNullable<MacroSidebarProps['draw']>> = {},
  ) => ({
    seatPower: 'FRANCE' as const,
    proposal: null,
    centers: { FRANCE: 6, ENGLAND: 12 },
    remainingPowers: ['FRANCE', 'ENGLAND'],
    canPropose: true,
    onPropose: vi.fn(),
    onAccept: vi.fn(),
    onDecline: vi.fn(),
    ...over,
  });

  it('shows the icon-only Propose draw button in the power header and replaces the sidebar when clicked', () => {
    sidebar({ draw: drawProps() });
    const btn = screen.getByTestId('draw-propose-btn');
    expect(btn).toHaveAccessibleName('Propose draw');
    expect(btn.textContent).toBe('');

    fireEvent.click(btn);
    expect(screen.getByTestId('draw-header')).toBeInTheDocument();
    expect(screen.getByTestId('draw-section')).toBeInTheDocument();
    expect(screen.queryByTestId('unit-macro-card')).toBeNull();
    expect(screen.getByTestId('draw-description')).toHaveTextContent(
      'every power still in the game',
    );

    fireEvent.click(screen.getByTestId('draw-exit-btn'));
    expect(screen.queryByTestId('draw-section')).toBeNull();
    expect(screen.getAllByTestId('unit-macro-card')).toHaveLength(3);
  });

  it('highlights the header button when a draw proposal is active and opens it on click', () => {
    sidebar({
      draw: drawProps({
        canPropose: false,
        proposal: {
          proposer: 'ENGLAND',
          powers: ['ENGLAND', 'FRANCE'],
          accepted: ['ENGLAND'],
          season: 'Spring',
          year: 1901,
          phase: 'Movement',
        },
      }),
    });
    const btn = screen.getByTestId('draw-propose-btn');
    expect(btn).toHaveAttribute('data-proposed', 'true');
    fireEvent.click(btn);
    expect(screen.queryByTestId('draw-pending-pill')).toBeNull();
    expect(screen.getByTestId('draw-footer-actions')).toContainElement(
      screen.getByTestId('draw-accept-btn'),
    );
  });

  it('returns to orders instead of Proposing draw when an active proposal is declined', () => {
    const { rerender, props } = sidebar({
      draw: drawProps({
        canPropose: false,
        proposal: {
          proposer: 'ENGLAND',
          powers: ['ENGLAND', 'FRANCE'],
          accepted: ['ENGLAND'],
          season: 'Spring',
          year: 1901,
          phase: 'Movement',
        },
      }),
    });
    fireEvent.click(screen.getByTestId('draw-propose-btn'));
    expect(screen.getByTestId('draw-header')).toHaveTextContent(
      'Draw proposed',
    );

    rerender(
      <MacroSidebar
        {...props}
        draw={drawProps({ canPropose: true, proposal: null })}
      />,
    );
    expect(screen.queryByTestId('draw-section')).toBeNull();
    expect(screen.getAllByTestId('unit-macro-card')).toHaveLength(3);
  });

  it('moves focus to the exit button of the draw view and back to the draw button', () => {
    sidebar({ draw: drawProps() });
    screen.getByTestId('draw-propose-btn').focus();
    fireEvent.click(screen.getByTestId('draw-propose-btn'));
    expect(screen.getByTestId('draw-exit-btn')).toHaveFocus();
    fireEvent.click(screen.getByTestId('draw-exit-btn'));
    expect(screen.getByTestId('draw-propose-btn')).toHaveFocus();
  });

  it('replaces the phone sheet with the draw view when clicked', () => {
    sidebar({ variant: 'sheet', sheetSnap: 'half', draw: drawProps() });
    fireEvent.click(screen.getByTestId('draw-propose-btn'));
    expect(screen.getByTestId('draw-section')).toBeInTheDocument();
  });

  it('hides order controls while spectating a live turn', () => {
    sidebar({
      spectator: {
        passcode: null,
        onClaimSeat: vi.fn(async () => {}),
        onLeave: vi.fn(),
        surrenderBanned: false,
      },
    });
    expect(screen.getAllByTestId('unit-compact-row')).toHaveLength(3);
    expect(screen.queryByTestId('btn-order-type-HOLD')).toBeNull();
    expect(screen.queryByTestId('unit-hidden-pill')).toBeNull();
  });
});
