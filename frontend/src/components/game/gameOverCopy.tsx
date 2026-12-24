import type React from 'react';
import { getPowerMeta } from '../../map/mapPackStore';
import type { Power } from '../../types/diplomacy';

export interface GameOverCopyInput {
  winner: Power | null;
  /** The powers sharing an agreed draw; empty for a solo win. */
  drawPowers: Power[];
  /** The viewer's own seat in a multiplayer match, else null. */
  viewerPower: Power | null;
  multiplayer: boolean;
  displayName: string;
  seasonYear: string;
  /** Supply centres the winner ended on. */
  winnerCenters: number;
}

export interface GameOverCopy {
  /** The viewer won outright or shares the draw. */
  isVictory: boolean;
  /** The viewer had a seat and is not among the victors. */
  isParticipantDefeat: boolean;
  badgeText: string;
  title: string;
  body: React.ReactNode;
  inspectLabel: string;
}

/** "France and Germany", "Austria, France and Germany". */
const names = (powers: Power[]) => {
  const all = powers.map((p) => getPowerMeta(p).shortName);
  return all.length > 1
    ? `${all.slice(0, -1).join(', ')} and ${all[all.length - 1]}`
    : all.join('');
};

/** What the Game Over modal says, for a solo win or a shared draw. */
export function gameOverCopy({
  winner,
  drawPowers,
  viewerPower,
  multiplayer,
  seasonYear,
  winnerCenters,
}: GameOverCopyInput): GameOverCopy {
  const isDraw = !winner && drawPowers.length > 0;
  const victors = winner ? [winner] : drawPowers;
  const isVictory =
    multiplayer && viewerPower !== null && victors.includes(viewerPower);
  const isParticipantDefeat =
    multiplayer && viewerPower !== null && !victors.includes(viewerPower);
  const inspectLabel = isParticipantDefeat ? 'Review Map' : 'Inspect Board';

  if (isDraw) {
    const shared = names(drawPowers);
    return {
      isVictory,
      isParticipantDefeat,
      inspectLabel,
      badgeText: `Draw · ${seasonYear}`,
      title: isVictory ? 'Draw' : `Draw: ${shared}`,
      body: isVictory ? (
        <>
          Shared draw between <strong>{shared}</strong> in {seasonYear}.
        </>
      ) : isParticipantDefeat && viewerPower ? (
        <>
          <strong>{shared}</strong> agreed to a draw in {seasonYear}.{' '}
          {getPowerMeta(viewerPower).shortName} was not included.
        </>
      ) : (
        <>
          Draw agreed between <strong>{shared}</strong> in {seasonYear}.
        </>
      ),
    };
  }

  const winnerName = winner ? getPowerMeta(winner).shortName : '';
  return {
    isVictory,
    isParticipantDefeat,
    inspectLabel,
    badgeText: `${winnerName} · ${seasonYear}`,
    title: isVictory
      ? 'Victory!'
      : isParticipantDefeat
        ? 'Defeat!'
        : `${winnerName} wins`,
    body: isVictory ? (
      <>
        You finished with <strong>{winnerCenters} supply centers</strong> in{' '}
        {seasonYear}.
      </>
    ) : (
      <>
        <strong>{winnerName}</strong> reached{' '}
        <strong>{winnerCenters} supply centers</strong> in {seasonYear}.
      </>
    ),
  };
}
