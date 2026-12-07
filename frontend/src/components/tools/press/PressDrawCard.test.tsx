// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { DrawProposal, PressMessage } from '../../../types/diplomacy';
import { PressDrawCard } from './PressDrawCard';

const msg = (extra: Partial<PressMessage> = {}): PressMessage => ({
  id: 'm1',
  seq: 1,
  sender: 'FRANCE',
  anonymous: false,
  recipients: ['ENGLAND'],
  body: '',
  sent_at: '2026-01-01T00:00:00Z',
  season: 'Spring',
  year: 1905,
  phase: 'Movement',
  orders: [],
  draw_powers: ['FRANCE', 'ENGLAND'],
  draw_action: 'propose',
  ...extra,
});

const activeProposal = (extra: Partial<DrawProposal> = {}): DrawProposal => ({
  proposer: 'FRANCE',
  powers: ['FRANCE', 'ENGLAND'],
  accepted: ['FRANCE'],
  season: 'Spring',
  year: 1905,
  phase: 'Movement',
  ...extra,
});

describe('PressDrawCard', () => {
  it('announces the draw proposal to the proposer with View only and no flags', async () => {
    const onView = vi.fn();
    render(
      <PressDrawCard
        message={msg()}
        viewer="FRANCE"
        draw={{
          proposal: activeProposal(),
          onView,
          onAccept: vi.fn(),
          onDecline: vi.fn(),
        }}
      />,
    );
    expect(screen.getByTestId('press-draw-card')).toHaveTextContent(
      'You proposed a draw.',
    );
    expect(screen.queryByLabelText('Powers in the draw')).toBeNull();
    await userEvent.click(screen.getByTestId('press-draw-view'));
    expect(onView).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('press-draw-accept')).toBeNull();
    expect(screen.queryByTestId('press-draw-decline')).toBeNull();
  });

  it('offers View, Accept, and Decline to a receiving power', async () => {
    const onView = vi.fn();
    const onAccept = vi.fn();
    const onDecline = vi.fn();
    render(
      <PressDrawCard
        message={msg()}
        viewer="ENGLAND"
        draw={{
          proposal: activeProposal(),
          onView,
          onAccept,
          onDecline,
        }}
      />,
    );
    expect(screen.getByTestId('press-draw-card')).toHaveTextContent(
      'France proposed a draw.',
    );
    await userEvent.click(screen.getByTestId('press-draw-view'));
    await userEvent.click(screen.getByTestId('press-draw-accept'));
    await userEvent.click(screen.getByTestId('press-draw-decline'));
    expect(onView).toHaveBeenCalledTimes(1);
    expect(onAccept).toHaveBeenCalledTimes(1);
    expect(onDecline).toHaveBeenCalledTimes(1);
  });

  it('shows accept and decline response messages without action buttons', () => {
    const { rerender } = render(
      <PressDrawCard
        message={msg({ sender: 'ENGLAND', draw_action: 'accept' })}
        viewer="FRANCE"
        draw={{
          proposal: activeProposal(),
          onView: vi.fn(),
          onAccept: vi.fn(),
          onDecline: vi.fn(),
        }}
      />,
    );
    expect(screen.getByTestId('press-draw-card')).toHaveTextContent(
      'England accepted the draw.',
    );
    expect(screen.queryByTestId('press-draw-view')).toBeNull();

    rerender(
      <PressDrawCard
        message={msg({ sender: 'ENGLAND', draw_action: 'decline' })}
        viewer="ENGLAND"
      />,
    );
    expect(screen.getByTestId('press-draw-card')).toHaveTextContent(
      'You declined the draw.',
    );
    expect(screen.queryByTestId('press-draw-view')).toBeNull();
  });

  it('hides action buttons on superseded or mismatched draw proposals', () => {
    const { rerender } = render(
      <PressDrawCard
        message={msg()}
        viewer="ENGLAND"
        isLatestProposal={false}
        draw={{
          proposal: activeProposal(),
          onView: vi.fn(),
          onAccept: vi.fn(),
          onDecline: vi.fn(),
        }}
      />,
    );
    expect(screen.queryByTestId('press-draw-view')).toBeNull();
    expect(screen.queryByTestId('press-draw-accept')).toBeNull();
    expect(screen.queryByTestId('press-draw-decline')).toBeNull();

    rerender(
      <PressDrawCard
        message={msg({ draw_powers: ['FRANCE', 'ENGLAND'] })}
        viewer="ENGLAND"
        isLatestProposal={true}
        draw={{
          proposal: activeProposal({
            powers: ['FRANCE', 'ENGLAND', 'TURKEY'],
          }),
          onView: vi.fn(),
          onAccept: vi.fn(),
          onDecline: vi.fn(),
        }}
      />,
    );
    expect(screen.queryByTestId('press-draw-view')).toBeNull();
  });
});
