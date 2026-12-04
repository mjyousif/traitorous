// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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
function Toggle() {
  const [collapsed, setCollapsed] = useState(false);
  return (
    <MacroSidebar
      {...baseProps()}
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
    expect(
      Array.from(aside.children).map((c) => c.getAttribute('data-testid')),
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
    expect(screen.getByTestId('btn-adjudicate-phase')).toBeInTheDocument();
  });

  it('wires Clear All, Finalize and Resolve to their handlers', () => {
    const { props } = sidebar();
    fireEvent.click(screen.getByTestId('btn-clear-all'));
    fireEvent.click(screen.getByTestId('btn-clear-all-confirm'));
    fireEvent.click(screen.getByTestId('btn-finalize-orders'));
    fireEvent.click(screen.getByTestId('btn-adjudicate-phase'));
    expect(props.onClearAllOrders).toHaveBeenCalledTimes(1);
    expect(props.onFinalizeClick).toHaveBeenCalledTimes(1);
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
    expect(
      mp.container.querySelector('[data-testid="btn-surrender-sidebar"]'),
    ).toBeNull();
  });

  it('deselects the selected unit when clicking empty space in the unit list', () => {
    const { props } = sidebar({ selectedUnitId: A_PAR.id });
    fireEvent.click(screen.getByTestId('macro-units-scroll-area'));
    expect(props.onSelectUnit).toHaveBeenCalledWith(null);
  });

  it('in multiplayer shows the consensus card from the powers it waits on', () => {
    const { container } = sidebar({
      isMultiplayer: true,
      participants: participantsFor(['FRANCE', 'ENGLAND']),
      lobbyStatus: 'active',
      finalizedPowers: ['FRANCE'],
    });
    expect(
      container.querySelector('[data-testid="consensus-title"]'),
    ).toHaveTextContent('Resolution Progress: 1/2 Ready');
    expect(
      container.querySelector('[data-testid="mp-consensus-desc"]'),
    ).toHaveTextContent('Waiting on: England');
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
      sidebar({ simulationResult, sandboxMode: true }).container.querySelector(
        '[data-testid="unit-sim-result-strip"]',
      ),
    ).not.toBeNull();
  });

  it('does not highlight provinces by itself outside the phone sheet', () => {
    const { props } = sidebar({ selectedUnitId: A_PAR.id });
    expect(props.onHighlightProvinces).not.toHaveBeenCalled();
  });

  describe('the powers the match waits on', () => {
    const consensus = (c: HTMLElement) =>
      c.querySelector('[data-testid="consensus-title"]')?.textContent;

    it('follows the participants as they change', () => {
      // A stable list: an omitted prop is a new array on every render and would refresh the memo.
      const props = {
        ...baseProps(),
        isMultiplayer: true,
        lobbyStatus: 'active',
        surrenderedPowers: [] as never[],
      };
      const { container, rerender } = render(
        <MacroSidebar
          {...props}
          participants={participantsFor(['FRANCE', 'ENGLAND'])}
        />,
      );
      expect(consensus(container)).toBe('Resolution Progress: 0/2 Ready');
      rerender(
        <MacroSidebar
          {...props}
          participants={participantsFor(['FRANCE', 'ENGLAND', 'GERMANY'], {})}
        />,
      );
      // Germany has a seat but no units, so the match still waits on two.
      expect(consensus(container)).toBe('Resolution Progress: 0/2 Ready');
      rerender(
        <MacroSidebar
          {...props}
          participants={participantsFor(['FRANCE', 'ENGLAND'], {
            surrendered: true,
          })}
        />,
      );
      expect(consensus(container)).toBe('Waiting for Players');
    });

    it('follows the retreat options as they change', () => {
      const props = {
        ...baseProps(),
        isMultiplayer: true,
        lobbyStatus: 'active',
        phase: 'Retreats',
        season: 'Fall',
        participants: participantsFor(['FRANCE', 'ENGLAND']),
        surrenderedPowers: [] as never[],
      };
      const { container, rerender } = render(
        <MacroSidebar {...props} retreats={null} />,
      );
      expect(consensus(container)).toBe('Waiting for Players');
      rerender(
        <MacroSidebar
          {...props}
          retreats={{ ENGLAND: { 'A PIC': ['BUR'] } } as never}
        />,
      );
      expect(consensus(container)).toBe('Resolution Progress: 0/1 Ready');
    });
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
  });
});

describe('MacroSidebar Clear All confirmation', () => {
  it('asks first: the first click clears nothing and focuses Cancel', () => {
    const { props } = sidebar();
    fireEvent.click(screen.getByTestId('btn-clear-all'));
    expect(props.onClearAllOrders).not.toHaveBeenCalled();
    expect(screen.queryByTestId('btn-clear-all')).toBeNull();
    const group = screen.getByTestId('clear-all-confirm');
    expect(
      Array.from(
        group.querySelectorAll<HTMLElement>('button[data-testid]'),
      ).map((b) => b.dataset.testid),
    ).toEqual(['btn-clear-all-confirm', 'btn-clear-all-cancel']);
    expect(screen.getByTestId('btn-clear-all-cancel')).toHaveFocus();
  });

  it('Yes clears once and puts the button back', () => {
    const { props } = sidebar();
    fireEvent.click(screen.getByTestId('btn-clear-all'));
    fireEvent.click(screen.getByTestId('btn-clear-all-confirm'));
    expect(props.onClearAllOrders).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('clear-all-confirm')).toBeNull();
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
    expect(screen.queryByTestId('clear-all-confirm')).toBeNull();
    expect(props.onClearAllOrders).not.toHaveBeenCalled();
  });

  it('hides the power title and Openings while Clear All confirmation is open', () => {
    sidebar({ season: 'Spring', year: 1901, phase: 'Movement' });
    expect(screen.getByTestId('power-banner-title')).toBeInTheDocument();
    expect(screen.getByTestId('btn-openings')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('btn-clear-all'));
    expect(screen.queryByTestId('power-banner-title')).toBeNull();
    expect(screen.queryByTestId('btn-openings')).toBeNull();
    expect(screen.getByTestId('btn-clear-all-confirm')).toHaveTextContent(
      'Clear All',
    );

    fireEvent.click(screen.getByTestId('btn-clear-all-cancel'));
    expect(screen.getByTestId('power-banner-title')).toBeInTheDocument();
    expect(screen.getByTestId('btn-openings')).toBeInTheDocument();
  });

  it('does not carry an open question into the next phase', () => {
    const { props, rerender } = sidebar();
    fireEvent.click(screen.getByTestId('btn-clear-all'));
    rerender(<MacroSidebar {...props} phase="Retreats" />);
    expect(screen.getByTestId('btn-clear-all')).toBeInTheDocument();
    expect(screen.queryByTestId('clear-all-confirm')).toBeNull();
  });

  it('renders Clear All in the sheet header row and keeps inline confirmation intact', () => {
    const { container } = sidebar({ variant: 'sheet', sheetSnap: 'half' });
    fireEvent.click(screen.getByTestId('btn-clear-all'));
    const statusRow = container.querySelector(
      '[data-testid="macro-sheet-status-row"]',
    ) as HTMLElement;
    expect(
      statusRow.querySelector('[data-testid="clear-all-confirm"]'),
    ).not.toBeNull();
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
    ).toEqual(['btn-finalize-orders', 'btn-adjudicate-phase']);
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
    expect(body).not.toHaveTextContent('ACTIVE ORDERS');
    expect(
      container.querySelector('[data-testid="macro-sheet-surrender"]'),
    ).toBeNull();
  });

  it('moves the multiplayer consensus card to the sheet body and puts Press in the peek bar', () => {
    const onOpenPress = vi.fn();
    const { container } = sheet({
      isMultiplayer: true,
      lobbyStatus: 'active',
      participants: participantsFor(['FRANCE', 'ENGLAND']),
      onOpenPress,
    });
    const peek = container.querySelector(
      '[data-testid="macro-sheet-peek"]',
    ) as HTMLElement;
    const body = container.querySelector(
      '[data-testid="macro-sheet-body"]',
    ) as HTMLElement;
    expect(
      peek.querySelector('[data-testid="mp-resolution-controls"]'),
    ).toBeNull();
    const pressBtn = screen.getByTestId('mobile-press-toggle');
    expect(peek).toContainElement(pressBtn);
    fireEvent.click(pressBtn);
    expect(onOpenPress).toHaveBeenCalledTimes(1);
    expect(
      body.querySelector('[data-testid="mp-resolution-controls"]'),
    ).not.toBeNull();
  });

  it('offers 1-tap 7-power switcher in the peek in solo sandbox and hypothetical mode only', () => {
    const onSelectPower = vi.fn();
    const { rerender } = render(
      <MacroSidebar
        {...baseProps()}
        variant="sheet"
        onSelectPower={onSelectPower}
        finalizedPowers={['GERMANY']}
      />,
    );
    const trigger = screen.getByTestId('sheet-power-switcher-trigger');
    fireEvent.click(trigger);
    const popover = screen.getByTestId('sheet-power-switcher-popover');
    expect(
      popover.querySelectorAll('[data-testid^="sheet-power-option-"]'),
    ).toHaveLength(7);
    expect(screen.getByTestId('sheet-power-option-FRANCE')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    fireEvent.click(screen.getByTestId('sheet-power-option-GERMANY'));
    expect(onSelectPower).toHaveBeenCalledWith('GERMANY');
    expect(
      screen.queryByTestId('sheet-power-switcher-popover'),
    ).not.toBeInTheDocument();

    // Open and close with Escape.
    fireEvent.click(screen.getByTestId('sheet-power-switcher-trigger'));
    fireEvent.keyDown(screen.getByTestId('sheet-power-switcher-popover'), {
      key: 'Escape',
    });
    expect(
      screen.queryByTestId('sheet-power-switcher-popover'),
    ).not.toBeInTheDocument();

    // Hypothetical mode in multiplayer still allows switching powers...
    rerender(
      <MacroSidebar
        {...baseProps()}
        variant="sheet"
        isMultiplayer={true}
        sandboxMode={true}
        onSelectPower={onSelectPower}
      />,
    );
    expect(
      screen.getByTestId('sheet-power-switcher-trigger'),
    ).toBeInTheDocument();

    // ...whereas live non-hypothetical multiplayer hides it.
    rerender(
      <MacroSidebar
        {...baseProps()}
        variant="sheet"
        isMultiplayer={true}
        sandboxMode={false}
        onSelectPower={onSelectPower}
      />,
    );
    expect(
      screen.queryByTestId('sheet-power-switcher-trigger'),
    ).not.toBeInTheDocument();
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

  it('repurposes the right sidebar into Turn and Clock Settings when opened', () => {
    const onClose = vi.fn();
    sidebar({
      onToggleCollapse: vi.fn(),
      cameraPosition: 'top-left',
      turnClockSettings: {
        isOpen: true,
        onClose,
        gameId: 'proto_1901',
        gameState: {
          game_id: 'proto_1901',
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
    expect(screen.getByTestId('admin-tools-modal')).toBeInTheDocument();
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
    expect(screen.queryByText('Hard Reset Scenario')).not.toBeInTheDocument();
    expect(screen.queryByTestId('btn-admin-close')).toBeNull();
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
    expect(screen.queryByText(/\d+\s+snapshot/i)).not.toBeInTheDocument();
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
                game_id: 'proto_1901',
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
        gameId: 'proto_1901',
        gameState: {
          game_id: 'proto_1901',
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

    const snapshotSelect = screen.getByTestId('select-admin-rollback-snapshot');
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
  it('drops the phone sheet to peek when relocatingUnitId becomes active', () => {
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
    expect(onSheetSnapChange).toHaveBeenCalledWith('peek');
  });
});
