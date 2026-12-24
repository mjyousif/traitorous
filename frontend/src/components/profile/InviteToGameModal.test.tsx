// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { MultiplayerGameSummary } from '../../types/diplomacy';
import { InviteToGameModal } from './InviteToGameModal';

afterEach(cleanup);

function game(
  name: string,
  seated: number,
  extra: Partial<MultiplayerGameSummary>,
): MultiplayerGameSummary {
  return {
    game_id: name,
    name,
    status: 'active',
    season: 'Spring',
    year: 1901,
    participants: Object.fromEntries(
      Array.from({ length: seated }, (_, i) => [`P${i}`, {}]),
    ),
    ...extra,
  } as unknown as MultiplayerGameSummary;
}

function renderModal(myGames: MultiplayerGameSummary[]) {
  render(
    <InviteToGameModal
      isOpen
      targetDisplayName="Bob"
      myGames={myGames}
      onClose={() => {}}
      onHostNewGame={() => {}}
    />,
  );
}

describe('InviteToGameModal seats', () => {
  it('counts the seats of a five-country map', () => {
    const map = { map_id: 'ancient_greece', max_players: 5 };
    renderModal([game('Full Greece', 5, map), game('Open Greece', 4, map)]);
    expect(screen.queryByText('Full Greece')).toBeNull();
    expect(screen.getByText(/4\/5 seats/)).toBeTruthy();
  });

  it('leaves out inactive countries when a summary has no max_players', () => {
    const rules = {
      inactive_powers: ['ITALY', 'GERMANY'],
    } as MultiplayerGameSummary['rules'];
    renderModal([
      game('Full Europe', 5, { rules }),
      game('Open Europe', 3, { rules }),
    ]);
    expect(screen.queryByText('Full Europe')).toBeNull();
    expect(screen.getByText(/3\/5 seats/)).toBeTruthy();
  });
});
