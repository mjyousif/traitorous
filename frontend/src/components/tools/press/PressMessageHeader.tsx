import { VenetianMask } from 'lucide-react';
import type React from 'react';
import type { Power, PressMessage } from '../../../types/diplomacy';
import { powerShortName } from '../../../utils/powerHelpers';
import { PowerFlag } from '../../ui/PowerFlag';
import styles from '../PressSection.module.css';

export function formatReplyLabel(
  repliedTo: PressMessage | undefined,
  repliedToMine: boolean,
  isDrawReply: boolean,
  isSuggestionDecline = false,
  isSelfUpdate = false,
): string {
  if (isSuggestionDecline) {
    return 'In response to suggested orders';
  }
  if (isSelfUpdate) {
    if (!repliedTo || repliedTo.sender === null) {
      return 'Update to anonymous orders';
    }
    return repliedToMine
      ? 'Update to your orders'
      : `Update to ${powerShortName(repliedTo.sender)}'s orders`;
  }
  if (!repliedTo) {
    return isDrawReply ? 'Response to draw proposal' : 'Counter-suggestion';
  }
  const noun = isDrawReply ? 'draw proposal' : 'orders';
  const prefix = isDrawReply ? 'Response to' : 'Counter-suggestion to';
  if (repliedTo.sender === null) {
    return isDrawReply
      ? 'Response to draw proposal'
      : 'Counter-suggestion to anonymous orders';
  }
  if (repliedToMine) return `${prefix} your ${noun}`;
  return `${prefix} ${powerShortName(repliedTo.sender)}'s ${noun}`;
}

export interface PressMessageHeaderProps {
  iconPower: Power | null;
  authorLabel: string;
  playerName?: string | null;
  nameOnly?: boolean;
  showAnonymousTag: boolean;
  anonymousTitle: string;
  sentAt?: string;
  timeLabel?: string;
}

export const PressMessageHeader: React.FC<PressMessageHeaderProps> = ({
  iconPower,
  authorLabel,
  playerName,
  nameOnly = false,
  showAnonymousTag,
  anonymousTitle,
  sentAt,
  timeLabel,
}) => (
  <header className={styles.messageHeader}>
    <span className={styles.messageAuthor}>
      {nameOnly ? null : iconPower ? (
        <PowerFlag
          power={iconPower}
          width={17}
          height={12}
          aria-hidden="true"
        />
      ) : (
        <VenetianMask size={13} aria-hidden="true" />
      )}
      <span data-testid="press-author">{authorLabel}</span>
      {playerName && !nameOnly && (
        <span
          className={styles.playerName}
          data-testid="press-player-name"
          title={playerName}
        >
          · {playerName}
        </span>
      )}
      {showAnonymousTag && (
        <span className={styles.anonymousTag} title={anonymousTitle}>
          <VenetianMask size={11} aria-hidden="true" />
          anonymously
        </span>
      )}
    </span>
    {sentAt && timeLabel && (
      <time className={styles.messageTime} dateTime={sentAt}>
        {timeLabel}
      </time>
    )}
  </header>
);
