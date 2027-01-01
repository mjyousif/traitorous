// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MatchRulesContext } from '../../hooks/useMatchRules';
import {
  A_PAR,
  issue,
  MACRO_PROVINCES,
  progressFor,
} from '../../test/macroFixtures';
import { unitAt } from '../../test/mapFixtures';
import {
  HistoryLockBar,
  PhaseContext,
  PowerHeader,
  StatusBadge,
} from './PowerHeader';

describe('StatusBadge', () => {
  const badge = (over: Partial<Parameters<typeof StatusBadge>[0]> = {}) =>
    render(
      <StatusBadge
        isSurrendered={false}
        isFinalized={false}
        blockingIssues={[]}
        {...over}
      />,
    ).container;

  it('renders nothing while drafting, finalized, or when issues exist', () => {
    expect(badge().textContent).toBe('');
    expect(badge({ isFinalized: true }).textContent).toBe('');
    expect(badge({ blockingIssues: [issue(A_PAR, 'error')] }).textContent).toBe(
      '',
    );
  });

  it('shows Civil Disorder when surrendered', () => {
    const issues = [issue(A_PAR, 'error')];
    expect(
      badge({ isSurrendered: true, isFinalized: true, blockingIssues: issues })
        .textContent,
    ).toBe(' Civil Disorder');
  });
});

describe('PhaseContext', () => {
  const ctx = (
    over: Parameters<typeof progressFor>[0],
    phase: 'A' | 'R' | 'M',
  ) =>
    render(
      <PhaseContext
        activePower="FRANCE"
        progress={progressFor(over)}
        isAdjustmentPhase={phase === 'A'}
        isRetreatPhase={phase === 'R'}
      />,
    ).container;

  it('shows nothing in a movement phase', () => {
    expect(ctx({}, 'M').textContent).toBe('');
  });

  it('tells a power with open homes how many builds it may make', () => {
    const c = ctx(
      {
        units: [A_PAR],
        builds: { FRANCE: { count: 2, homes: ['MAR', 'BRE'] } } as never,
      },
      'A',
    );
    expect(c.textContent).toContain(
      'Build up to 2 units in open home centers (0/2 assigned).',
    );
  });

  it('names the Setup turn of a game whose players pick their starting units', () => {
    const { container } = render(
      <MatchRulesContext.Provider
        value={{
          inactive: [],
          customStart: true,
          setupTurn: true,
          endYear: null,
        }}
      >
        <PhaseContext
          activePower="FRANCE"
          progress={progressFor({
            units: [],
            builds: {
              FRANCE: { count: 3, homes: ['PAR', 'MAR', 'BRE'] },
            } as never,
          })}
          isAdjustmentPhase
          isRetreatPhase={false}
        />
      </MatchRulesContext.Provider>,
    );
    expect(container.textContent).toContain('SETUP:');
    expect(container.textContent).toContain(
      'A center left unpicked gets its usual unit.',
    );
    expect(container.textContent).not.toContain('WINTER ADJUSTMENTS');
  });

  it('explains a build owed with no open home, and a power in equilibrium', () => {
    // The server lowers the count to the open homes, so it says 0 builds here (#986).
    expect(
      ctx(
        {
          units: [A_PAR],
          builds: { FRANCE: { count: 0, homes: [] } } as never,
        },
        'A',
      ).textContent,
    ).toContain(
      'You are owed 2 builds, but have no open home center to build in.',
    );
    expect(ctx({}, 'A').textContent).toContain(
      'Forces in equilibrium (3 units = 3 SCs).',
    );
  });

  it('asks a power over strength to disband', () => {
    expect(
      ctx({ builds: { FRANCE: { count: -1, homes: [] } } as never }, 'A')
        .textContent,
    ).toContain('Disband 1 unit (0/1 selected).');
    expect(
      ctx({ builds: { FRANCE: { count: -2, homes: [] } } as never }, 'A')
        .textContent,
    ).toContain('Disband 2 units (0/2 selected).');
  });

  it('says after finalizing that the game picks the disbands left', () => {
    const { container } = render(
      <PhaseContext
        activePower="FRANCE"
        progress={progressFor({
          builds: { FRANCE: { count: -2, homes: [] } } as never,
        })}
        isAdjustmentPhase
        isRetreatPhase={false}
        isFinalized
      />,
    );
    expect(container.textContent).toContain(
      'The game will disband 2 more units for you, farthest from home first.',
    );
  });

  it('names the units the last turn took, in any phase (#982)', () => {
    render(
      <PhaseContext
        activePower="FRANCE"
        progress={progressFor({})}
        isAdjustmentPhase={false}
        isRetreatPhase={false}
        provinces={MACRO_PROVINCES}
        losses={[
          {
            power: 'FRANCE',
            unit_type: 'F',
            province: 'BRE',
            season: 'Fall',
            year: 1901,
            phase: 'Movement',
            reason: 'no_retreat',
          },
        ]}
      />,
    );
    expect(screen.getByTestId('unit-loss-notice')).toHaveTextContent(
      'UNIT LOST:Your fleet in Brest had no retreat and was destroyed.',
    );
  });

  it('counts dislodged units in a retreat phase', () => {
    const dislodged = unitAt('FRANCE', 'A', 'MAR', { is_dislodged: true });
    expect(ctx({ units: [A_PAR, dislodged] }, 'R').textContent).toContain(
      '1 dislodged unit must Retreat or Disband.',
    );
    expect(ctx({ units: [A_PAR] }, 'R').textContent).toContain(
      'No dislodged units. Awaiting other powers.',
    );
  });
});

describe('HistoryLockBar', () => {
  it('names the turn and leads back to live without filter chips when onSelectHistoryPowers is omitted', () => {
    const onReturnToLive = vi.fn();
    render(
      <HistoryLockBar
        historyLabel="Fall 1901 Movement"
        onReturnToLive={onReturnToLive}
      />,
    );
    expect(screen.getByTestId('history-lock-bar')).toHaveTextContent(
      'Viewing Fall 1901 Movement',
    );
    expect(screen.queryByTestId('turn-history-power')).toBeNull();
    fireEvent.click(screen.getByTestId('history-lock-live-btn'));
    expect(onReturnToLive).toHaveBeenCalledTimes(1);
  });

  it('renders Filters header with Nations and Actions rows, no All chips, and right-side X clear buttons', () => {
    const onSelectHistoryPowers = vi.fn();
    const onSelectHistoryActions = vi.fn();
    render(
      <HistoryLockBar
        historyLabel="Spring 1901 Movement"
        historyPhase="Movement"
        historyPowers={['GERMANY']}
        historyActions={['MOVE']}
        onSelectHistoryPowers={onSelectHistoryPowers}
        onSelectHistoryActions={onSelectHistoryActions}
      />,
    );
    expect(screen.queryByTestId('history-lock-live-btn')).toBeNull();
    expect(screen.getByTestId('history-lock-filter-header')).toHaveTextContent(
      'Filters',
    );
    expect(screen.getByText('Nations')).toBeInTheDocument();
    expect(screen.getByText('Actions')).toBeInTheDocument();

    const chips = screen.getAllByTestId('turn-history-power');
    expect(chips).toHaveLength(7);
    expect(chips.some((el) => el.dataset.power === 'ALL')).toBe(false);
    const gerChip = chips.find((el) => el.dataset.power === 'GERMANY')!;
    const engChip = chips.find((el) => el.dataset.power === 'ENGLAND')!;
    expect(gerChip).toHaveAttribute('data-active', 'true');
    expect(engChip).not.toHaveAttribute('data-active');

    fireEvent.click(engChip);
    expect(onSelectHistoryPowers).toHaveBeenCalledWith(['ENGLAND', 'GERMANY']);

    const clearPowers = screen.getByTestId('turn-history-clear-powers');
    expect(clearPowers).toBeEnabled();
    fireEvent.click(clearPowers);
    expect(onSelectHistoryPowers).toHaveBeenCalledWith([]);

    const actionChips = screen.getAllByTestId('turn-history-action');
    expect(actionChips).toHaveLength(4);
    expect(actionChips.some((el) => el.dataset.action === 'ALL')).toBe(false);
    const moveChip = actionChips.find((el) => el.dataset.action === 'MOVE')!;
    const holdChip = actionChips.find((el) => el.dataset.action === 'HOLD')!;
    expect(moveChip).toHaveAttribute('data-active', 'true');
    expect(holdChip).not.toHaveAttribute('data-active');
    expect(holdChip.querySelector('svg')).not.toBeNull();

    fireEvent.click(holdChip);
    expect(onSelectHistoryActions).toHaveBeenCalledWith(['HOLD', 'MOVE']);

    const clearActions = screen.getByTestId('turn-history-clear-actions');
    expect(clearActions).toBeEnabled();
    fireEvent.click(clearActions);
    expect(onSelectHistoryActions).toHaveBeenCalledWith([]);
  });

  it('renders Build, Disband, and Waive action filters in Adjustments phase', () => {
    const onSelectHistoryActions = vi.fn();
    render(
      <HistoryLockBar
        historyLabel="Winter 1901 Adjustments"
        historyPhase="Adjustments"
        historySeason="Winter"
        historyPowers={[]}
        historyActions={['BUILD']}
        onSelectHistoryPowers={vi.fn()}
        onSelectHistoryActions={onSelectHistoryActions}
      />,
    );

    const actionChips = screen.getAllByTestId('turn-history-action');
    expect(actionChips.map((el) => el.dataset.action)).toEqual([
      'BUILD',
      'DISBAND',
      'WAIVE',
    ]);
    const buildChip = actionChips.find((el) => el.dataset.action === 'BUILD')!;
    const disbandChip = actionChips.find(
      (el) => el.dataset.action === 'DISBAND',
    )!;
    expect(buildChip).toHaveAttribute('data-active', 'true');
    expect(disbandChip.querySelector('svg')).not.toBeNull();

    fireEvent.click(disbandChip);
    expect(onSelectHistoryActions).toHaveBeenCalledWith(['BUILD', 'DISBAND']);

    fireEvent.click(screen.getByTestId('turn-history-clear-actions'));
    expect(onSelectHistoryActions).toHaveBeenCalledWith([]);
  });
});

describe('PowerHeader', () => {
  const header = (
    over: Partial<Parameters<typeof PowerHeader>[0]> = {},
    progress = progressFor(),
  ) =>
    render(
      <PowerHeader
        variant="panel"
        activePower="FRANCE"
        progress={progress}
        isSurrendered={false}
        isFinalized={false}
        locked={false}
        {...over}
      />,
    ).container;

  it('panel: short power name without compact subtext', () => {
    const c = header();
    expect(
      c.querySelector('[data-testid="power-banner-title"]'),
    ).toHaveTextContent('France');
    expect(c.querySelector('[data-testid="power-banner-sub"]')).toBeNull();
  });

  it('flags are drawn at the size of each layout', () => {
    const panel = header().querySelector('svg') as SVGElement;
    expect([panel.getAttribute('width'), panel.getAttribute('height')]).toEqual(
      ['22', '15'],
    );
    const sheet = header({ variant: 'sheet' }).querySelector(
      'svg',
    ) as SVGElement;
    expect([sheet.getAttribute('width'), sheet.getAttribute('height')]).toEqual(
      ['24', '16'],
    );
  });

  it('sheet: short name only, without counts or drafting badge', () => {
    const c = header({ variant: 'sheet' });
    expect(
      c.querySelector('[data-testid="power-name-text"]'),
    ).toHaveTextContent('France');
    expect(c.querySelector('[data-testid="macro-sheet-counts"]')).toBeNull();
    expect(c.querySelector('[data-testid="status-badge"]')).toBeNull();
  });

  it('sheet: goes inert when the sheet shows a past turn', () => {
    const c = header({ variant: 'sheet', locked: true });
    expect(
      c.querySelector('[data-testid="macro-sheet-status-row"]'),
    ).toHaveAttribute('inert');
    const live = header({ variant: 'sheet', locked: false });
    expect(
      live.querySelector('[data-testid="macro-sheet-status-row"]'),
    ).not.toHaveAttribute('inert');
  });
});
