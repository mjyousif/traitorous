import { Ban, Crown, LogOut, UserMinus, UserPlus } from 'lucide-react';
import type React from 'react';
import { getAllPowers, useMapPackById } from '../../map/mapPackStore';
import type { MultiplayerGameSummary, Power } from '../../types/diplomacy';
import { powersInPlay } from '../../utils/powersInPlay';
import { Button } from '../ui/Button';
import { PowerFlag } from '../ui/PowerFlag';
import { Spinner } from '../ui/Spinner';
import styles from './SeatList.module.css';

export interface SeatListProps {
  summary: MultiplayerGameSummary;
  /** The viewer's own seat, or null when they hold none. */
  mySeat: Power | null;
  isHost: boolean;
  /** The action key in flight (e.g. `kick:RUSSIA`, `ban:RUSSIA`). */
  pendingAction: string | null;
  onClaim: (power: Power) => void;
  onLeave: (power: Power) => void;
  onKick: (power: Power) => void;
  onBan: (power: Power) => void;
}

/**
 * Every country and who holds it. A player claims an open seat (or moves to one), leaves their
 * own, and the host frees another player's.
 */
export const SeatList: React.FC<SeatListProps> = ({
  summary,
  mySeat,
  isHost,
  pendingAction,
  onClaim,
  onLeave,
  onKick,
  onBan,
}) => {
  const pack = useMapPackById(summary.map_id);
  // Only the countries in play have seats (#551).
  const powers = powersInPlay(
    pack ? pack.allPowers : getAllPowers(),
    summary.rules?.inactive_powers,
  );

  return (
    <ul className={styles.list} data-testid="waiting-room-seats">
      {powers.map((power) => {
        const seat = summary.participants[power];
        const name = pack?.powerMeta[power]?.shortName ?? power;
        const mine = power === mySeat;
        const host = power === summary.host_power;
        return (
          <li
            key={power}
            className={styles.row}
            data-taken={seat ? 'true' : undefined}
            data-mine={mine ? 'true' : undefined}
            data-testid={`waiting-room-seat-${power}`}
          >
            <span className={styles.country}>
              <PowerFlag
                power={power}
                mapId={summary.map_id}
                width={24}
                height={16}
              />
              <span>{name}</span>
            </span>
            <span className={styles.player}>
              {seat ? (
                <>
                  <span className={styles.playerName}>{seat.display_name}</span>
                  {mine && <span className={styles.tag}>You</span>}
                  {host && (
                    <span className={styles.tag} data-variant="host">
                      <Crown size={11} aria-hidden="true" />
                      Host
                    </span>
                  )}
                </>
              ) : (
                <span className={styles.open}>Open</span>
              )}
            </span>
            <span className={styles.action}>
              {!seat && (
                <Button
                  size="sm"
                  variant={mySeat ? 'ghost' : 'primary'}
                  onClick={() => onClaim(power)}
                  data-testid={`waiting-room-claim-${power}`}
                >
                  <UserPlus size={14} />
                  <span>{mySeat ? 'Switch' : 'Claim'}</span>
                </Button>
              )}
              {seat && mine && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => onLeave(power)}
                  data-testid="waiting-room-leave"
                >
                  <LogOut size={14} />
                  <span>Leave</span>
                </Button>
              )}
              {seat && !mine && isHost && (
                <>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={
                      pendingAction === `kick:${power}` ||
                      pendingAction === `ban:${power}`
                    }
                    onClick={() => onKick(power)}
                    title={`Kick ${seat.display_name} from ${name}'s seat (can rejoin)`}
                    data-testid={`waiting-room-kick-${power}`}
                  >
                    {pendingAction === `kick:${power}` ? (
                      <Spinner size={14} />
                    ) : (
                      <UserMinus size={14} />
                    )}
                    <span>Kick</span>
                  </Button>
                  <Button
                    size="sm"
                    variant="danger-soft"
                    disabled={
                      pendingAction === `kick:${power}` ||
                      pendingAction === `ban:${power}`
                    }
                    onClick={() => onBan(power)}
                    title={`Ban ${seat.display_name} from this match`}
                    data-testid={`waiting-room-ban-${power}`}
                  >
                    {pendingAction === `ban:${power}` ? (
                      <Spinner size={14} />
                    ) : (
                      <Ban size={14} />
                    )}
                    <span>Ban</span>
                  </Button>
                </>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
};
