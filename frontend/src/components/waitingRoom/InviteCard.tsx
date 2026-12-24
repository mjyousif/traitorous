import { Check, Copy, Eye, EyeOff, Hash, KeyRound, Link2 } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { useCopyFeedback } from '../../hooks/useCopyFeedback';
import { gameLink } from '../../utils/gameRoute';
import { Button } from '../ui/Button';
import styles from './InviteCard.module.css';
import seatStyles from './SeatList.module.css';

export interface InviteCardProps {
  gameId: string;
  /** A private game's passcode, when this player typed or set it; null otherwise. */
  passcode: string | null;
  isPrivate: boolean;
}

/** The game's link to share, and a private game's passcode for those who have it. */
export const InviteCard: React.FC<InviteCardProps> = ({
  gameId,
  passcode,
  isPrivate,
}) => {
  const { copied, failed, copy } = useCopyFeedback();
  const [showPasscode, setShowPasscode] = useState(false);
  const link = gameLink(gameId);

  const row = (
    id: string,
    label: string,
    icon: React.ReactNode,
    value: string,
    displayValue = value,
    extraAction?: React.ReactNode,
  ) => (
    <li className={seatStyles.row}>
      <span className={seatStyles.country}>
        <span className={styles.rowIcon} aria-hidden="true">
          {icon}
        </span>
        <span>{label}</span>
      </span>
      <span className={seatStyles.player}>
        <code className={styles.value} data-testid={`waiting-room-${id}`}>
          {displayValue}
        </code>
      </span>
      <span className={seatStyles.action}>
        {extraAction}
        <Button
          variant="ghost"
          size="sm"
          className={styles.iconBtn}
          onClick={() => void copy(value, id)}
          aria-label={
            copied === id
              ? `${label} copied`
              : failed === id
                ? `Failed to copy ${label.toLowerCase()}`
                : `Copy ${label.toLowerCase()}`
          }
          title={
            copied === id
              ? 'Copied'
              : failed === id
                ? 'Copy failed'
                : `Copy ${label.toLowerCase()}`
          }
          data-testid={`waiting-room-copy-${id}`}
        >
          {copied === id ? <Check size={14} /> : <Copy size={14} />}
        </Button>
      </span>
    </li>
  );

  return (
    <ul className={seatStyles.list} data-testid="waiting-room-invite-list">
      {row('link', 'Link', <Link2 size={15} />, link)}
      {row('game-id', 'Game ID', <Hash size={15} />, gameId)}
      {isPrivate &&
        passcode &&
        row(
          'passcode',
          'Passcode',
          <KeyRound size={15} />,
          passcode,
          showPasscode ? passcode : '*'.repeat(passcode.length),
          <Button
            variant="ghost"
            size="sm"
            className={styles.iconBtn}
            onClick={() => setShowPasscode((prev) => !prev)}
            aria-label={showPasscode ? 'Hide passcode' : 'Show passcode'}
            title={showPasscode ? 'Hide passcode' : 'Show passcode'}
            data-testid="waiting-room-toggle-passcode"
          >
            {showPasscode ? <EyeOff size={14} /> : <Eye size={14} />}
          </Button>,
        )}
    </ul>
  );
};
