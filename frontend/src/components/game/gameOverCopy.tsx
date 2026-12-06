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
  displayName,
  seasonYear,
  winnerCenters,
}: GameOverCopyInput): GameOverCopy {
  const isDraw = !winner && drawPowers.length > 0;
  const victors = winner ? [winner] : drawPowers;
  const isVictory =
    multiplayer && viewerPower !== null && victors.includes(viewerPower);
  const isParticipantDefeat =
    multiplayer && viewerPower !== null && !victors.includes(viewerPower);
  const inspectLabel = isParticipantDefeat
    ? 'Review Final Map & History'
    : 'Inspect Final Board';
  const when = seasonYear.toUpperCase();

  if (isDraw) {
    const shared = names(drawPowers);
    return {
      isVictory,
      isParticipantDefeat,
      inspectLabel,
      badgeText: isVictory
        ? `DRAW AGREED · ${when}`
        : `CAMPAIGN CONCLUDED · ${when}`,
      title: isVictory ? 'A Shared Peace Is Signed' : `Draw: ${shared}`,
      body: isVictory ? (
        <>
          Envoy <strong>{displayName}</strong>, the powers of{' '}
          <strong>{shared}</strong> have agreed to end the{' '}
          <strong>{seasonYear}</strong> campaign as a shared draw. Together you
          held the majority of Europe&apos;s supply centers.
        </>
      ) : isParticipantDefeat && viewerPower ? (
        <>
          Envoy <strong>{displayName}</strong>: <strong>{shared}</strong> have
          agreed to share a draw, bringing the <strong>{seasonYear}</strong>{' '}
          campaign to a close.{' '}
          <strong>{getPowerMeta(viewerPower).shortName}</strong> was not party
          to the truce.
        </>
      ) : (
        <>
          The campaign concluded in <strong>{seasonYear}</strong> with a draw
          agreed between <strong>{shared}</strong>, who together held most of
          the supply centers.
        </>
      ),
    };
  }

  const winnerName = winner ? getPowerMeta(winner).shortName : '';
  return {
    isVictory,
    isParticipantDefeat,
    inspectLabel,
    badgeText: isVictory
      ? `HEGEMONY ACHIEVED · ${when}`
      : `CAMPAIGN CONCLUDED · ${when}`,
    title: isVictory
      ? 'Continental Hegemony Secured'
      : isParticipantDefeat
        ? `The Chancellery Recognizes ${winnerName}`
        : `${winnerName} Claims Continental Hegemony`,
    body: isVictory ? (
      <>
        Congratulations, Envoy <strong>{displayName}</strong>. Under the banner
        of <strong>{winnerName}</strong>, your General Staff has secured{' '}
        <strong>{winnerCenters} supply centers</strong> and established
        undisputed dominion across the European theatre. The Chancellery records
        this campaign in your honor.
      </>
    ) : isParticipantDefeat && viewerPower ? (
      <>
        Envoy <strong>{displayName}</strong>, the instruments of peace have been
        signed. <strong>{winnerName}</strong> has secured{' '}
        <strong>{winnerCenters} supply centers</strong>, bringing the{' '}
        <strong>{seasonYear}</strong> campaign to a close. Though{' '}
        <strong>{getPowerMeta(viewerPower).shortName}</strong> did not claim
        continental hegemony, your dispatches and maneuvers are preserved in the
        Chancellery archives.
      </>
    ) : (
      <>
        The campaign has concluded in <strong>{seasonYear}</strong>.{' '}
        <strong>{winnerName}</strong> has secured{' '}
        <strong>{winnerCenters} supply centers</strong>, achieving the majority
        threshold required for victory.
      </>
    ),
  };
}
