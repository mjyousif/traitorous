import { ChevronDown, ChevronUp, Eye, Lock, Play, Plus } from 'lucide-react';
import type React from 'react';
import {
  getAllPowers,
  getPowerMeta,
  useMapPackById,
  useOptionalMapPack,
} from '../../map/mapPackStore';
import type { LobbyGameRow, Power } from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import {
  isRowJoinable,
  relativeTime,
  type SeatState,
  seatState,
  shortTurn,
} from '../../utils/lobbyBrowse';
import { turnLabel, turnMiddotLabel } from '../../utils/turnFormat';
import historyStyles from '../profile/ProfileGameHistory.module.css';
import { Button } from '../ui/Button';
import { PowerFlag } from '../ui/PowerFlag';
import { Spinner } from '../ui/Spinner';
import styles from './GameBrowserRow.module.css';

const SEAT_WORD: Record<SeatState, string> = {
  mine: 'yours',
  free: 'free',
  taken: 'taken',
};

export interface GameBrowserRowProps {
  row: LobbyGameRow;
  expanded: boolean;
  onToggle: () => void;
  /** The power the player holds in this game, if they are in it. */
  myPower: Power | null;
  /** `${game_id}_${power}` while that seat is being claimed. */
  joiningKey: string | null;
  /** True while this game is being opened to spectate. */
  watching?: boolean;
  onClaim: (power: Power) => void;
  /** Opens the game to watch without a seat. Not offered in a game the player is in. */
  onWatch?: () => void;
  /** Simplified guest spectating mode: full turn label, no flags or join button. */
  spectateOnly?: boolean;
  variant?: 'card' | 'page';
  selected?: boolean;
  onSelect?: () => void;
  now: number;
}

/**
 * One public game: name, turn, host and a strip of its seven seats, with its buttons.
 * Join opens the row into the seats a newcomer can claim, and Watch opens the game without
 * a seat; a game the player is already in offers Resume instead.
 */
export const GameBrowserRow: React.FC<GameBrowserRowProps> = ({
  row,
  expanded,
  onToggle,
  myPower,
  joiningKey,
  watching = false,
  onClaim,
  onWatch,
  spectateOnly = false,
  variant = 'card',
  selected = false,
  onSelect,
  now,
}) => {
  const activePack = useOptionalMapPack();
  const rowPack = useMapPackById(row.map_id) ?? activePack;
  // Only the countries this match plays with have seats; the server leaves the rest off both lists.
  const rowPowers = (rowPack?.allPowers ?? getAllPowers(row.map_id)).filter(
    (p) => row.claimed_powers.includes(p) || row.open_powers.includes(p),
  );
  const joinable = isRowJoinable(row);
  // A draw's pool (#318): its seats are not countries yet, so a newcomer signs up to the pool
  // (the server picks the place) instead of opening the seats.
  const pool = Boolean(row.draw_pending);
  const showSeats = !spectateOnly && expanded && !myPower && joinable && !pool;
  const signingUp = pool && joiningKey?.startsWith(`${row.game_id}_`);
  const resuming = Boolean(
    myPower && joiningKey === `${row.game_id}_${myPower}`,
  );

  const isPage = variant === 'page';

  return (
    <li
      className={
        isPage ? cx(historyStyles.gameRow, styles.pageRow) : styles.row
      }
      data-expanded={showSeats}
      data-selected={selected ? 'true' : undefined}
      data-spectate={spectateOnly || undefined}
      data-variant={variant}
      data-testid={`browser-row-${row.game_id}`}
      onClick={onSelect}
    >
      <div className={isPage ? styles.pageMain : styles.main}>
        <div
          className={
            isPage
              ? cx(historyStyles.gameRowText, styles.pageName)
              : styles.name
          }
        >
          <span
            className={isPage ? historyStyles.gameRowTitle : styles.gameName}
          >
            {row.name}
          </span>
          <span
            className={isPage ? historyStyles.gameRowMeta : styles.meta}
            title={`Last move ${new Date(row.last_moved_at).toLocaleString()}`}
          >
            {isPage ? (
              <>
                <span>by {row.host_name}</span>
                <span className={historyStyles.metaDot}>·</span>
                <span>
                  {row.status === 'pregame' ? 'Not started' : turnLabel(row)}
                </span>
                {row.end_year && (
                  <>
                    <span className={historyStyles.metaDot}>·</span>
                    <span>Ends in {row.end_year}</span>
                  </>
                )}
              </>
            ) : (
              `by ${row.host_name} · ${relativeTime(row.last_moved_at, now)}${row.end_year ? ` · Ends in ${row.end_year}` : ''}`
            )}
          </span>
        </div>
        {isPage ? null : row.status === 'pregame' ? (
          <span
            className={styles.turn}
            title="Its host has not started it yet"
            data-testid="browser-row-not-started"
          >
            Not started
          </span>
        ) : (
          <span className={styles.turn} title={turnMiddotLabel(row)}>
            {spectateOnly
              ? turnLabel(row)
              : shortTurn(row.season, row.year, row.phase)}
          </span>
        )}
        {spectateOnly || isPage ? null : pool ? (
          <span
            className={styles.pool}
            title="Countries are drawn at random when the host starts the game"
            data-testid="browser-row-pool"
          >
            {row.claimed_powers.length} of {rowPowers.length} signed up
          </span>
        ) : (
          <ul className={styles.seats} aria-label="Seats">
            {rowPowers.map((power) => {
              const state = seatState(row, power, myPower);
              const meta = getPowerMeta(power, row.map_id);
              const label = `${meta.shortName}: ${SEAT_WORD[state]}`;
              return (
                <li
                  key={power}
                  className={styles.seat}
                  data-seat={state}
                  data-testid={`seat-${power}`}
                  title={label}
                  aria-label={label}
                  style={
                    {
                      '--seat-color': meta.color,
                    } as React.CSSProperties
                  }
                >
                  <PowerFlag
                    power={power}
                    mapId={row.map_id}
                    width={18}
                    height={12}
                  />
                </li>
              );
            })}
          </ul>
        )}
        {!isPage && (
          <span className={styles.action}>
            {myPower ? (
              <Button
                variant="primary"
                size="sm"
                className={styles.button}
                disabled={resuming}
                onClick={() => onClaim(myPower)}
              >
                {resuming ? <Spinner size={12} /> : <Play size={12} />}
                <span>{resuming ? 'Entering...' : 'Resume'}</span>
              </Button>
            ) : (
              <>
                {onWatch && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className={styles.button}
                    data-testid="browser-row-watch"
                    disabled={watching}
                    onClick={onWatch}
                    title={`Spectate "${row.name}" without a seat`}
                  >
                    {watching ? <Spinner size={12} /> : <Eye size={12} />}
                    <span>
                      {watching
                        ? 'Opening...'
                        : spectateOnly
                          ? 'Spectate'
                          : 'Watch'}
                    </span>
                  </Button>
                )}
                {!spectateOnly && (
                  <Button
                    variant="primary"
                    size="sm"
                    aria-expanded={joinable && !pool ? showSeats : undefined}
                    disabled={!joinable || signingUp}
                    onClick={
                      pool
                        ? () => onClaim(row.open_powers[0] as Power)
                        : onToggle
                    }
                    data-testid={pool ? 'browser-row-sign-up' : undefined}
                  >
                    <span>
                      {joinable
                        ? pool
                          ? signingUp
                            ? 'Entering...'
                            : 'Sign up'
                          : 'Join'
                        : row.status === 'completed'
                          ? 'Finished'
                          : 'Full'}
                    </span>
                    {joinable &&
                      !pool &&
                      (showSeats ? (
                        <ChevronUp size={13} />
                      ) : (
                        <ChevronDown size={13} />
                      ))}
                  </Button>
                )}
              </>
            )}
          </span>
        )}
      </div>

      {!isPage && showSeats && (
        <div className={styles.claimGrid} data-testid="browser-row-claims">
          {rowPowers.map((power) => {
            const meta = getPowerMeta(power, row.map_id);
            const free = row.open_powers.includes(power);
            const busy = joiningKey === `${row.game_id}_${power}`;
            return (
              <button
                key={power}
                type="button"
                className={styles.claim}
                data-seat={free ? 'free' : 'taken'}
                disabled={!free || busy}
                onClick={() => onClaim(power)}
                style={{ '--seat-color': meta.color } as React.CSSProperties}
              >
                <span className={styles.claimTop}>
                  <PowerFlag
                    power={power}
                    mapId={row.map_id}
                    width={18}
                    height={12}
                  />
                  <span className={styles.claimName}>{meta.shortName}</span>
                </span>
                <span className={styles.claimStatus}>
                  {busy ? (
                    <>
                      <Spinner size={11} /> Entering...
                    </>
                  ) : free ? (
                    <>
                      <Plus size={11} /> Claim {meta.shortName}
                    </>
                  ) : (
                    <>
                      <Lock size={10} /> Taken
                    </>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </li>
  );
};
