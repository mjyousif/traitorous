// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { pressStore } from '../lib/pressStore';
import { unitAt } from '../test/mapFixtures';
import { ToolsSidebar, type ToolsSidebarProps } from './ToolsSidebar';

const props = (extra: Partial<ToolsSidebarProps> = {}): ToolsSidebarProps => ({
  collapsed: false,
  onToggleCollapse: vi.fn(),
  cameraPosition: 'top-right',
  activePower: 'FRANCE',
  onSelectPower: vi.fn(),
  ownership: { PAR: 'FRANCE', LON: 'ENGLAND' },
  units: [unitAt('FRANCE', 'A', 'PAR')],
  finalizedPowers: [],
  issues: [],
  sandboxMode: false,
  onToggleSandboxMode: vi.fn(),
  onClearForeignPreMoves: vi.fn(),
  foreignModifiedOrdersCount: 0,
  onLoadScenario: vi.fn(),
  ...extra,
});

describe('ToolsSidebar panel', () => {
  it('renders the Chancellery Tools header without tabs or hypothetical toggle', () => {
    render(<ToolsSidebar {...props()} />);
    expect(screen.getByText('CHANCELLERY TOOLS')).toBeInTheDocument();
    expect(screen.queryByTestId('tools-tabs')).toBeNull();
    expect(screen.queryByTestId('btn-toggle-sandbox')).toBeNull();
    expect(screen.getByText('Command Nation (Select)')).toBeInTheDocument();
    expect(screen.queryByText('HYPOTHETICAL MODE & PRE-MOVES')).toBeNull();

    expect(screen.queryByText('MAP VIEW & CAMERA')).toBeNull();
    expect(screen.queryByTestId('tools-drawer')).toBeNull();
    expect(
      screen.getByLabelText('Chancellery Tools & Intel'),
    ).not.toHaveAttribute('role');
    expect(screen.queryByText('CREATOR ADMIN TOOLS')).toBeNull();
    expect(screen.queryByText('TACTICAL MAP LEGEND')).toBeNull();
    expect(screen.queryByText('Intel, Camera & War Room')).toBeNull();
  });

  it('collapses with its header button and keeps one <aside> across collapse and expand', async () => {
    const onToggleCollapse = vi.fn();
    const { container, rerender } = render(
      <ToolsSidebar {...props({ onToggleCollapse })} />,
    );
    const aside = container.querySelector('aside');
    expect(aside).toHaveAttribute('data-testid', 'tools-sidebar');
    await userEvent.click(screen.getByTestId('tools-sidebar-collapse-btn'));
    expect(onToggleCollapse).toHaveBeenCalledOnce();
    rerender(
      <ToolsSidebar {...props({ onToggleCollapse, collapsed: true })} />,
    );
    expect(container.querySelector('aside')).toBe(aside);
    expect(aside).toHaveAttribute('data-testid', 'tools-sidebar-collapsed');
    expect(
      screen.getByLabelText('Tools Sidebar Collapsed'),
    ).toBeInTheDocument();
    expect(screen.queryByText('CHANCELLERY TOOLS')).toBeNull();

    rerender(
      <ToolsSidebar {...props({ onToggleCollapse, collapsed: false })} />,
    );
    expect(container.querySelector('aside')).toBe(aside);
    expect(aside).toHaveAttribute('data-testid', 'tools-sidebar');
  });

  it('does not render any creator admin section in the left sidebar', () => {
    render(<ToolsSidebar {...props({ adminOverrideActive: true })} />);
    expect(screen.queryByText('CREATOR ADMIN TOOLS')).toBeNull();
    expect(screen.queryByTestId('btn-open-admin-console')).toBeNull();
  });

  it('hands each section what it reads', async () => {
    const p = props({
      isMultiplayer: true,
      sandboxMode: true,
      surrenderedPowers: ['ENGLAND'],
      showAllMoves: true,
      onChangeShowAllMoves: vi.fn(),
      foreignModifiedOrdersCount: 2,
    });
    render(<ToolsSidebar {...p} />);
    expect(screen.getByText('Diplomatic Standing')).toBeInTheDocument();
    expect(screen.getByTestId('standings-moves-all')).toBeInTheDocument();
    expect(screen.getByTestId('standings-moves-selected')).toBeInTheDocument();
    expect(screen.getByTitle('Civil Disorder')).toBeInTheDocument();
    expect(screen.queryByTestId('btn-toggle-sandbox')).toBeNull();
    expect(screen.queryByText(/foreign moves plotted/)).toBeNull();
    expect(screen.queryByText('Plan All 7')).toBeNull();
  });

  it('passes the direct-edit override down', () => {
    const issue = {
      id: 'i',
      severity: 'error',
      code: 'X',
      title: 't',
      message: 'm',
      unit_ids: [],
      provinces: [],
      power: 'ENGLAND',
    } as unknown as ToolsSidebarProps['issues'][number];
    const { rerender } = render(
      <ToolsSidebar
        {...props({
          issues: [issue],
        })}
      />,
    );
    // England's issue is hidden from France's player...
    expect(screen.queryByTitle('1 issues')).toBeNull();
    // ...until the host's direct-edit override is on
    rerender(
      <ToolsSidebar
        {...props({ issues: [issue], adminOverrideActive: true })}
      />,
    );
    expect(screen.getByTitle('1 issues')).toBeInTheDocument();
  });
});

/** Every callback is its own spy, so a swapped pair of same-typed handlers shows up here. */
function spies() {
  return {
    onToggleCollapse: vi.fn(),
    onSelectPower: vi.fn(),
    onChangeShowAllMoves: vi.fn(),
    onToggleSandboxMode: vi.fn(),
    onClearForeignPreMoves: vi.fn(),
    onLoadScenario: vi.fn(),
    onSaveSandboxClick: vi.fn(),
    onClose: vi.fn(),
  };
}

/** Presses `press`, and requires that only the named spy was called, once. */
async function expectOnly(
  s: ReturnType<typeof spies>,
  name: keyof ReturnType<typeof spies>,
  press: () => Promise<void>,
) {
  await press();
  for (const [key, spy] of Object.entries(s)) {
    expect(spy, `${key} after pressing for ${name}`).toHaveBeenCalledTimes(
      key === name ? 1 : 0,
    );
  }
}

describe('ToolsSidebar wiring', () => {
  const full = (s: ReturnType<typeof spies>) =>
    props({
      ...s,
      sandboxMode: true,
      showAllMoves: true,
      foreignModifiedOrdersCount: 2,
    });

  it('sends each panel button to its own callback', async () => {
    const buttons: [keyof ReturnType<typeof spies>, () => HTMLElement][] = [
      [
        'onToggleCollapse',
        () => screen.getByTestId('tools-sidebar-collapse-btn'),
      ],
      ['onSelectPower', () => screen.getAllByTestId('power-standing-card')[0]],
      [
        'onChangeShowAllMoves',
        () => screen.getByTestId('standings-moves-selected'),
      ],
    ];
    for (const [name, find] of buttons) {
      const s = spies();
      const { unmount } = render(<ToolsSidebar {...full(s)} />);
      await expectOnly(s, name, () => userEvent.click(find()));
      unmount();
    }
  });

  it('sends the rail expand button to onToggleCollapse and omits hypothetical toggle', async () => {
    const s = spies();
    render(<ToolsSidebar {...full(s)} collapsed adminOverrideActive={false} />);
    expect(screen.queryByTitle(/Hypothetical Mode/)).toBeNull();
    await expectOnly(s, 'onToggleCollapse', () =>
      userEvent.click(screen.getByTestId('tools-sidebar-expand-btn')),
    );
  });

  it('feeds the standings from the game state it is given', () => {
    render(
      <ToolsSidebar
        {...props({
          activePower: 'ENGLAND',
          finalizedPowers: ['ENGLAND'],
          units: [unitAt('FRANCE', 'A', 'PAR'), unitAt('FRANCE', 'F', 'BRE')],
          ownership: {
            PAR: 'FRANCE',
            BRE: 'FRANCE',
            MAR: 'FRANCE',
            LON: 'ENGLAND',
          },
        })}
      />,
    );
    const cards = screen.getAllByTestId('power-standing-card');
    const france = cards.find((c) => c.getAttribute('data-power') === 'FRANCE');
    const england = cards.find(
      (c) => c.getAttribute('data-power') === 'ENGLAND',
    );
    expect(france).toHaveTextContent('3 SC');
    expect(france).toHaveTextContent('2 Units');
    expect(england).toHaveAttribute('data-selected', 'true');
    expect(england?.querySelector('[title="Finalized"]')).not.toBeNull();
  });

  it('starts a drawer closed unless told it is open', () => {
    render(<ToolsSidebar {...props({ variant: 'drawer' })} />);
    expect(screen.getByTestId('tools-drawer-layer')).not.toHaveAttribute(
      'data-open',
      'true',
    );
  });

  it('does not render the hypothetical eye button in the left sidebar and omits Reset 1901 / Save Sandbox buttons', () => {
    const { rerender } = render(
      <ToolsSidebar
        {...props({ isMultiplayer: true, onToggleSandboxMode: vi.fn() })}
      />,
    );
    expect(screen.queryByTestId('btn-toggle-sandbox')).toBeNull();
    expect(screen.queryByTestId('standings-moves-all')).toBeNull();
    expect(screen.queryByTestId('btn-reset-scenario')).toBeNull();
    expect(screen.queryByTestId('btn-save-sandbox')).toBeNull();
    rerender(
      <ToolsSidebar
        {...props({
          showAllMoves: true,
          onChangeShowAllMoves: vi.fn(),
        })}
      />,
    );
    expect(screen.queryByTestId('btn-toggle-sandbox')).toBeNull();
    expect(screen.getByTestId('standings-moves-all')).toBeInTheDocument();
    expect(screen.queryByTestId('btn-reset-scenario')).toBeNull();
    expect(screen.queryByTestId('btn-save-sandbox')).toBeNull();
  });

  it('renders Standings and Press together in the sidebar', async () => {
    pressStore.open('mp_1', 'FRANCE');
    pressStore.setFeed('mp_1', { power: 'FRANCE', messages: [] });
    const pressProps: ToolsSidebarProps['press'] = {
      gameId: 'mp_1',
      power: 'FRANCE',
      surrendered: false,
      provinces: {},
      units: [],
      participants: {
        FRANCE: {
          user_id: 'u1',
          display_name: 'Alice',
          power: 'FRANCE',
          joined_at: '2026-01-01T00:00:00Z',
        },
        ENGLAND: {
          user_id: 'u2',
          display_name: 'Bob',
          power: 'ENGLAND',
          joined_at: '2026-01-01T00:00:00Z',
        },
      },
      turn: 'Spring 1901 Movement',
      suggestTurn: 'Spring 1901 Movement',
      onHighlightProvinces: vi.fn(),
    };
    render(
      <ToolsSidebar {...props({ isMultiplayer: true, press: pressProps })} />,
    );

    expect(screen.getByText('Diplomatic Standing')).toBeInTheDocument();
    const englandPick = screen.getByTestId('press-recipient-ENGLAND');
    await userEvent.click(englandPick);
    expect(screen.getByRole('textbox')).toBeInTheDocument();
  });

  it('expands from the collapsed rail Press button', async () => {
    pressStore.open('mp_1', 'FRANCE');
    pressStore.setFeed('mp_1', { power: 'FRANCE', messages: [] });
    const onToggleCollapse = vi.fn();
    const pressProps: ToolsSidebarProps['press'] = {
      gameId: 'mp_1',
      power: 'FRANCE',
      surrendered: false,
      provinces: {},
      units: [],
      turn: 'Spring 1901 Movement',
      suggestTurn: 'Spring 1901 Movement',
      onHighlightProvinces: vi.fn(),
    };
    render(
      <ToolsSidebar
        {...props({
          collapsed: true,
          onToggleCollapse,
          isMultiplayer: true,
          press: pressProps,
        })}
      />,
    );

    await userEvent.click(screen.getByTestId('tools-rail-press-btn'));
    expect(onToggleCollapse).toHaveBeenCalledOnce();
  });
});

describe('ToolsSidebar drawer', () => {
  const drawer = (extra: Partial<ToolsSidebarProps> = {}) =>
    props({ variant: 'drawer', open: true, onClose: vi.fn(), ...extra });

  it('is a modal dialog with no zoom section, and never folds to the rail', () => {
    render(<ToolsSidebar {...drawer({ collapsed: true })} />);
    const dialog = screen.getByTestId('tools-drawer');
    expect(dialog).toHaveAttribute('role', 'dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAttribute('data-drawer', 'true');
    expect(screen.queryByText('MAP VIEW & CAMERA')).toBeNull();
    expect(screen.queryByTestId('tools-sidebar-collapse-btn')).toBeNull();
    expect(screen.getByText('Command Nation (Select)')).toBeInTheDocument();
    expect(screen.queryByText('TACTICAL MAP LEGEND')).toBeNull();
    expect(screen.queryByLabelText('Tools Sidebar Collapsed')).toBeNull();
  });

  it('stays mounted but inert while closed, and shows when open', () => {
    const { rerender } = render(<ToolsSidebar {...drawer({ open: false })} />);
    const layer = screen.getByTestId('tools-drawer-layer');
    expect(layer).not.toHaveAttribute('data-open', 'true');
    expect(layer).toHaveAttribute('inert');
    rerender(<ToolsSidebar {...drawer()} />);
    expect(layer).toHaveAttribute('data-open', 'true');
    expect(layer).not.toHaveAttribute('inert');
  });

  it('takes focus when it opens', () => {
    render(<ToolsSidebar {...drawer()} />);
    expect(screen.getByTestId('tools-drawer-close-btn')).toHaveFocus();
  });

  it('closes from the button, the backdrop and Escape, but only while open', async () => {
    const onClose = vi.fn();
    const { rerender } = render(<ToolsSidebar {...drawer({ onClose })} />);
    await userEvent.click(screen.getByTestId('tools-drawer-close-btn'));
    await userEvent.click(screen.getByTestId('tools-drawer-backdrop'));
    fireEvent.keyDown(document, { key: 'Enter' });
    expect(onClose).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(3);
    rerender(<ToolsSidebar {...drawer({ onClose, open: false })} />);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it('stops listening for Escape once unmounted', () => {
    const onClose = vi.fn();
    const { unmount } = render(<ToolsSidebar {...drawer({ onClose })} />);
    unmount();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
  });
});
