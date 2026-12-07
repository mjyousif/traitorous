import { Check, Copy } from 'lucide-react';
import type React from 'react';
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
  const link = gameLink(gameId);

  const row = (id: string, label: string, value: string) => (
    <div className={styles.row}>
      <span className={styles.label}>{label}</span>
      <code className={styles.value} data-testid={`waiting-room-${id}`}>
        {value}
      </code>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => void copy(value, id)}
        title={`Copy ${label.toLowerCase()}`}
        data-testid={`waiting-room-copy-${id}`}
      >
        {copied === id ? <Check size={14} /> : <Copy size={14} />}
        <span>
          {copied === id ? 'Copied' : failed === id ? 'Copy failed' : 'Copy'}
        </span>
      </Button>
    </div>
  );

  return (
    <div className={styles.invite}>
      {row('link', 'Link', link)}
      {isPrivate && passcode && row('passcode', 'Passcode', passcode)}
    </div>
  );
};
