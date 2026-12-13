import { Ban, ShieldCheck } from 'lucide-react';
import type React from 'react';
import type { GameBan } from '../../types/diplomacy';
import { Button } from '../ui/Button';
import { Spinner } from '../ui/Spinner';
import styles from './BannedPlayersList.module.css';

export interface BannedPlayersListProps {
  bans: GameBan[];
  pendingUserId?: string | null;
  onUnban: (userId: string) => void;
  emptyLabel?: string;
}

/**
 * Active bans (host bans and surrenders) for a match, with an Unban action per player.
 */
export const BannedPlayersList: React.FC<BannedPlayersListProps> = ({
  bans,
  pendingUserId = null,
  onUnban,
  emptyLabel,
}) => {
  if (bans.length === 0) {
    return emptyLabel ? <p className={styles.empty}>{emptyLabel}</p> : null;
  }

  return (
    <ul className={styles.list} data-testid="banned-players-list">
      {bans.map((ban) => {
        const isPending = pendingUserId === ban.user_id;
        return (
          <li
            key={ban.user_id}
            className={styles.row}
            data-testid={`banned-player-${ban.user_id}`}
          >
            <span className={styles.info}>
              <Ban size={13} className={styles.icon} aria-hidden="true" />
              <span className={styles.name}>{ban.display_name || 'Envoy'}</span>
              <span className={styles.reason} data-reason={ban.reason}>
                {ban.reason === 'surrender' ? 'Surrendered' : 'Banned'}
              </span>
            </span>
            <Button
              size="sm"
              variant="ghost"
              disabled={isPending}
              onClick={() => onUnban(ban.user_id)}
              data-testid={`unban-player-${ban.user_id}`}
            >
              {isPending ? <Spinner size={13} /> : <ShieldCheck size={13} />}
              <span>Unban</span>
            </Button>
          </li>
        );
      })}
    </ul>
  );
};
