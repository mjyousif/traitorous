// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { suggestionStore } from '../../../lib/suggestionStore';
import type {
  Order,
  Power,
  PressMessage,
  ProvinceInfo,
} from '../../../types/diplomacy';
import {
  PressSuggestionCard,
  type PressSuggestionCardProps,
} from './PressSuggestionCard';

const move = (
  unit_id: string,
  power: Power,
  origin: string,
  target: string,
): Order => ({
  unit_id,
  power,
  unit_type: 'A',
  origin,
  order_type: 'MOVE',
  target,
  via_convoy: false,
  is_explicit: true,
});
const MESSAGE: PressMessage = {
  id: 'm1',
  seq: 1,
  sender: 'FRANCE',
  anonymous: false,
  recipients: ['GERMANY'],
  body: '',
  sent_at: '2026-11-14T00:00:00Z',
  season: 'Spring',
  year: 1901,
  phase: 'Movement',
  orders: [
    move('GER_A_MUN', 'GERMANY', 'MUN', 'BUR'),
    move('FRA_A_PAR', 'FRANCE', 'PAR', 'PIC'),
  ],
};
const card = (extra: Partial<PressSuggestionCardProps> = {}) =>
  render(
    <PressSuggestionCard
      message={MESSAGE}
      viewer="GERMANY"
      provinces={{} as Record<string, ProvinceInfo>}
      unitsByProvince={{}}
      turn="Spring 1901 Movement"
      boardFree
      viewingId={null}
      {...extra}
    />,
  );

beforeEach(() => suggestionStore.reset());

describe('PressSuggestionCard', () => {
  it('shows a compact clickable summary without listing individual orders', () => {
    card();
    const el = screen.getByTestId('press-suggestion');
    expect(el).toHaveTextContent('France has sent you suggested orders.');
    expect(el.tagName).toBe('BUTTON');
    expect(el.getAttribute('data-clickable')).toBe('true');
    expect(screen.queryByTestId('suggested-orders')).toBeNull();
    expect(screen.queryByTestId('suggestion-show')).toBeNull();
  });

  it('shows "You sent suggested orders." for the sender', () => {
    card({ viewer: 'FRANCE' });
    const el = screen.getByTestId('press-suggestion');
    expect(el).toHaveTextContent('You sent suggested orders.');
    expect(el).not.toHaveAttribute('data-anonymous');
    expect(el).toBeEnabled();
  });

  it('notes anonymity for the sender and marks the card anonymous', () => {
    card({ viewer: 'FRANCE', message: { ...MESSAGE, anonymous: true } });
    const el = screen.getByTestId('press-suggestion');
    expect(el).toHaveTextContent('You sent suggested orders anonymously.');
    expect(el).toHaveAttribute('data-anonymous', 'true');
  });

  it('loads the suggestion as an editable draft for a seated player, and hides it again', async () => {
    const onShowMap = vi.fn();
    const { rerender } = card({ onShowMap });
    await userEvent.click(screen.getByTestId('press-suggestion'));
    expect(suggestionStore.getState().draft).toEqual({
      members: ['FRANCE'],
      turn: 'Spring 1901 Movement',
      sourceMessageId: 'm1',
      sourceSender: 'FRANCE',
      initialOrders: {
        GER_A_MUN: MESSAGE.orders[0],
        FRA_A_PAR: MESSAGE.orders[1],
      },
      orders: {
        GER_A_MUN: MESSAGE.orders[0],
        FRA_A_PAR: MESSAGE.orders[1],
      },
    });
    expect(onShowMap).toHaveBeenCalled();

    rerender(
      <PressSuggestionCard
        message={MESSAGE}
        viewer="GERMANY"
        provinces={{} as Record<string, ProvinceInfo>}
        unitsByProvince={{}}
        turn="Spring 1901 Movement"
        boardFree
        viewingId="m1"
      />,
    );
    const active = screen.getByTestId('press-suggestion');
    expect(active.getAttribute('aria-pressed')).toBe('true');
    await userEvent.click(active);
    expect(suggestionStore.getState().draft).toBeNull();
  });

  it('uses read-only view mode for spectators', async () => {
    card({ viewer: null });
    await userEvent.click(screen.getByTestId('press-suggestion'));
    expect(suggestionStore.getState().viewing).toBe(MESSAGE);
    expect(suggestionStore.getState().draft).toBeNull();
  });

  it('uses read-only view mode for incoming anonymous public suggestions', async () => {
    const anonPublic = {
      ...MESSAGE,
      sender: null,
      anonymous: true,
      recipients: [],
    };
    card({ message: anonPublic, viewer: 'GERMANY' });
    await userEvent.click(screen.getByTestId('press-suggestion'));
    expect(suggestionStore.getState().viewing).toBe(anonPublic);
    expect(suggestionStore.getState().draft).toBeNull();
  });

  it('cannot be viewed while the board shows something else', () => {
    card({ boardFree: false });
    expect(screen.getByTestId('press-suggestion').tagName).toBe('DIV');
  });

  it('offers no live click or Use orders once the turn has passed', () => {
    card({ turn: 'Fall 1901 Movement' });
    expect(screen.queryByTestId('suggestion-show')).toBeNull();
    expect(screen.queryByTestId('suggestion-use-orders')).toBeNull();
    expect(screen.getByTestId('press-suggestion').tagName).toBe('DIV');
    expect(screen.getByTestId('suggestion-stale')).toHaveTextContent(
      'Spring 1901',
    );
  });

  it('opens a passed suggestion on its own turn (#668)', async () => {
    const show = vi.fn();
    const onShowMap = vi.fn();
    card({
      turn: 'Fall 1901 Movement',
      pastTurns: { has: () => true, show },
      onShowMap,
    });
    await userEvent.click(screen.getByTestId('press-suggestion'));
    expect(show).toHaveBeenCalledWith(MESSAGE);
    expect(suggestionStore.getState().viewing).toBe(MESSAGE);
    expect(onShowMap).toHaveBeenCalled();
  });

  it('hides a passed suggestion that is on the map', async () => {
    suggestionStore.view(MESSAGE);
    card({
      turn: 'Fall 1901 Movement',
      viewingId: 'm1',
      pastTurns: { has: () => true, show: vi.fn() },
    });
    const el = screen.getByTestId('press-suggestion');
    expect(el.getAttribute('aria-pressed')).toBe('true');
    await userEvent.click(el);
    expect(suggestionStore.getState().viewing).toBeNull();
  });

  it('cannot open a passed turn the turn selector does not hold', () => {
    card({
      turn: 'Fall 1901 Movement',
      pastTurns: { has: () => false, show: vi.fn() },
    });
    expect(screen.getByTestId('press-suggestion')).toBeDisabled();
  });

  it('renders declined suggested orders as a non-clickable card', () => {
    const { rerender } = render(
      <PressSuggestionCard
        message={{ ...MESSAGE, orders: [], suggestion_action: 'decline' }}
        viewer="GERMANY"
        provinces={{} as Record<string, ProvinceInfo>}
        unitsByProvince={{}}
        turn="Spring 1901 Movement"
        boardFree
        viewingId={null}
      />,
    );
    const el = screen.getByTestId('press-suggestion');
    expect(el.tagName).toBe('DIV');
    expect(el).toHaveTextContent('France declined your suggestion.');

    rerender(
      <PressSuggestionCard
        message={{ ...MESSAGE, orders: [], suggestion_action: 'decline' }}
        viewer="FRANCE"
        provinces={{} as Record<string, ProvinceInfo>}
        unitsByProvince={{}}
        turn="Spring 1901 Movement"
        boardFree
        viewingId={null}
      />,
    );
    expect(screen.getByTestId('press-suggestion')).toHaveTextContent(
      'You declined the suggestion.',
    );
  });
});
