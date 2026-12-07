import { Check, Handshake, X } from 'lucide-react';
import type React from 'react';
import type {
  DrawProposal,
  Power,
  PressMessage,
} from '../../../types/diplomacy';
import { powerShortName } from '../../../utils/powerHelpers';
import { Button } from '../../ui/Button';
import styles from './PressDrawCard.module.css';

export interface PressDrawContext {
  proposal: DrawProposal | null;
  busy?: boolean;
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
  onShowMap?: () => void;
}

function drawSummaryText(message: PressMessage, viewer: Power | null): string {
  const action = message.draw_action ?? 'propose';
  const isSelf = viewer !== null && message.sender === viewer;
  const actor = isSelf
    ? 'You'
    : message.sender
      ? powerShortName(message.sender)
      : 'Someone';
  if (action === 'accept') return `${actor} accepted the draw.`;
  if (action === 'decline') return `${actor} declined the draw.`;
  if (message.sender === null) return 'A draw was proposed.';
  return `${actor} proposed a draw.`;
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
 * thread, with View, Accept, and Decline actions for receiving powers while active.
 */
export const PressDrawCard: React.FC<PressDrawCardProps> = ({
  message,
  viewer,
  draw,
  isLatestProposal = true,
  onShowMap,
}) => {
  const action = message.draw_action ?? 'propose';
  const active =
    action === 'propose' &&
    isLatestProposal &&
    matchesActiveProposal(message, draw?.proposal);
  const isMember = Boolean(
    active && viewer && draw?.proposal?.powers.includes(viewer),
  );
  const isReceiver = Boolean(isMember && viewer && message.sender !== viewer);
  const hasAccepted = Boolean(
    active && viewer && draw?.proposal?.accepted.includes(viewer),
  );
  const Icon =
    action === 'accept' ? Check : action === 'decline' ? X : Handshake;

  return (
    <div className={styles.card} data-testid="press-draw-card">
      <div className={styles.cardRow}>
        <Icon
          size={13}
          className={styles.cardIcon}
          data-action={action}
          aria-hidden="true"
        />
        <span className={styles.cardSummary}>
          {drawSummaryText(message, viewer)}
        </span>
      </div>
      {active && draw && (
        <div className={styles.cardActions}>
          <Button
            variant="ghost"
            className={styles.cardBtn}
            data-testid="press-draw-view"
            onClick={() => {
              draw.onView();
              onShowMap?.();
            }}
          >
            View
          </Button>
          {isReceiver && !hasAccepted && (
            <Button
              variant="ghost"
              className={styles.cardBtn}
              data-accept="true"
              data-testid="press-draw-accept"
              disabled={draw.busy}
              onClick={draw.onAccept}
            >
              Accept
            </Button>
          )}
          {isReceiver && (
            <Button
              variant="ghost"
              className={styles.cardBtn}
              data-decline="true"
              data-testid="press-draw-decline"
              disabled={draw.busy}
              onClick={draw.onDecline}
            >
              Decline
            </Button>
          )}
        </div>
      )}
    </div>
  );
};
