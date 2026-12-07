import { Crown, LogOut, UserMinus, UserPlus } from 'lucide-react';
import type React from 'react';
import { getAllPowers, useMapPackById } from '../../map/mapPackStore';
import type { MultiplayerGameSummary, Power } from '../../types/diplomacy';
import { powersInPlay } from '../../utils/powersInPlay';
import { Button } from '../ui/Button';
import { Spinner } from '../ui/Spinner';
import styles from './SeatList.module.css';

export interface PoolListProps {
  summary: MultiplayerGameSummary;
  /** The viewer's place in the pool (a seat the server picked), or null when they have none. */
  mySeat: Power | null;
  isHost: boolean;
  /** The place a Remove is in flight for. */
  pendingPower: Power | null;
  /** Signs up: the server picks the place, so any open one is sent. */
  onClaim: (power: Power) => void;
  onLeave: (power: Power) => void;
  onRemove: (power: Power) => void;
}

/**
 * The pool of a game whose countries are drawn at Start (#318): who has signed up, in the order
 * they did, and the places still open. A seat here is only a place in the pool, so no country
 * is shown: the draw deals them out when the host starts the game.
 */
export const PoolList: React.FC<PoolListProps> = ({
  summary,
  mySeat,
  isHost,
  pendingPower,
  onClaim,
  onLeave,
  onRemove,
}) => {
  const pack = useMapPackById(summary.map_id);
  const places = powersInPlay(
    pack ? pack.allPowers : getAllPowers(),
    summary.rules?.inactive_powers,
  );
  const players = Object.entries(summary.participants).sort(([, a], [, b]) =>
    a.joined_at.localeCompare(b.joined_at),
  );
  const open = places.filter((p) => !summary.participants[p]);

  return (
    <ul className={styles.list} data-testid="waiting-room-pool">
      {players.map(([place, seat], index) => {
        const mine = place === mySeat;
        const host = place === summary.host_power;
        return (
          <li
            key={place}
            className={styles.row}
            data-variant="pool"
            data-taken="true"
            data-mine={mine ? 'true' : undefined}
            data-testid="waiting-room-pool-player"
          >
            <span className={styles.country}>{index + 1}</span>
            <span className={styles.player}>
              <span className={styles.playerName}>{seat.display_name}</span>
              {mine && <span className={styles.tag}>You</span>}
              {host && (
                <span className={styles.tag} data-variant="host">
                  <Crown size={11} aria-hidden="true" />
                  Host
                </span>
              )}
            </span>
            <span className={styles.action}>
              {mine && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => onLeave(place)}
                  data-testid="waiting-room-leave"
                >
                  <LogOut size={14} />
                  <span>Leave</span>
                </Button>
              )}
              {!mine && isHost && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={pendingPower === place}
                  onClick={() => onRemove(place)}
                  title={`Remove ${seat.display_name} from the pool`}
                  data-testid="waiting-room-pool-remove"
                >
                  {pendingPower === place ? (
                    <Spinner size={14} />
                  ) : (
                    <UserMinus size={14} />
                  )}
                  <span>Remove</span>
                </Button>
              )}
            </span>
          </li>
        );
      })}
      {open.map((place, index) => (
        <li
          key={place}
          className={styles.row}
          data-variant="pool"
          data-testid="waiting-room-pool-open"
        >
          <span className={styles.country}>{players.length + index + 1}</span>
          <span className={styles.player}>
            <span className={styles.open}>Open</span>
          </span>
          <span className={styles.action}>
            {index === 0 && !mySeat && (
              <Button
                size="sm"
                variant="primary"
                onClick={() => onClaim(place)}
                data-testid="waiting-room-sign-up"
              >
                <UserPlus size={14} />
                <span>Sign up</span>
              </Button>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
};
