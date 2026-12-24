import { Check, Copy, Eye, EyeOff } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { useCopyFeedback } from '../../hooks/useCopyFeedback';
import { gameLink } from '../../utils/gameRoute';
import { Button } from '../ui/Button';
import styles from './InviteCard.module.css';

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
    value: string,
    displayValue = value,
    extraAction?: React.ReactNode,
  ) => (
    <div className={styles.row}>
      <span className={styles.label}>{label}</span>
      <code className={styles.value} data-testid={`waiting-room-${id}`}>
        {displayValue}
      </code>
      <div className={styles.actions}>
        {extraAction}
        <Button
          variant="ghost"
          className={styles.copyBtn}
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
          {copied === id ? <Check size={15} /> : <Copy size={15} />}
        </Button>
      </div>
    </div>
  );

  return (
    <div className={styles.invite}>
      {row('link', 'Link', link)}
      {isPrivate &&
        passcode &&
        row(
          'passcode',
          'Passcode',
          passcode,
          showPasscode ? passcode : '*'.repeat(passcode.length),
          <Button
            variant="ghost"
            className={styles.copyBtn}
            onClick={() => setShowPasscode((prev) => !prev)}
            aria-label={showPasscode ? 'Hide passcode' : 'Show passcode'}
            title={showPasscode ? 'Hide passcode' : 'Show passcode'}
            data-testid="waiting-room-toggle-passcode"
          >
            {showPasscode ? <EyeOff size={15} /> : <Eye size={15} />}
          </Button>,
        )}
    </div>
  );
};
