import type React from 'react';
import sectionStyles from '../PressSection.module.css';
import styles from './PressCard.module.css';

export type PressCardTone =
  'info' | 'suggestion' | 'join' | 'warn' | 'admin' | 'neutral';

export type PressCardPlacement = 'nested' | 'feed';

export interface PressCardProps {
  placement: PressCardPlacement;
  tone: PressCardTone;
  testId?: string;
  surface?: string;
  eventKind?: string;
  title?: string;
  disabled?: boolean;
  ariaPressed?: boolean;
  active?: boolean;
  muted?: boolean;
  anonymous?: boolean;
  onClick?: () => void;
  children: React.ReactNode;
}

/**
 * Shared container for press draw cards, move suggestion cards, and system event rows.
 * Renders as a button when interactive (`onClick` set), an `article` for top-level
 * feed events, or a `div` for nested sub-cards inside a chat message.
 */
export const PressCard: React.FC<PressCardProps> = ({
  placement,
  tone,
  testId,
  surface,
  eventKind,
  title,
  disabled,
  ariaPressed,
  active,
  muted,
  anonymous,
  onClick,
  children,
}) => {
  const dataProps = {
    className: styles.card,
    'data-testid': testId,
    'data-placement': placement,
    'data-tone': tone,
    'data-surface': surface,
    'data-event-kind': eventKind,
    'data-clickable': onClick && !disabled ? 'true' : undefined,
    'data-active': active ? 'true' : undefined,
    'data-muted': muted ? 'true' : undefined,
    'data-anonymous': anonymous ? 'true' : undefined,
    title,
  };

  if (onClick) {
    return (
      <button
        type="button"
        {...dataProps}
        disabled={disabled}
        aria-pressed={ariaPressed}
        onClick={onClick}
      >
        {children}
      </button>
    );
  }
  if (placement === 'feed') {
    return <article {...dataProps}>{children}</article>;
  }
  return <div {...dataProps}>{children}</div>;
};

export interface PressCardRowProps {
  leading: React.ReactNode;
  summary: React.ReactNode;
  sentAt?: string;
  timeLabel?: string;
}

/**
 * Shared single-row layout for all press cards. Uses the exact `.message-time` class from
 * `PressSection.module.css` so every timestamp aligns flush-right with chat messages.
 */
export const PressCardRow: React.FC<PressCardRowProps> = ({
  leading,
  summary,
  sentAt,
  timeLabel,
}) => (
  <div className={styles.cardRow}>
    {leading}
    <span className={styles.cardSummary}>
      {sentAt && timeLabel && (
        <time
          className={sectionStyles.messageTime}
          data-card-time="true"
          dateTime={sentAt}
        >
          {timeLabel}
        </time>
      )}
      {summary}
    </span>
  </div>
);

export const pressCardStyles = styles;
