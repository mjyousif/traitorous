// @vitest-environment jsdom

import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { getAllPowers } from '../../map/mapPackStore';
import type {
  CampaignAward,
  CampaignStatsResponse,
  Power,
  PowerStats,
  SCTimelinePoint,
} from '../../types/diplomacy';
import { CampaignAwardsRow } from './CampaignAwardsRow';
import { DiplomaticSupportMatrix } from './DiplomaticSupportMatrix';
import { OpeningsHotSpots } from './OpeningsHotSpots';
import { StatsOverviewTable } from './StatsOverviewTable';
import {
  pickTimelineLabelIndices,
  SupplyCenterTimelineChart,
} from './SupplyCenterTimelineChart';

// Plot width in the chart's viewBox units (640 wide, 36 left and 18 right padding).
const PLOT_WIDTH = 640 - 36 - 18;
// Half the widest x-axis label of each kind, in viewBox units (measured with Inter at 10 units).
const STEP_LABEL_HALF_WIDTH = 13;
const END_LABEL_HALF_WIDTH = 18.5;

function makeTimeline(count: number): SCTimelinePoint[] {
  const counts = Object.fromEntries(
    getAllPowers().map((p) => [p, 3]),
  ) as Record<Power, number>;
  return Array.from({ length: count }, (_, i) => {
    const season = i % 2 === 0 ? 'Spring' : 'Fall';
    const year = 1901 + Math.floor(i / 2);
    return { label: `${season} ${year}`, season, year, counts };
  });
}

function makePowerStats(
  power: Power,
  overrides: Partial<PowerStats> = {},
): PowerStats {
  return {
    power,
    player_name: null,
    is_eliminated: false,
    is_surrendered: false,
    current_scs: 3,
    peak_scs: 4,
    scs_captured: 1,
    scs_lost: 0,
    units_built: 1,
    armies_built: 1,
    fleets_built: 0,
    units_disbanded: 0,
    units_destroyed: 0,
    enemies_dislodged: 0,
    builds_waived: 0,
    foreign_supports_given: 0,
    foreign_supports_effective: 0,
    foreign_supports_received: 0,
    foreign_convoys: 0,
    convoys_executed: 0,
    supports_cut: 0,
    moves_succeeded: 2,
    moves_bounced: 1,
    move_success_rate: 66.7,
    self_bounces: 0,
    press_messages_sent: 0,
    ...overrides,
  };
}

function makeStats(): CampaignStatsResponse {
  const powers = {} as Record<Power, PowerStats>;
  const supportMatrix = {} as Record<Power, Record<Power, number>>;
  const attackMatrix = {} as Record<Power, Record<Power, number>>;

  for (const p of getAllPowers()) {
    powers[p] = makePowerStats(p);
    supportMatrix[p] = Object.fromEntries(
      getAllPowers().map((q) => [q, 0]),
    ) as Record<Power, number>;
    attackMatrix[p] = Object.fromEntries(
      getAllPowers().map((q) => [q, 0]),
    ) as Record<Power, number>;
  }

  powers.FRANCE = makePowerStats('FRANCE', {
    player_name: 'Alice',
    current_scs: 18,
    peak_scs: 18,
    enemies_dislodged: 6,
    units_built: 4,
    armies_built: 3,
    fleets_built: 1,
    convoys_executed: 2,
  });
  powers.ENGLAND = makePowerStats('ENGLAND', {
    player_name: 'Bob',
    current_scs: 5,
    peak_scs: 7,
    foreign_supports_given: 4,
    foreign_supports_effective: 3,
    convoys_executed: 3,
    foreign_convoys: 2,
  });
  powers.GERMANY = makePowerStats('GERMANY', {
    current_scs: 0,
    peak_scs: 5,
    is_eliminated: true,
    units_destroyed: 4,
    units_disbanded: 2,
    foreign_supports_received: 4,
  });

  supportMatrix.ENGLAND.FRANCE = 4;
  attackMatrix.FRANCE.GERMANY = 5;

  const awards: CampaignAward[] = [
    {
      id: 'kingmaker',
      title: 'Kingmaker',
      subtitle: 'Most Foreign Supports Given',
      power: 'ENGLAND',
      value: '4 supports',
      count: 4,
    },
    {
      id: 'iron_chancellor',
      title: 'Iron Chancellor',
      subtitle: 'Most Enemy Units Dislodged',
      power: 'FRANCE',
      value: '6 dislodged',
      count: 6,
    },
    {
      id: 'silver_tongue',
      title: 'Silver Tongue',
      subtitle: 'Most Press Messages Sent',
      power: 'GERMANY',
      value: '14 messages',
      count: 14,
    },
  ];

  return {
    game_id: 'mp_stats_test',
    turns_resolved: 12,
    powers,
    sc_timeline: [
      {
        label: 'Spring 1901',
        season: 'Spring',
        year: 1901,
        counts: {
          FRANCE: 3,
          ENGLAND: 3,
          GERMANY: 3,
          ITALY: 3,
          AUSTRIA: 3,
          RUSSIA: 4,
          TURKEY: 3,
        },
      },
      {
        label: 'Fall 1906',
        season: 'Fall',
        year: 1906,
        counts: {
          FRANCE: 18,
          ENGLAND: 5,
          GERMANY: 0,
          ITALY: 3,
          AUSTRIA: 3,
          RUSSIA: 2,
          TURKEY: 3,
        },
      },
    ],
    support_matrix: supportMatrix,
    attack_matrix: attackMatrix,
    awards,
  };
}

describe('CampaignStats components', () => {
  it('renders CampaignAwardsRow cards with power flags and metrics', () => {
    const stats = makeStats();
    render(<CampaignAwardsRow awards={stats.awards} />);

    expect(screen.getByTestId('campaign-awards-row')).toBeVisible();
    expect(screen.getByTestId('campaign-award-kingmaker')).toHaveTextContent(
      'England',
    );
    expect(screen.getByTestId('campaign-award-kingmaker')).toHaveTextContent(
      '4 supports',
    );
    expect(
      screen.getByTestId('campaign-award-iron_chancellor'),
    ).toHaveTextContent('France');
  });

  it('sorts StatsOverviewTable rows when clicking column headers', async () => {
    const user = userEvent.setup();
    const stats = makeStats();
    render(<StatsOverviewTable powers={stats.powers} winner="FRANCE" />);

    const getRowPowers = () =>
      screen
        .getAllByTestId(/^stats-row-/)
        .map((row) => row.getAttribute('data-testid'));

    // Default sort is current_scs descending -> France (18) first, Germany (0) last.
    expect(getRowPowers()[0]).toBe('stats-row-france');
    expect(getRowPowers()[6]).toBe('stats-row-germany');
    expect(screen.getByTestId('stats-row-france')).toHaveAttribute(
      'data-winner',
      'true',
    );
    expect(screen.getByTestId('stats-row-germany')).toHaveAttribute(
      'data-eliminated',
      'true',
    );

    // Sort by foreign_supports_given descending -> England (4) first.
    await user.click(screen.getByTestId('sort-col-foreign_supports_given'));
    expect(getRowPowers()[0]).toBe('stats-row-england');

    // Toggle same column ascending -> England (4) moves to the bottom.
    await user.click(screen.getByTestId('sort-col-foreign_supports_given'));
    expect(getRowPowers()[6]).toBe('stats-row-england');
  });

  it('renders SupplyCenterTimelineChart polylines and allows isolating a power', async () => {
    const user = userEvent.setup();
    const stats = makeStats();
    render(
      <SupplyCenterTimelineChart
        timeline={stats.sc_timeline}
        winner="FRANCE"
      />,
    );

    const chart = screen.getByTestId('sc-timeline-chart');
    expect(chart).toBeVisible();
    expect(
      within(chart).getByText('Click a power below to isolate its trajectory'),
    ).toBeVisible();

    const franceSeries = screen.getByTestId('timeline-series-france');
    const englandSeries = screen.getByTestId('timeline-series-england');
    expect(franceSeries.querySelector('polyline')).not.toBeNull();
    expect(englandSeries).toHaveAttribute('opacity', '1');

    await user.click(screen.getByRole('button', { name: /France/i }));
    expect(franceSeries).toHaveAttribute('opacity', '1');
    expect(englandSeries).toHaveAttribute('opacity', '0.18');
  });

  it('draws no x-axis label on top of the last label with 26 checkpoints', () => {
    render(<SupplyCenterTimelineChart timeline={makeTimeline(26)} />);
    const chart = screen.getByTestId('sc-timeline-chart');
    const xLabels = Array.from(chart.querySelectorAll('text')).filter(
      (t) => t.getAttribute('y') === '222',
    );

    expect(xLabels.map((t) => t.textContent)).toEqual([
      'Spring 1901',
      'Spring 1903',
      'Spring 1905',
      'Spring 1907',
      'Spring 1909',
      'Spring 1911',
      'Fall 1913',
    ]);
    const xs = xLabels.map((t) => Number(t.getAttribute('x')));
    expect(xs[xs.length - 1] - xs[xs.length - 2]).toBeGreaterThanOrEqual(
      STEP_LABEL_HALF_WIDTH + END_LABEL_HALF_WIDTH,
    );
  });

  it('keeps the last label and clears every neighbouring pair for 1 to 100 checkpoints', () => {
    for (let count = 1; count <= 100; count++) {
      const indices = pickTimelineLabelIndices(count, PLOT_WIDTH);
      expect(indices[0]).toBe(0);
      expect(indices[indices.length - 1]).toBe(count - 1);

      const spacing = count > 1 ? PLOT_WIDTH / (count - 1) : 0;
      for (let k = 1; k < indices.length; k++) {
        const isLast = k === indices.length - 1;
        const needed =
          STEP_LABEL_HALF_WIDTH +
          (isLast ? END_LABEL_HALF_WIDTH : STEP_LABEL_HALF_WIDTH);
        const gap = (indices[k] - indices[k - 1]) * spacing;
        if (gap < needed) {
          throw new Error(
            `count ${count}: labels ${indices[k - 1]} and ${indices[k]} are ${gap} apart, need ${needed}`,
          );
        }
      }
    }
  });

  it('draws every label for short games with room to clear', () => {
    for (let count = 1; count <= 7; count++) {
      const all = Array.from({ length: count }, (_, i) => i);
      expect(pickTimelineLabelIndices(count, PLOT_WIDTH)).toEqual(all);
    }
  });

  it('toggles DiplomaticSupportMatrix between Support Ledger and Conflict Ledger', async () => {
    const user = userEvent.setup();
    const stats = makeStats();
    render(
      <DiplomaticSupportMatrix
        powers={stats.powers}
        supportMatrix={stats.support_matrix}
        attackMatrix={stats.attack_matrix}
      />,
    );

    expect(screen.getByTestId('matrix-cell-england-france')).toHaveTextContent(
      '4',
    );
    expect(screen.getByTestId('matrix-cell-france-germany')).toHaveTextContent(
      '0',
    );

    await user.click(screen.getByTestId('matrix-mode-attack'));
    expect(screen.getByTestId('matrix-cell-france-germany')).toHaveTextContent(
      '5',
    );
    expect(screen.getByTestId('matrix-cell-england-france')).toHaveTextContent(
      '0',
    );
  });

  it("shows each power's opening, marks off-book and unplayed turns, and lists hot provinces", () => {
    render(
      <OpeningsHotSpots
        openings={{
          ENGLAND: {
            orders: ['A LVP - YOR', 'F EDI - NWG', 'F LON - NTH'],
            names: ['Northern Opening, Yorkshire Variation'],
          },
          FRANCE: { orders: ['A MAR H', 'A PAR H', 'F BRE H'], names: [] },
          ITALY: { orders: [], names: [] },
        }}
        hotProvinces={[
          { province: 'GAL', bounces: 3, captures: 0, dislodgements: 1 },
        ]}
      />,
    );

    const england = screen.getByTestId('opening-row-england');
    expect(
      within(england).getByText('Northern Opening, Yorkshire Variation'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId('opening-row-france')).getByText('Off-book'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId('opening-row-italy')).getByText(
        'No orders given',
      ),
    ).toBeInTheDocument();
    const gal = screen.getByTestId('hot-province-gal');
    expect(within(gal).getByText('3')).toBeInTheDocument();
  });

  it('explains a ledger with no first turn and no fought-over provinces', () => {
    render(<OpeningsHotSpots />);
    expect(
      screen.getByText('No first-turn orders on record.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('No province has been fought over yet.'),
    ).toBeInTheDocument();
  });
});
