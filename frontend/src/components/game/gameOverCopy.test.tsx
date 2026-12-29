// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { type GameOverCopyInput, gameOverCopy } from './gameOverCopy';

const body = (input: Partial<GameOverCopyInput>) => {
  const copy = gameOverCopy({
    winner: null,
    drawPowers: [],
    viewerPower: 'FRANCE',
    multiplayer: true,
    displayName: 'Ann',
    seasonYear: 'Fall 1907',
    winnerCenters: 9,
    endYear: 1907,
    ...input,
  });
  return {
    title: copy.title,
    text: render(copy.body).container.textContent,
  };
};

describe('gameOverCopy at the end year', () => {
  it('says the winner had the most centers, not that they reached the goal', () => {
    expect(body({ winner: 'FRANCE' })).toEqual({
      title: 'Victory!',
      text: 'The game reached its end year, 1907. You had the most, with 9 supply centers.',
    });
    expect(body({ winner: 'GERMANY' }).text).toBe(
      'The game reached its end year, 1907. Germany had the most, with 9 supply centers.',
    );
  });

  it('says a tie shares the draw, not that anyone agreed to it', () => {
    for (const viewerPower of ['FRANCE', 'ITALY', null] as const) {
      const { text } = body({ drawPowers: ['FRANCE', 'GERMANY'], viewerPower });
      expect(text).toBe(
        'The game reached its end year, 1907. France and Germany tied for the most supply centers and share the draw.',
      );
    }
  });

  it('explains a country with no player that held more', () => {
    expect(body({ winner: 'GERMANY', passedOver: true }).text).toMatch(
      /9 supply centers\. Countries with no player do not count\.$/,
    );
  });

  it('keeps the usual words when the game ended any other way', () => {
    expect(body({ winner: 'GERMANY', endYear: null }).text).toBe(
      'Germany reached 9 supply centers in Fall 1907.',
    );
  });
});
