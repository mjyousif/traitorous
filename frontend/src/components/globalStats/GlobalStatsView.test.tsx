// @vitest-environment jsdom

import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GlobalStatsResponse } from '../../types/globalStats';
import { AlliancesMatrix } from './AlliancesMatrix';
import { CommonMovesPanel } from './CommonMovesPanel';
import { CountryResultsTable } from './CountryResultsTable';
import { GlobalStatsView } from './GlobalStatsView';
import { HotSpotsPanel } from './HotSpotsPanel';
import { OpeningsPanel } from './OpeningsPanel';

vi.mock('../../lib/supabase', () => ({
  authedFetch: (...args: Parameters<typeof fetch>) => fetch(...args),
}));

function page(
  overrides: Partial<GlobalStatsResponse> = {},
): GlobalStatsResponse {
  return {
    map_id: 'europe_1901',
    games: 4,
    min_games: 3,
    totals: {
      games: 4,
      avg_phases: 30,
      avg_movement_turns: 14.5,
      avg_years: 7.25,
      orders: 1234,
    },
    countries: [
      {
        power: 'ENGLAND',
        games: 4,
        win_rate: 0.25,
        survival_rate: 0.75,
        elimination_rate: 0.25,
        surrender_rate: 0,
        avg_final_scs: 6.5,
        avg_peak_scs: 8,
        avg_scs_captured: 4,
        avg_game_years: 7.25,
        avg_eliminated_year: 1906,
      },
      {
        power: 'FRANCE',
        games: 4,
        win_rate: 0.5,
        survival_rate: 1,
        elimination_rate: 0,
        surrender_rate: 0,
        avg_final_scs: 11,
        avg_peak_scs: 13,
        avg_scs_captured: 7,
        avg_game_years: 7.25,
        avg_eliminated_year: null,
      },
    ],
    common_moves: [
      {
        power: 'FRANCE',
        season: 'S',
        moves: [{ order: 'A PAR - BUR', count: 4, games: 4 }],
      },
      {
        power: 'FRANCE',
        season: 'F',
        moves: [{ order: 'A BUR - MUN', count: 3, games: 3 }],
      },
    ],
    hot_spots: {
      bounces: [{ province: 'BUR', count: 9, games: 4 }],
      captures: [],
      dislodgements: [{ province: 'GAL', count: 3, games: 3 }],
    },
    heatmap: [
      { province: 'BUR', bounces: 9, captures: 0, dislodgements: 0, games: 4 },
      { province: 'GAL', bounces: 0, captures: 0, dislodgements: 3, games: 3 },
    ],
    alliances: {
      supports: [
        {
          from_power: 'FRANCE',
          to_power: 'ENGLAND',
          count: 6,
          games: 3,
          per_game: 1.5,
        },
      ],
      attacks: [
        {
          from_power: 'GERMANY',
          to_power: 'FRANCE',
          count: 8,
          games: 4,
          per_game: 2,
        },
      ],
    },
    openings: null,
    openings_progress: { games_logged: 4, games_needed: 300 },
    ...overrides,
  };
}

function mockFetch(response: {
  ok?: boolean;
  status?: number;
  body?: unknown;
}) {
  const fn = vi.fn().mockResolvedValue({
    ok: response.ok ?? true,
    status: response.status ?? 200,
    json: async () => response.body,
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('GlobalStatsView', () => {
  it('loads the default map and shows every section', async () => {
    const fetchFn = mockFetch({ body: page() });
    render(<GlobalStatsView onBackToLobby={vi.fn()} />);

    expect(screen.getByTestId('global-stats-loading')).toBeInTheDocument();
    expect(await screen.findByTestId('global-stats-totals')).toHaveTextContent(
      '1,234',
    );
    expect(String(fetchFn.mock.calls[0][0])).toContain(
      '/stats/global?map_id=europe_1901',
    );
    for (const id of [
      'global-stats-countries',
      'global-stats-moves',
      'global-stats-hot-spots',
      'global-stats-alliances',
      'global-stats-openings',
    ]) {
      expect(screen.getByTestId(id)).toBeInTheDocument();
    }
  });

  it('shows the empty state before any game has finished', async () => {
    mockFetch({ body: page({ games: 0, totals: null, countries: [] }) });
    render(<GlobalStatsView onBackToLobby={vi.fn()} />);
    expect(await screen.findByTestId('global-stats-empty')).toBeInTheDocument();
  });

  it('explains the three-game floor while too few games are logged', async () => {
    mockFetch({ body: page({ games: 2, totals: null, countries: [] }) });
    render(<GlobalStatsView onBackToLobby={vi.fn()} />);
    expect(await screen.findByTestId('global-stats-too-few')).toHaveTextContent(
      /3 games have finished \(\s*2 so far\)/,
    );
  });

  it('offers a retry when the server cannot answer', async () => {
    const fetchFn = mockFetch({ ok: false, status: 503 });
    render(<GlobalStatsView onBackToLobby={vi.fn()} />);
    expect(await screen.findByTestId('global-stats-error')).toHaveTextContent(
      /unavailable right now/,
    );

    fetchFn.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => page(),
    });
    await userEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(
      await screen.findByTestId('global-stats-totals'),
    ).toBeInTheDocument();
  });

  it('renders inside the shared lobby page shell without a back button', () => {
    mockFetch({ body: page() });
    render(<GlobalStatsView onBackToLobby={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'Stats' })).toBeInTheDocument();
    expect(screen.queryByTestId('stats-back-lobby-btn')).toBeNull();
  });
});

describe('Statistics panels', () => {
  it('ranks countries by win rate', () => {
    render(<CountryResultsTable rows={page().countries} />);
    const rows = within(screen.getByTestId('global-stats-countries'))
      .getAllByRole('row')
      .slice(1);
    expect(rows[0]).toHaveAttribute('data-testid', 'global-country-france');
    expect(rows[0]).toHaveTextContent('50%');
    expect(rows[1]).toHaveTextContent('25%');
  });

  it('lists common moves per country and season', () => {
    render(<CommonMovesPanel groups={page().common_moves} />);
    const france = screen.getByTestId('global-moves-france');
    expect(france).toHaveTextContent('Spring');
    expect(france).toHaveTextContent('A PAR - BUR');
    expect(france).toHaveTextContent('Fall');
    expect(france).toHaveTextContent('A BUR - MUN');
  });

  it('lists hot spots and says when a list is empty', () => {
    render(
      <HotSpotsPanel
        hotSpots={page().hot_spots}
        heatmap={[]}
        games={4}
        minGames={3}
      />,
    );
    expect(screen.getByTestId('global-hot-bounces')).toHaveTextContent('9');
    expect(screen.getByTestId('global-hot-captures')).toHaveTextContent(
      'None yet.',
    );
  });

  it('switches the matrix between alliances and rivalries', async () => {
    render(<AlliancesMatrix alliances={page().alliances} />);
    expect(
      screen.getByTestId('global-matrix-france-england'),
    ).toHaveTextContent('1.5');
    expect(
      screen.getByTestId('global-matrix-germany-france'),
    ).toHaveTextContent('–');
    await userEvent.click(screen.getByTestId('global-matrix-attacks'));
    expect(
      screen.getByTestId('global-matrix-germany-france'),
    ).toHaveTextContent('2');
  });

  it('keeps openings locked until the gate, then names them', () => {
    const { rerender } = render(
      <OpeningsPanel
        openings={null}
        progress={{ games_logged: 42, games_needed: 300 }}
      />,
    );
    expect(screen.getByTestId('global-openings-locked')).toHaveTextContent(
      /Openings unlock at 300 finished games \(\s*42 so far\)/,
    );

    rerender(
      <OpeningsPanel
        openings={[
          {
            power: 'ITALY',
            orders: ['A ROM - APU', 'A VEN H', 'F NAP - ION'],
            names: ['Lepanto', 'Key Lepanto'],
            games: 40,
            play_rate: 0.4,
            win_rate: 0.1,
            avg_final_scs: 6,
          },
        ]}
        progress={{ games_logged: 300, games_needed: 300 }}
      />,
    );
    expect(screen.queryByTestId('global-openings-locked')).toBeNull();
    expect(screen.getByTestId('global-stats-openings')).toHaveTextContent(
      'Lepanto / Key Lepanto',
    );
  });
});
