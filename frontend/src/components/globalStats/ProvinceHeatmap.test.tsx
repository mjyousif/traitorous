// @vitest-environment jsdom

import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { ProvinceHeatmap } from './ProvinceHeatmap';

const HEAT = [
  { province: 'BUR', bounces: 20, captures: 0, dislodgements: 1, games: 10 },
  { province: 'NTH', bounces: 5, captures: 0, dislodgements: 4, games: 4 },
];

const draw = () =>
  render(<ProvinceHeatmap heatmap={HEAT} games={40} minGames={3} />);

const fillOf = (id: string) =>
  (
    document.querySelector(
      `[data-testid="province-heatmap"] [data-province-id="${id}"]`,
    ) as SVGElement
  ).style.fill;

describe('ProvinceHeatmap', () => {
  it('colours land and sea by the measure, and leaves provinces without data grey', () => {
    draw();
    expect(fillOf('BUR')).toContain('var(--heat-high) 100%');
    expect(fillOf('NTH')).toContain('var(--heat-high) 25%');
    expect(fillOf('MUN')).toBe('var(--heat-none)');
  });

  it('switches what the map shows', async () => {
    draw();
    await userEvent.click(screen.getByTestId('heatmap-measure-dislodgements'));
    expect(fillOf('NTH')).toContain('var(--heat-high) 100%');
    expect(fillOf('BUR')).toContain('var(--heat-high) 25%');
  });

  it('reads out a province on hover and on tap, and says when it lacks data', () => {
    draw();
    const readout = screen.getByTestId('heatmap-readout');
    const bur = document.querySelector('[data-province-id="BUR"]')!;
    fireEvent.pointerEnter(bur, { pointerType: 'mouse' });
    expect(readout).toHaveTextContent(
      'Burgundy: 0.50 per game (20 bounces over 40 games)',
    );
    expect(bur).toHaveAttribute('data-active', 'true');
    fireEvent.pointerLeave(bur, { pointerType: 'mouse' });
    expect(readout).toHaveTextContent('Point at or tap a province');

    fireEvent.click(document.querySelector('[data-province-id="MUN"]')!);
    expect(readout).toHaveTextContent('Munich: not enough games yet.');
  });

  it('labels the legend from zero to the busiest rate', () => {
    draw();
    expect(screen.getByTestId('heatmap-legend')).toHaveTextContent(
      '0.00 per game0.50 per gameNone or fewer than 3 games',
    );
  });

  it('leaves provinces with zero events for the active measure grey', () => {
    render(
      <ProvinceHeatmap
        heatmap={[
          {
            province: 'TUN',
            bounces: 0,
            captures: 3,
            dislodgements: 0,
            games: 3,
          },
          {
            province: 'MUN',
            bounces: 0,
            captures: 3,
            dislodgements: 0,
            games: 3,
          },
        ]}
        games={3}
        minGames={3}
      />,
    );
    expect(fillOf('TUN')).toBe('var(--heat-none)');
    expect(fillOf('MUN')).toBe('var(--heat-none)');
    expect(screen.getByTestId('heatmap-legend')).toHaveTextContent(
      'No bounces yet.None or fewer than 3 games',
    );
    const tun = document.querySelector('[data-province-id="TUN"]')!;
    fireEvent.pointerEnter(tun, { pointerType: 'mouse' });
    expect(screen.getByTestId('heatmap-readout')).toHaveTextContent(
      'Tunis: 0.00 per game (0 bounces over 3 games)',
    );
  });
});
