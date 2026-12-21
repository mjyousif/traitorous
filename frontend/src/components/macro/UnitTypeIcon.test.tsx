// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ThemePieceContext } from '../pieces/themePieceContext';
import { UnitTypeIcon } from './UnitTypeIcon';

const body = (node: React.ReactNode) =>
  render(node)
    .container.querySelector('[data-piece-body]')
    ?.getAttribute('data-piece-body') ?? null;

describe('UnitTypeIcon', () => {
  it('draws a standard disc token in the Default theme', () => {
    expect(
      body(<UnitTypeIcon unitType="A" unitMark="letters" color="#123" />),
    ).toBeNull();
  });

  it("draws a theme's own marks on its piece", () => {
    expect(
      body(<UnitTypeIcon unitType="F" unitMark="bubble" color="#123" />),
    ).toBe('bubble');
  });

  it("puts the player's marks on the theme's piece while the theme is on, as the map does", () => {
    const { container } = render(
      <ThemePieceContext.Provider value="kriegsspiel">
        <UnitTypeIcon unitType="A" unitMark="letters" color="#123" />
      </ThemePieceContext.Provider>,
    );
    expect(container.querySelector('[data-piece-body="block"]')).not.toBeNull();
    expect(container.querySelector('text')?.textContent).toBe('A');
    expect(container.querySelector('svg')?.getAttribute('viewBox')).toBe(
      '-16 -16 32 32',
    );
  });
});
