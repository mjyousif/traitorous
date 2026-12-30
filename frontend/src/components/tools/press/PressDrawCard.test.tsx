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
  it('makes an active draw proposal card clickable to open the draw panel', async () => {
    const onView = vi.fn();
    const onShowMap = vi.fn();
    render(
      <PressDrawCard
        message={msg()}
        viewer="FRANCE"
        onShowMap={onShowMap}
        draw={{
          proposal: activeProposal(),
          onView,
          onAccept: vi.fn(),
          onDecline: vi.fn(),
        }}
      />,
    );
    const card = screen.getByTestId('press-draw-card');
    expect(card).toHaveTextContent('You proposed a draw.');
    expect(card.tagName).toBe('BUTTON');
    expect(card.getAttribute('data-clickable')).toBe('true');
    await userEvent.click(card);
    expect(onView).toHaveBeenCalledTimes(1);
    expect(onShowMap).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('press-draw-accept')).toBeNull();
    expect(screen.queryByTestId('press-draw-decline')).toBeNull();
  });

  it('opens the draw panel for a receiving power without inline Accept/Decline buttons', async () => {
    const onView = vi.fn();
    render(
      <PressDrawCard
        message={msg()}
        viewer="ENGLAND"
        draw={{
          proposal: activeProposal(),
          onView,
          onAccept: vi.fn(),
          onDecline: vi.fn(),
        }}
      />,
    );
    const card = screen.getByTestId('press-draw-card');
    expect(card).toHaveTextContent('France proposed a draw.');
    expect(card.tagName).toBe('BUTTON');
    await userEvent.click(card);
    expect(onView).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('press-draw-accept')).toBeNull();
    expect(screen.queryByTestId('press-draw-decline')).toBeNull();
  });

  it('renders accept and decline response messages as non-clickable cards', () => {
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
    const acceptCard = screen.getByTestId('press-draw-card');
    expect(acceptCard).toHaveTextContent('England accepted the draw.');
    expect(acceptCard.tagName).toBe('DIV');

    rerender(
      <PressDrawCard
        message={msg({ sender: 'ENGLAND', draw_action: 'decline' })}
        viewer="ENGLAND"
      />,
    );
    const declineCard = screen.getByTestId('press-draw-card');
    expect(declineCard).toHaveTextContent('You declined the draw.');
    expect(declineCard.tagName).toBe('DIV');
  });

  it('renders superseded or mismatched draw proposals as non-clickable cards', () => {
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
    expect(screen.getByTestId('press-draw-card').tagName).toBe('DIV');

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
    expect(screen.getByTestId('press-draw-card').tagName).toBe('DIV');
  });
});
