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
  it('shows a compact summary without listing individual orders', () => {
    card();
    const el = screen.getByTestId('press-suggestion');
    expect(el).toHaveTextContent('France has sent you suggested orders.');
    expect(screen.queryByTestId('suggested-orders')).toBeNull();
    expect(screen.getByTestId('suggestion-show')).toHaveTextContent('View');
  });

  it('shows "You sent suggested orders." for the sender', () => {
    card({ viewer: 'FRANCE' });
    expect(screen.getByTestId('press-suggestion')).toHaveTextContent(
      'You sent suggested orders.',
    );
    expect(screen.getByTestId('suggestion-show')).toBeEnabled();
  });

  it('loads the suggestion as an editable draft for a seated player, and hides it again', async () => {
    const onShowMap = vi.fn();
    const { rerender } = card({ onShowMap });
    await userEvent.click(screen.getByTestId('suggestion-show'));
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
    expect(screen.getByTestId('suggestion-show')).toHaveTextContent('Hide');
    await userEvent.click(screen.getByTestId('suggestion-show'));
    expect(suggestionStore.getState().draft).toBeNull();
  });

  it('uses read-only view mode for spectators', async () => {
    card({ viewer: null });
    await userEvent.click(screen.getByTestId('suggestion-show'));
    expect(suggestionStore.getState().viewing).toBe(MESSAGE);
    expect(suggestionStore.getState().draft).toBeNull();
  });

  it('cannot be viewed while the board shows something else', () => {
    card({ boardFree: false });
    expect(screen.getByTestId('suggestion-show')).toBeDisabled();
  });

  it('offers no live View or Use orders once the turn has passed', () => {
    card({ turn: 'Fall 1901 Movement' });
    expect(screen.queryByTestId('suggestion-show')).toBeNull();
    expect(screen.queryByTestId('suggestion-use-orders')).toBeNull();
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
    await userEvent.click(screen.getByTestId('suggestion-show-past'));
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
    const button = screen.getByTestId('suggestion-show-past');
    expect(button).toHaveTextContent('Hide');
    await userEvent.click(button);
    expect(suggestionStore.getState().viewing).toBeNull();
  });

  it('cannot open a passed turn the turn selector does not hold', () => {
    card({
      turn: 'Fall 1901 Movement',
      pastTurns: { has: () => false, show: vi.fn() },
    });
    expect(screen.getByTestId('suggestion-show-past')).toBeDisabled();
  });

  it('shows Use orders when the viewer has orders in the suggestion and adopts only their orders', async () => {
    const adopt = vi.fn().mockResolvedValue(null);
    suggestionStore.setAdopter(adopt);
    suggestionStore.view(MESSAGE);
    card({ viewer: 'GERMANY', viewingId: 'm1' });

    await userEvent.click(screen.getByTestId('suggestion-use-orders'));
    expect(adopt).toHaveBeenCalledWith([MESSAGE.orders[0]]);
    expect(suggestionStore.getState().viewing).toBeNull();
  });

  it('shows an error when Use orders is rejected', async () => {
    suggestionStore.setAdopter(
      vi.fn().mockResolvedValue('Orders could not be applied.'),
    );
    card({ viewer: 'GERMANY' });

    await userEvent.click(screen.getByTestId('suggestion-use-orders'));
    expect(screen.getByTestId('suggestion-use-error')).toHaveTextContent(
      'Orders could not be applied.',
    );
  });

  it('hides Use orders for spectators or when no orders belong to the viewer', () => {
    const { rerender } = card({ viewer: null });
    expect(screen.queryByTestId('suggestion-use-orders')).toBeNull();

    rerender(
      <PressSuggestionCard
        message={MESSAGE}
        viewer="ITALY"
        provinces={{} as Record<string, ProvinceInfo>}
        unitsByProvince={{}}
        turn="Spring 1901 Movement"
        boardFree
        viewingId={null}
      />,
    );
    expect(screen.queryByTestId('suggestion-use-orders')).toBeNull();
  });
});
