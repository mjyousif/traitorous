// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { PressMessage } from '../../../types/diplomacy';
import { classifyPressSound } from '../../../utils/soundNotifications';
import { PressEventCard } from './PressEventCard';

function makeEvent(overrides: Partial<PressMessage> = {}): PressMessage {
  return {
    id: 'evt-1',
    seq: 1,
    sender: null,
    anonymous: false,
    recipients: [],
    body: '',
    sent_at: '2026-12-28T17:00:00Z',
    season: 'Spring',
    year: 1901,
    phase: 'Movement',
    orders: [],
    event_kind: 'admin_action',
    event_data: { action: 'set_turn' },
    ...overrides,
  };
}

describe('PressEventCard', () => {
  it('shows exact summary copy for turn and clock admin actions', () => {
    const { rerender } = render(
      <PressEventCard
        message={makeEvent({
          body: 'Added 1 h to the turn clock.',
          event_data: { action: 'timer', by_host: true },
        })}
        timeLabel="5:00 PM"
      />,
    );
    expect(
      screen.getByText('Administrator added 1 h to the clock.'),
    ).toBeTruthy();

    rerender(
      <PressEventCard
        message={makeEvent({
          body: 'Adjusted game clock to Winter 1902 Adjustments Phase.',
          event_data: { action: 'set_turn' },
        })}
        timeLabel="5:00 PM"
      />,
    );
    expect(
      screen.getByText('Administrator set turn to Winter 1902 Adjustments.'),
    ).toBeTruthy();

    rerender(
      <PressEventCard
        message={makeEvent({
          body: 'Force-resolved Spring 1901 Movement Phase.',
          event_data: { action: 'force_resolve' },
        })}
        timeLabel="5:02 PM"
      />,
    );
    expect(
      screen.getByText('Administrator force-resolved Spring 1901 Movement.'),
    ).toBeTruthy();

    rerender(
      <PressEventCard
        message={makeEvent({
          body: 'Rolled back turn to Spring 1901 Movement Phase.',
          event_data: { action: 'rollback' },
        })}
        timeLabel="5:03 PM"
      />,
    );
    expect(
      screen.getByText('Administrator rolled back to Spring 1901 Movement.'),
    ).toBeTruthy();

    rerender(
      <PressEventCard
        message={makeEvent({
          body: 'Spawned France Army at Paris.',
          event_data: { action: 'board_edit', count: 1 },
        })}
        timeLabel="5:01 PM"
      />,
    );
    expect(screen.getByText('Administrator edited the board.')).toBeTruthy();
  });

  it('makes the entire admin event card clickable when an Admin snapshot exists', () => {
    const showAdmin = vi.fn();
    render(
      <PressEventCard
        message={makeEvent({ event_data: { action: 'board_edit' } })}
        timeLabel="5:00 PM"
        pastTurns={{
          has: () => false,
          show: vi.fn(),
          hasAdmin: () => true,
          showAdmin,
        }}
      />,
    );

    expect(screen.getByText('Administrator edited the board.')).toBeTruthy();
    const card = screen.getByTestId('press-event-card');
    expect(card.tagName).toBe('BUTTON');
    expect(card.getAttribute('data-clickable')).toBe('true');
    fireEvent.click(card);
    expect(showAdmin).toHaveBeenCalledTimes(1);
  });

  it('keeps non-board-edit admin and clock cards non-clickable even for the host', () => {
    const onOpenTurnControls = vi.fn();
    const { rerender } = render(
      <PressEventCard
        message={makeEvent({
          body: 'Administrator paused the clock.',
          event_kind: 'clock_paused',
          event_data: { by_host: true },
        })}
        timeLabel="5:00 PM"
        admin={{ isHost: true, onOpenTurnControls }}
      />,
    );

    const clockCard = screen.getByTestId('press-event-card');
    expect(clockCard.tagName).toBe('ARTICLE');
    expect(clockCard.getAttribute('data-clickable')).toBeNull();

    rerender(
      <PressEventCard
        message={makeEvent({ event_data: { action: 'clock_lengths' } })}
        timeLabel="5:00 PM"
        admin={{ isHost: true, onOpenTurnControls }}
        pastTurns={{
          has: () => false,
          show: vi.fn(),
          hasAdmin: () => true,
          showAdmin: vi.fn(),
        }}
      />,
    );
    const settingsCard = screen.getByTestId('press-event-card');
    expect(settingsCard.tagName).toBe('ARTICLE');
    expect(settingsCard.getAttribute('data-clickable')).toBeNull();
    expect(onOpenTurnControls).not.toHaveBeenCalled();
  });

  it('renders join, surrender, claim, kick, ban, and game over events', () => {
    const { rerender } = render(
      <PressEventCard
        message={makeEvent({
          event_kind: 'seat_joined',
          sender: 'FRANCE',
          event_data: { power: 'FRANCE', username: 'Alice' },
        })}
        timeLabel="2:10 PM"
      />,
    );
    expect(screen.getByTestId('press-event-card').textContent).toContain(
      'Alice joined as France.',
    );

    rerender(
      <PressEventCard
        message={makeEvent({
          event_kind: 'player_surrendered',
          sender: 'ITALY',
          event_data: { power: 'ITALY', username: 'Marco' },
        })}
        timeLabel="2:24 PM"
      />,
    );
    expect(screen.getByTestId('press-event-card').textContent).toContain(
      'Marco surrendered as Italy.',
    );

    rerender(
      <PressEventCard
        message={makeEvent({
          event_kind: 'seat_claimed_from_cd',
          sender: 'ITALY',
          event_data: { power: 'ITALY', username: 'Elena' },
        })}
        timeLabel="2:31 PM"
      />,
    );
    expect(screen.getByTestId('press-event-card').textContent).toContain(
      'Elena claimed Italy from Civil Disorder.',
    );

    rerender(
      <PressEventCard
        message={makeEvent({
          event_kind: 'player_kicked',
          event_data: { username: 'Bob' },
        })}
        timeLabel="3:01 PM"
      />,
    );
    expect(screen.getByText('Administrator kicked Bob.')).toBeTruthy();
    expect(screen.queryByTestId('power-flag-turkey')).toBeNull();

    rerender(
      <PressEventCard
        message={makeEvent({
          event_kind: 'player_banned',
          event_data: { username: 'Carol' },
        })}
        timeLabel="3:04 PM"
      />,
    );
    expect(screen.getByText('Administrator banned Carol.')).toBeTruthy();

    rerender(
      <PressEventCard
        message={makeEvent({
          event_kind: 'player_unbanned',
          event_data: { username: 'Carol' },
        })}
        timeLabel="3:05 PM"
      />,
    );
    expect(screen.getByText('Administrator unbanned Carol.')).toBeTruthy();

    rerender(
      <PressEventCard
        message={makeEvent({
          event_kind: 'game_over',
          event_data: { winner: 'GERMANY' },
        })}
        timeLabel="4:00 PM"
      />,
    );
    expect(screen.getByTestId('press-event-card').textContent).toContain(
      'Germany won.',
    );

    rerender(
      <PressEventCard
        message={makeEvent({
          event_kind: 'game_over',
          event_data: { draw: true, powers: ['FRANCE', 'GERMANY', 'ENGLAND'] },
        })}
        timeLabel="4:12 PM"
      />,
    );
    expect(
      screen.getByText('France, Germany & England have agreed to a draw.'),
    ).toBeTruthy();

    rerender(
      <PressEventCard
        message={makeEvent({
          event_kind: 'clock_paused',
          event_data: { by_host: true },
        })}
        timeLabel="2:38 PM"
      />,
    );
    expect(screen.getByText('Administrator paused the clock.')).toBeTruthy();
  });

  it('never triggers a press sound chime for system events', () => {
    expect(classifyPressSound(makeEvent(), 'FRANCE')).toBeNull();
    expect(
      classifyPressSound(makeEvent({ event_kind: 'seat_joined' }), null),
    ).toBeNull();
  });
});
