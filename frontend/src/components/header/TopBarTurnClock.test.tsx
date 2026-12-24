// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PhaseTimer } from '../../types/diplomacy';
import { TopBarTurnClock, type TopBarTurnClockProps } from './TopBarTurnClock';

const runningTimer: PhaseTimer = {
  stage: 'running',
  deadline: 0,
  minutes: 15,
  players: ['FRANCE', 'ENGLAND'],
  votes: {},
  extend_requests: [],
  pause_requests: [],
  seconds_left: null,
  ready_powers: [],
  remaining_seconds: 845,
  extensions_needed: 2,
  vote_minutes: [15, 20, 30],
  host_paused: false,
};

const pausedTimer: PhaseTimer = {
  ...runningTimer,
  stage: 'paused',
  remaining_seconds: null,
  ready_powers: ['FRANCE'],
};

const votingTimer: PhaseTimer = {
  ...runningTimer,
  stage: 'voting',
  minutes: null,
  remaining_seconds: 42,
};

const baseProps = (
  extra: Partial<TopBarTurnClockProps> = {},
): TopBarTurnClockProps => ({
  timer: null,
  seatPower: 'FRANCE',
  isHost: true,
  hypothetical: false,
  onStart: vi.fn(),
  onVote: vi.fn(),
  onExtend: vi.fn(),
  onReady: vi.fn(),
  ...extra,
});

describe('TopBarTurnClock', () => {
  it('readies up directly on click without opening the menu and swaps the clock icon for a checkmark when ready', async () => {
    const onReady = vi.fn();
    const { rerender } = render(
      <TopBarTurnClock
        {...baseProps({
          timer: { ...pausedTimer, ready_powers: [] },
          onReady,
        })}
      />,
    );
    const trigger = screen.getByTestId('top-bar-timer-trigger');
    expect(trigger).toHaveTextContent('Ready Up');
    expect(trigger).toHaveAttribute('data-needs-ready', 'true');
    expect(trigger).not.toHaveAttribute('data-ready', 'true');
    expect(trigger).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByTestId('top-bar-timer-clock')).toBeNull();
    expect(screen.queryByTestId('top-bar-timer-check')).toBeNull();
    expect(screen.queryByTestId('top-bar-timer-popover')).toBeNull();

    await userEvent.click(trigger);
    expect(onReady).toHaveBeenCalledExactlyOnceWith(true);
    expect(screen.queryByTestId('top-bar-timer-popover')).toBeNull();

    rerender(
      <TopBarTurnClock {...baseProps({ timer: pausedTimer, onReady })} />,
    );
    expect(trigger).toHaveTextContent('Ready');
    expect(trigger).toHaveAttribute('data-ready', 'true');
    expect(trigger).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('top-bar-timer-check')).toBeInTheDocument();
    expect(screen.queryByTestId('top-bar-timer-clock')).toBeNull();

    await userEvent.click(trigger);
    expect(onReady).toHaveBeenNthCalledWith(2, false);
    expect(screen.queryByTestId('top-bar-timer-popover')).toBeNull();
  });

  it('automatically opens the popup on initial mount and on each new voting phase, and closes when voting ends', async () => {
    const { rerender, unmount } = render(
      <TopBarTurnClock
        {...baseProps({ timer: { ...votingTimer, deadline: 100 } })}
      />,
    );
    expect(screen.getByTestId('top-bar-timer-popover')).toHaveTextContent(
      'Vote on how long this turn should last:',
    );

    // Dismissing keeps it closed during the same vote
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByTestId('top-bar-timer-popover')).toBeNull();

    // A new turn's voting phase (new deadline) re-opens it automatically
    rerender(
      <TopBarTurnClock
        {...baseProps({ timer: { ...votingTimer, deadline: 200 } })}
      />,
    );
    expect(screen.getByTestId('top-bar-timer-popover')).toHaveTextContent(
      'Vote on how long this turn should last:',
    );

    rerender(<TopBarTurnClock {...baseProps({ timer: runningTimer })} />);
    expect(screen.queryByTestId('top-bar-timer-popover')).toBeNull();
    unmount();

    // Also opens when transitioning from paused into voting
    const next = render(
      <TopBarTurnClock {...baseProps({ timer: pausedTimer })} />,
    );
    expect(screen.queryByTestId('top-bar-timer-popover')).toBeNull();
    next.rerender(
      <TopBarTurnClock
        {...baseProps({ timer: { ...votingTimer, deadline: 300 } })}
      />,
    );
    expect(screen.getByTestId('top-bar-timer-trigger')).toHaveTextContent(
      '0:42',
    );
    expect(screen.getByTestId('top-bar-timer-popover')).toHaveTextContent(
      'Vote on how long this turn should last:',
    );
  });

  it('shows the countdown timer on the trigger and expands to full controls on click', async () => {
    render(
      <TopBarTurnClock
        {...baseProps({ timer: runningTimer, hypothetical: true })}
      />,
    );
    const trigger = screen.getByTestId('top-bar-timer-trigger');
    expect(trigger).toHaveTextContent('14:05');
    expect(screen.getByTestId('top-bar-timer-dot')).toBeInTheDocument();

    await userEvent.click(trigger);
    const popover = screen.getByTestId('top-bar-timer-popover');
    expect(popover).not.toHaveTextContent('Turn Clock');
    expect(popover).toHaveTextContent('Need more time? Vote to add 5 minutes:');
    expect(popover).toHaveTextContent('5 Minutes');
    expect(popover).not.toHaveTextContent('14:05');

    await userEvent.click(document.body);
    expect(screen.queryByTestId('top-bar-timer-popover')).toBeNull();
  });

  it('marks low time (< 60s) red on both trigger and expanded menu and flashes at <= 10s', async () => {
    const { rerender } = render(
      <TopBarTurnClock
        {...baseProps({ timer: { ...runningTimer, remaining_seconds: 45 } })}
      />,
    );
    const trigger = screen.getByTestId('top-bar-timer-trigger');
    expect(trigger).toHaveAttribute('data-low', 'true');
    expect(trigger).not.toHaveAttribute('data-urgent', 'true');

    await userEvent.click(trigger);
    expect(screen.getByTestId('phase-timer-widget')).toHaveAttribute(
      'data-low',
      'true',
    );

    rerender(
      <TopBarTurnClock
        {...baseProps({ timer: { ...runningTimer, remaining_seconds: 8 } })}
      />,
    );
    expect(trigger).toHaveAttribute('data-low', 'true');
    expect(trigger).toHaveAttribute('data-urgent', 'true');
  });

  it('marks voting phase trigger red at <= 60s and flashes at <= 10s while keeping the voting window yellow', async () => {
    const { rerender } = render(
      <TopBarTurnClock
        {...baseProps({ timer: { ...votingTimer, remaining_seconds: 65 } })}
      />,
    );
    const trigger = screen.getByTestId('top-bar-timer-trigger');
    expect(trigger).not.toHaveAttribute('data-low', 'true');
    expect(screen.getByTestId('phase-timer-widget')).not.toHaveAttribute(
      'data-low',
      'true',
    );

    rerender(
      <TopBarTurnClock
        {...baseProps({ timer: { ...votingTimer, remaining_seconds: 60 } })}
      />,
    );
    expect(trigger).toHaveAttribute('data-low', 'true');
    expect(trigger).not.toHaveAttribute('data-urgent', 'true');
    expect(screen.getByTestId('phase-timer-widget')).not.toHaveAttribute(
      'data-low',
      'true',
    );

    rerender(
      <TopBarTurnClock
        {...baseProps({ timer: { ...votingTimer, remaining_seconds: 10 } })}
      />,
    );
    expect(trigger).toHaveAttribute('data-low', 'true');
    expect(trigger).toHaveAttribute('data-urgent', 'true');
  });

  it('shows "No clock" when timer is null and "Paused" only when the clock is paused', () => {
    const { rerender } = render(
      <TopBarTurnClock {...baseProps({ timer: null })} />,
    );
    const trigger = screen.getByTestId('top-bar-timer-trigger');
    expect(trigger).toHaveTextContent('No clock');
    expect(trigger).not.toHaveTextContent('Paused');

    rerender(
      <TopBarTurnClock
        {...baseProps({ timer: { ...pausedTimer, host_paused: true } })}
      />,
    );
    expect(trigger).toHaveTextContent('Paused');

    rerender(
      <TopBarTurnClock
        {...baseProps({ timer: pausedTimer, seatPower: null })}
      />,
    );
    expect(trigger).toHaveTextContent('Paused');
  });

  it('shows "No clock" on the trigger when inactiveReason is set', async () => {
    render(
      <TopBarTurnClock
        {...baseProps({
          timer: runningTimer,
          inactiveReason: 'Turn clock starts once the match is active.',
        })}
      />,
    );
    const trigger = screen.getByTestId('top-bar-timer-trigger');
    expect(trigger).toHaveTextContent('No clock');

    await userEvent.click(trigger);
    expect(screen.getByTestId('top-bar-timer-popover')).toHaveTextContent(
      'Turn clock starts once the match is active.',
    );
  });

  it('offers a long-term game another day and a pause instead of five minutes', async () => {
    const onExtend = vi.fn();
    const onPause = vi.fn();
    render(
      <TopBarTurnClock
        {...baseProps({
          timer: {
            ...runningTimer,
            remaining_seconds: 2 * 86400,
            pause_requests: ['ENGLAND'],
          },
          clockMode: 'long',
          onExtend,
          onPause,
        })}
      />,
    );
    await userEvent.click(screen.getByTestId('top-bar-timer-trigger'));
    expect(screen.getByTestId('btn-timer-extend')).toHaveTextContent(
      '1 Day (0/2)',
    );
    const pause = screen.getByTestId('btn-timer-pause');
    expect(pause).toHaveTextContent('Pause (1/2)');
    await userEvent.click(pause);
    expect(onPause).toHaveBeenCalledWith(true);
    await userEvent.click(screen.getByTestId('btn-timer-extend'));
    expect(onExtend).toHaveBeenCalledWith(true);
  });

  it('offers a live game no pause request while its clock runs', async () => {
    render(
      <TopBarTurnClock
        {...baseProps({ timer: runningTimer, onPause: vi.fn() })}
      />,
    );
    await userEvent.click(screen.getByTestId('top-bar-timer-trigger'));
    expect(screen.getByTestId('btn-timer-extend')).toHaveTextContent(
      '5 Minutes',
    );
    expect(screen.queryByTestId('btn-timer-pause')).toBeNull();
  });

  describe('popover opened late', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    const openAfter = (remaining: number, elapsed: number) => {
      vi.useFakeTimers({
        toFake: [
          'setTimeout',
          'clearTimeout',
          'setInterval',
          'clearInterval',
          'performance',
          'Date',
        ],
      });
      vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
      const onExpire = vi.fn();
      render(
        <TopBarTurnClock
          {...baseProps({
            timer: { ...runningTimer, remaining_seconds: remaining },
            onExpire,
          })}
        />,
      );
      act(() => {
        vi.advanceTimersByTime(elapsed * 1000);
      });
      fireEvent.click(screen.getByTestId('top-bar-timer-trigger'));
      return onExpire;
    };

    it('agrees with the button once a long clock is under a day', () => {
      openAfter(30 * 3600, 10 * 3600);
      expect(screen.getByTestId('top-bar-timer-trigger')).toHaveTextContent(
        '20:00:00',
      );
      expect(screen.getByText(/Need more time/)).toBeTruthy();
      expect(screen.queryByText(/left$/)).toBeNull();
    });

    it('agrees with the button on a clock over a day', () => {
      openAfter(3 * 86400, 10 * 3600);
      expect(screen.getByTestId('top-bar-timer-trigger')).toHaveTextContent(
        '2d 14:00:00',
      );
      expect(screen.getByText('2 d 14 h left')).toBeTruthy();
    });

    it('reports the clock running out once while open', () => {
      const onExpire = openAfter(60, 30);
      act(() => {
        vi.advanceTimersByTime(30_500);
      });
      expect(onExpire).toHaveBeenCalledTimes(1);
    });
  });
});
