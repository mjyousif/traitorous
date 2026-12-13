// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameState, MultiplayerGameSummary } from '../../types/diplomacy';
import { ParticipantsAdminSection } from './ParticipantsAdminSection';

const authedFetch = vi.fn();
vi.mock('../../lib/api', async (orig) => {
  const actual = await orig<typeof import('../../lib/api')>();
  return {
    ...actual,
    apiFetch: (...args: unknown[]) => authedFetch(...args),
  };
});

const STATE = {
  game_id: 'mp_1',
  map_id: 'standard_1901',
  season: 'Spring',
  year: 1901,
  phase: 'Movement',
  units: [],
  orders: {},
  ownership: {},
  finalized_powers: [],
  surrendered_powers: [],
} as unknown as GameState;

const SUMMARY: MultiplayerGameSummary = {
  game_id: 'mp_1',
  name: 'Congress',
  status: 'active',
  season: 'Spring',
  year: 1901,
  phase: 'Movement',
  created_by: 'Alice',
  created_at: '2026-12-17T00:00:00Z',
  finalized_powers: [],
  is_sandbox: false,
  host_power: 'FRANCE',
  participants: {
    FRANCE: {
      user_id: 'u_host',
      display_name: 'Alice',
      power: 'FRANCE',
      joined_at: '2026-12-17T00:00:00Z',
    },
    RUSSIA: {
      user_id: 'u_bob',
      display_name: 'Bob',
      power: 'RUSSIA',
      joined_at: '2026-12-17T00:01:00Z',
    },
  },
};

function okJson(body: unknown): Response {
  return { ok: true, json: async () => body } as Response;
}

describe('ParticipantsAdminSection', () => {
  beforeEach(() => {
    authedFetch.mockReset();
  });

  it('kicks, bans, and unbans participants after confirmation', async () => {
    authedFetch
      .mockResolvedValueOnce(okJson({ bans: [] }))
      .mockResolvedValueOnce(
        okJson({
          state: STATE,
          summary: {
            ...SUMMARY,
            participants: { FRANCE: SUMMARY.participants.FRANCE },
          },
        }),
      )
      .mockResolvedValueOnce(
        okJson({
          state: STATE,
          summary: {
            ...SUMMARY,
            participants: { FRANCE: SUMMARY.participants.FRANCE },
          },
        }),
      )
      .mockResolvedValueOnce(
        okJson({
          bans: [
            {
              user_id: 'u_bob',
              display_name: 'Bob',
              reason: 'host_ban',
              banned_at: '2026-12-17T00:02:00Z',
            },
          ],
        }),
      )
      .mockResolvedValueOnce(okJson({ state: STATE, summary: SUMMARY }))
      .mockResolvedValueOnce(okJson({ bans: [] }));

    const onStateUpdated = vi.fn();
    const onSummaryUpdated = vi.fn();
    const onToast = vi.fn();
    const confirm = vi.fn(async () => true);
    const user = userEvent.setup();

    render(
      <ParticipantsAdminSection
        gameId="mp_1"
        summary={SUMMARY}
        onStateUpdated={onStateUpdated}
        onSummaryUpdated={onSummaryUpdated}
        onToast={onToast}
        onError={vi.fn()}
        confirm={confirm}
      />,
    );

    await waitFor(() =>
      expect(
        screen.getByTestId('admin-participant-RUSSIA'),
      ).toBeInTheDocument(),
    );
    expect(
      screen.queryByTestId('admin-participant-FRANCE'),
    ).not.toBeInTheDocument();

    await user.click(screen.getByTestId('admin-kick-RUSSIA'));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(authedFetch).toHaveBeenCalledWith('/games/mp_1/kick', {
      method: 'POST',
      json: { power: 'RUSSIA' },
    });

    await user.click(screen.getByTestId('admin-ban-RUSSIA'));
    expect(authedFetch).toHaveBeenCalledWith('/games/mp_1/ban', {
      method: 'POST',
      json: { power: 'RUSSIA' },
    });
    await waitFor(() =>
      expect(screen.getByTestId('banned-player-u_bob')).toBeInTheDocument(),
    );

    await user.click(screen.getByTestId('unban-player-u_bob'));
    expect(authedFetch).toHaveBeenCalledWith('/games/mp_1/unban', {
      method: 'POST',
      json: { target_user_id: 'u_bob' },
    });
    await waitFor(() =>
      expect(screen.queryByTestId('banned-player-u_bob')).toBeNull(),
    );
  });
});
