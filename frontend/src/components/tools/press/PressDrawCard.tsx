import { Check, Handshake, X } from 'lucide-react';
import type React from 'react';
import type {
  DrawProposal,
  Power,
  PressMessage,
} from '../../../types/diplomacy';
import { powerShortName } from '../../../utils/powerHelpers';
import { PressCard, PressCardRow, pressCardStyles } from './PressCard';

export interface PressDrawContext {
  proposal: DrawProposal | null;
  busy?: boolean;
  /** True while the draw panel is open on screen. */
  viewing?: boolean;
  onView: () => void;
  onAccept: () => void;
  onDecline: () => void;
}

export interface PressDrawCardProps {
  message: PressMessage;
  viewer: Power | null;
  draw?: PressDrawContext;
  /** False when a newer draw proposal has superseded this message in the thread. */
  isLatestProposal?: boolean;
  /** 'feed' renders as a top-level event row (no outer chat bubble); 'nested' sits inside a message. */
  placement?: 'nested' | 'feed';
  timeLabel?: string;
  onShowMap?: () => void;
}

function drawSummaryContent(
  message: PressMessage,
  viewer: Power | null,
): React.ReactNode {
  const action = message.draw_action ?? 'propose';
  const isSelf = viewer !== null && message.sender === viewer;
  const actor = isSelf
    ? 'You'
    : message.sender
      ? powerShortName(message.sender)
      : 'Someone';
  if (action === 'accept') return <>{actor} accepted the draw.</>;
  if (action === 'decline') return <>{actor} declined the draw.</>;
  if (message.sender === null) return 'A draw was proposed.';
  return <>{actor} proposed a draw.</>;
}

function samePowerSet(
  a: readonly Power[] | undefined,
  b: readonly Power[] | undefined,
): boolean {
  if (!a || !b || a.length !== b.length) return false;
  const setA = new Set(a);
  return b.every((p) => setA.has(p));
}

export function matchesActiveProposal(
  message: PressMessage,
  proposal: DrawProposal | null | undefined,
): proposal is DrawProposal {
  if (!proposal) return false;
  if (message.draw_action && message.draw_action !== 'propose') return false;
  return (
    proposal.season === message.season &&
    proposal.year === message.year &&
    proposal.phase === message.phase &&
    proposal.proposer === message.sender &&
    samePowerSet(message.draw_powers, proposal.powers)
  );
}

/**
 * Blue-highlighted press notification card announcing a draw proposal or response in a private
 * thread. While active, the entire card is clickable to open the draw panel where players can
 * accept or decline.
 */
export const PressDrawCard: React.FC<PressDrawCardProps> = ({
  message,
  viewer,
  draw,
  isLatestProposal = true,
  placement = 'nested',
  timeLabel,
  onShowMap,
}) => {
  const action = message.draw_action ?? 'propose';
  const active =
    action === 'propose' &&
    isLatestProposal &&
    matchesActiveProposal(message, draw?.proposal);
  const Icon =
    action === 'accept' ? Check : action === 'decline' ? X : Handshake;
  const handleClick =
    active && draw
      ? () => {
          const wasViewing = Boolean(draw.viewing);
          draw.onView();
          if (!wasViewing) onShowMap?.();
        }
      : undefined;

  return (
    <PressCard
      placement={placement}
      tone="info"
      testId="press-draw-card"
      surface={placement === 'feed' ? 'telegram' : undefined}
      active={Boolean(handleClick && draw?.viewing)}
      title={handleClick ? 'View draw proposal' : undefined}
      onClick={handleClick}
    >
      <PressCardRow
        leading={
          <Icon
            size={13}
            className={pressCardStyles.cardIcon}
            data-action={action}
            aria-hidden="true"
          />
        }
        summary={drawSummaryContent(message, viewer)}
        sentAt={message.sent_at}
        timeLabel={timeLabel}
      />
    </PressCard>
  );
};
