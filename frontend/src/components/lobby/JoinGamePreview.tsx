import {
  ChevronDown,
  ChevronUp,
  Eye,
  KeyRound,
  Lock,
  Play,
  Plus,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useMemo, useState } from 'react';
import {
  getAllPowers,
  getPowerMeta,
  useMapPackById,
} from '../../map/mapPackStore';
import type {
  LobbyGameRow,
  MultiplayerGameSummary,
  Power,
} from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import {
  isRowJoinable,
  relativeTime,
  type SeatState,
  seatState,
} from '../../utils/lobbyBrowse';
import { startingBoard } from '../../utils/startingBoard';
import { turnMiddotLabel } from '../../utils/turnFormat';
import type { JoinMode } from '../header/LobbyNavTabs';
import previewStyles from '../newGame/NewGamePreview.module.css';
import { Button } from '../ui/Button';
import { PowerFlag } from '../ui/PowerFlag';
import { Spinner } from '../ui/Spinner';
import rowStyles from './GameBrowserRow.module.css';
import styles from './JoinGamePreview.module.css';
import { MiniMap } from './MiniMap';

const SEAT_WORD: Record<SeatState, string> = {
  mine: 'yours',
  free: 'free',
  taken: 'taken',
};

export interface JoinGamePreviewProps {
  joinMode: JoinMode;
  selectedRow: LobbyGameRow | null;
  unlockedSummary?: MultiplayerGameSummary | null;
  myPower?: Power | null;
  joiningKey?: string | null;
  watching?: boolean;
  onClaim?: (row: LobbyGameRow, power: Power) => void;
  onWatch?: (row: LobbyGameRow) => void;
  /** Private mode actions rendered beneath "At a glance". */
  privatePower?: Power;
  privateSignedIn?: boolean;
  privateLoading?: boolean;
  privateAction?: 'join' | 'watch' | null;
  onPrivateClaim?: () => void;
  onPrivateWatch?: () => void;
}

/**
 * Right-hand "At a glance" column for `/join`, reusing `NewGamePreview.module.css`
 * and `MiniMap` to mirror `/new` and the waiting room.
 */
export const JoinGamePreview: React.FC<JoinGamePreviewProps> = ({
  joinMode,
  selectedRow,
  unlockedSummary = null,
  myPower = null,
  joiningKey = null,
  watching = false,
  onClaim,
  onWatch,
  privatePower = 'ENGLAND',
  privateSignedIn = false,
  privateLoading = false,
  privateAction = null,
  onPrivateClaim,
  onPrivateWatch,
}) => {
  const previewMapId =
    joinMode === 'private' ? unlockedSummary?.map_id : selectedRow?.map_id;
  const pack = useMapPackById(previewMapId);
  const board = useMemo(
    () => (pack ? startingBoard(pack.nodes, [], false) : null),
    [pack],
  );
  const [claimOpen, setClaimOpen] = useState(false);
  const selectedId =
    joinMode === 'private'
      ? (unlockedSummary?.game_id ?? null)
      : (selectedRow?.game_id ?? null);

  useEffect(() => {
    void selectedId;
    setClaimOpen(false);
  }, [selectedId]);

  const now = Date.now();

  if (joinMode === 'private') {
    if (!unlockedSummary) {
      return null;
    }

    const totalSeats =
      unlockedSummary.max_players ?? pack?.allPowers.length ?? 0;
    const claimedCount = Object.keys(unlockedSummary.participants ?? {}).length;

    return (
      <div className={styles.asideInline} aria-label="Selected game">
        <div
          className={previewStyles.summaryCard}
          data-testid="join-game-preview"
        >
          <h2 className={previewStyles.glanceTitle}>At a glance</h2>
          <div
            className={cx(previewStyles.mapFrame, styles.mapFrame)}
            style={
              pack
                ? {
                    aspectRatio: `${pack.manifest.viewBox.width} / ${pack.manifest.viewBox.height}`,
                  }
                : undefined
            }
          >
            <MiniMap
              mapId={unlockedSummary.map_id}
              board={board}
              stripedLand
              label={`${unlockedSummary.name} map`}
            />
          </div>
          <dl className={previewStyles.glance}>
            <div className={previewStyles.glanceRow}>
              <dt>Game</dt>
              <dd>{unlockedSummary.name}</dd>
            </div>
            {pack && (
              <div className={previewStyles.glanceRow}>
                <dt>Map</dt>
                <dd>{pack.manifest.name}</dd>
              </div>
            )}
            <div className={previewStyles.glanceRow}>
              <dt>Host</dt>
              <dd>{unlockedSummary.created_by}</dd>
            </div>
            <div className={previewStyles.glanceRow}>
              <dt>Turn</dt>
              <dd>
                {unlockedSummary.status === 'pregame'
                  ? 'Not started'
                  : turnMiddotLabel(unlockedSummary)}
              </dd>
            </div>
            {totalSeats > 0 && (
              <div className={previewStyles.glanceRow}>
                <dt>Players</dt>
                <dd>
                  {claimedCount} of {totalSeats}
                </dd>
              </div>
            )}
            {unlockedSummary.last_moved_at && (
              <div className={previewStyles.glanceRow}>
                <dt>Last move</dt>
                <dd>{relativeTime(unlockedSummary.last_moved_at, now)}</dd>
              </div>
            )}
          </dl>

          <div className={styles.actions}>
            {onPrivateWatch && (
              <Button
                variant="secondary"
                data-testid="join-code-watch"
                disabled={privateLoading}
                onClick={onPrivateWatch}
              >
                {privateLoading && privateAction === 'watch' ? (
                  <Spinner size={14} />
                ) : (
                  <Eye size={14} />
                )}
                <span>
                  {privateLoading && privateAction === 'watch'
                    ? 'Opening...'
                    : 'Watch'}
                </span>
              </Button>
            )}
            {onPrivateClaim && (
              <Button
                variant="primary"
                data-testid="join-code-claim"
                disabled={privateLoading}
                onClick={onPrivateClaim}
              >
                {privateLoading && privateAction !== 'watch' ? (
                  <Spinner size={14} />
                ) : (
                  <KeyRound size={14} />
                )}
                <span>
                  {privateLoading && privateAction !== 'watch'
                    ? 'Joining...'
                    : privateSignedIn
                      ? `Claim ${getPowerMeta(privatePower, unlockedSummary.map_id).shortName}`
                      : 'Sign In'}
                </span>
              </Button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (!selectedRow) {
    return (
      <div className={styles.asideInline} aria-label="Selected game">
        <div
          className={previewStyles.summaryCard}
          data-testid="join-game-preview"
        >
          <h2 className={previewStyles.glanceTitle}>At a glance</h2>
          <p className={styles.hint}>
            Select a game to preview its map and details.
          </p>
        </div>
      </div>
    );
  }

  const rowPowers = (
    pack?.allPowers ?? getAllPowers(selectedRow.map_id)
  ).filter(
    (p) =>
      selectedRow.claimed_powers.includes(p) ||
      selectedRow.open_powers.includes(p),
  );
  const totalSeats =
    selectedRow.claimed_powers.length + selectedRow.open_powers.length;
  const joinable = isRowJoinable(selectedRow);
  const pool = Boolean(selectedRow.draw_pending);
  const signingUp =
    pool && Boolean(joiningKey?.startsWith(`${selectedRow.game_id}_`));
  const resuming = Boolean(
    myPower && joiningKey === `${selectedRow.game_id}_${myPower}`,
  );
  const showClaims = claimOpen && !myPower && joinable && !pool;

  return (
    <div className={styles.asideInline} aria-label="Selected game">
      <div
        className={previewStyles.summaryCard}
        data-testid="join-game-preview"
      >
        <h2 className={previewStyles.glanceTitle}>At a glance</h2>
        <div
          className={cx(previewStyles.mapFrame, styles.mapFrame)}
          style={
            pack
              ? {
                  aspectRatio: `${pack.manifest.viewBox.width} / ${pack.manifest.viewBox.height}`,
                }
              : undefined
          }
        >
          <MiniMap
            mapId={selectedRow.map_id}
            board={board}
            stripedLand
            label={`${selectedRow.name} map`}
          />
        </div>
        <dl className={previewStyles.glance}>
          <div className={previewStyles.glanceRow}>
            <dt>Game</dt>
            <dd>{selectedRow.name}</dd>
          </div>
          {pack && (
            <div className={previewStyles.glanceRow}>
              <dt>Map</dt>
              <dd>{pack.manifest.name}</dd>
            </div>
          )}
          <div className={previewStyles.glanceRow}>
            <dt>Host</dt>
            <dd>{selectedRow.host_name}</dd>
          </div>
          <div className={previewStyles.glanceRow}>
            <dt>Turn</dt>
            <dd>
              {selectedRow.status === 'pregame'
                ? 'Not started'
                : turnMiddotLabel(selectedRow)}
            </dd>
          </div>
          <div className={previewStyles.glanceRow}>
            <dt>Players</dt>
            <dd>
              {pool
                ? `${selectedRow.claimed_powers.length} of ${totalSeats} signed up`
                : `${selectedRow.claimed_powers.length} of ${totalSeats}`}
            </dd>
          </div>
          {!pool && rowPowers.length > 0 && (
            <div className={previewStyles.glanceRow}>
              <dt>Nations</dt>
              <dd>
                <ul
                  className={rowStyles.seats}
                  style={{ justifyContent: 'flex-start', flexWrap: 'wrap' }}
                  aria-label="Seats"
                >
                  {rowPowers.map((power) => {
                    const state = seatState(selectedRow, power, myPower);
                    const meta = getPowerMeta(power, selectedRow.map_id);
                    const label = `${meta.shortName}: ${SEAT_WORD[state]}`;
                    return (
                      <li
                        key={power}
                        className={rowStyles.seat}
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
                          mapId={selectedRow.map_id}
                          width={18}
                          height={12}
                        />
                      </li>
                    );
                  })}
                </ul>
              </dd>
            </div>
          )}
          <div className={previewStyles.glanceRow}>
            <dt>Last move</dt>
            <dd>{relativeTime(selectedRow.last_moved_at, now)}</dd>
          </div>
        </dl>

        <div className={styles.actions}>
          {myPower ? (
            <Button
              variant="primary"
              disabled={resuming}
              onClick={() => onClaim?.(selectedRow, myPower)}
            >
              {resuming ? <Spinner size={14} /> : <Play size={14} />}
              <span>{resuming ? 'Entering...' : 'Resume'}</span>
            </Button>
          ) : (
            <>
              {onWatch && (
                <Button
                  variant="secondary"
                  data-testid="browser-row-watch"
                  disabled={watching}
                  onClick={() => onWatch(selectedRow)}
                  title={`Spectate "${selectedRow.name}" without a seat`}
                >
                  {watching ? <Spinner size={14} /> : <Eye size={14} />}
                  <span>{watching ? 'Opening...' : 'Watch'}</span>
                </Button>
              )}
              <Button
                variant="primary"
                aria-expanded={joinable && !pool ? showClaims : undefined}
                disabled={!joinable || signingUp}
                onClick={
                  pool
                    ? () =>
                        onClaim?.(
                          selectedRow,
                          selectedRow.open_powers[0] as Power,
                        )
                    : () => setClaimOpen((open) => !open)
                }
                data-testid={pool ? 'browser-row-sign-up' : 'preview-join-btn'}
              >
                <span>
                  {joinable
                    ? pool
                      ? signingUp
                        ? 'Entering...'
                        : 'Sign up'
                      : 'Join'
                    : selectedRow.status === 'completed'
                      ? 'Finished'
                      : 'Full'}
                </span>
                {joinable &&
                  !pool &&
                  (showClaims ? (
                    <ChevronUp size={14} />
                  ) : (
                    <ChevronDown size={14} />
                  ))}
              </Button>
            </>
          )}
        </div>

        {showClaims && (
          <div
            className={cx(styles.claimGrid, styles.mapFrame)}
            data-testid="preview-row-claims"
          >
            {rowPowers.map((power) => {
              const meta = getPowerMeta(power, selectedRow.map_id);
              const free = selectedRow.open_powers.includes(power);
              const busy = joiningKey === `${selectedRow.game_id}_${power}`;
              return (
                <Button
                  key={power}
                  variant="ghost"
                  className={styles.claimBtn}
                  data-seat={free ? 'free' : 'taken'}
                  disabled={!free || busy}
                  onClick={() => onClaim?.(selectedRow, power)}
                  style={{ '--seat-color': meta.color } as React.CSSProperties}
                >
                  <span className={styles.claimLeft}>
                    <PowerFlag
                      power={power}
                      mapId={selectedRow.map_id}
                      width={18}
                      height={12}
                    />
                    <span>{meta.shortName}</span>
                  </span>
                  <span className={styles.claimStatus}>
                    {busy ? (
                      <Spinner size={11} />
                    ) : free ? (
                      <Plus size={12} />
                    ) : (
                      <Lock size={11} />
                    )}
                  </span>
                </Button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
