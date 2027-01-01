import { describe, expect, it } from 'vitest';
import type { AppNotification } from '../types/notifications';
import { notificationText } from './notificationText';

const BASE: AppNotification = {
  id: 'n1',
  game_id: 'mp_1',
  kind: 'orders_due',
  turn: 'Fall 1901 Movement',
  game_name: 'Friday Night',
  power_name: 'French Republic',
  deadline: null,
  winner_name: null,
  created_at: '2026-12-15T10:00:00Z',
  read: false,
};

describe('notificationText', () => {
  it('names the orders due and the reader’s own power', () => {
    expect(notificationText(BASE)).toEqual({
      title: 'Friday Night: Fall 1901 orders due',
      detail: 'French Republic must act.',
    });
  });

  it('calls retreats and builds by name, with the deadline when the clock runs', () => {
    const now = new Date('2026-12-15T10:00:00Z');
    const text = notificationText(
      {
        ...BASE,
        turn: 'Fall 1901 Adjustments',
        deadline: now.getTime() / 1000 + 3600,
      },
      now,
    );
    expect(text.title).toBe('Friday Night: Fall 1901 builds due');
    expect(text.detail).toMatch(/^French Republic must act\. Due /);
    expect(
      notificationText({ ...BASE, turn: 'Spring 1902 Retreats' }).title,
    ).toBe('Friday Night: Spring 1902 retreats due');
  });

  it('says when the end year ended a match, and never calls its tie agreed', () => {
    const over = { ...BASE, kind: 'game_over', end_year: 1907 } as const;
    expect(
      notificationText({ ...over, winner_name: 'German Empire' }).detail,
    ).toBe('German Empire has won: the most centers at the end year, 1907.');
    const tie = notificationText({
      ...over,
      draw_powers: ['French Republic', 'German Empire'],
    });
    expect(tie.title).toBe('Friday Night: the game is over');
    expect(tie.detail).toContain('tied for the most centers');
  });

  it('says how a match ended', () => {
    expect(
      notificationText({
        ...BASE,
        kind: 'game_over',
        winner_name: 'German Empire',
      }),
    ).toEqual({
      title: 'Friday Night: the game is over',
      detail: 'German Empire has won in Fall 1901 Movement.',
    });
    expect(
      notificationText({
        ...BASE,
        kind: 'game_over',
        draw_powers: ['French Republic', 'German Empire'],
      }),
    ).toEqual({
      title: 'Friday Night: draw agreed',
      detail:
        'Agreed draw between French Republic and German Empire in Fall 1901 Movement.',
    });
    expect(
      notificationText({
        ...BASE,
        kind: 'game_over',
        draw_powers: ['French Republic', 'German Empire', 'Kingdom of Italy'],
      }).detail,
    ).toBe(
      'Agreed draw between French Republic, German Empire, and Kingdom of Italy in Fall 1901 Movement.',
    );
    expect(
      notificationText({ ...BASE, kind: 'game_over', game_name: '' }),
    ).toEqual({
      title: 'Your match: draw agreed',
      detail: 'The match ended in a draw in Fall 1901 Movement.',
    });
  });
});
