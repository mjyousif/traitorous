import { Ban, UserMinus, Users } from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch, readErrorDetail } from '../../lib/api';
import { useMapPackById } from '../../map/mapPackStore';
import type {
  GameBan,
  GameBansResponse,
  GameState,
  MultiplayerGameSummary,
  Power,
} from '../../types/diplomacy';
import type { ConfirmOptions } from '../modal/ConfirmModal';
import { Button } from '../ui/Button';
import { PowerFlag } from '../ui/PowerFlag';
import { Spinner } from '../ui/Spinner';
import { BannedPlayersList } from './BannedPlayersList';
import styles from './ParticipantsAdminSection.module.css';
import cardStyles from './TurnControlTab.module.css';

export interface ParticipantsAdminSectionProps {
  gameId: string;
  summary: MultiplayerGameSummary;
  onStateUpdated: (newState: GameState) => void;
  onSummaryUpdated?: (summary: MultiplayerGameSummary) => void;
  onToast: (msg: string) => void;
  onError: (msg: string | null) => void;
  confirm: (opts: ConfirmOptions, event?: React.MouseEvent) => Promise<boolean>;
}

/**
 * Host participant moderation inside Turn & Clock Settings: kick or ban seated players
 * mid-match (putting their power into Civil Disorder) and unban banned/surrendered players.
 */
export const ParticipantsAdminSection: React.FC<
  ParticipantsAdminSectionProps
> = ({
  gameId,
  summary,
  onStateUpdated,
  onSummaryUpdated,
  onToast,
  onError,
  confirm,
}) => {
  const pack = useMapPackById(summary.map_id);
  const [bans, setBans] = useState<GameBan[]>([]);
  const [pendingKey, setPendingKey] = useState<string | null>(null);

  const refreshBans = useCallback(async () => {
    if (!gameId) return;
    try {
      const res = await apiFetch(`/games/${encodeURIComponent(gameId)}/bans`);
      if (res.ok) {
        const data: GameBansResponse = await res.json();
        setBans(data.bans ?? []);
      }
    } catch {
      // Ignore transient fetch errors.
    }
  }, [gameId]);

  useEffect(() => {
    void refreshBans();
  }, [refreshBans, summary.surrendered_participants?.length]);

  const seats = Object.entries(summary.participants).filter(
    ([power]) => power !== summary.host_power,
  );

  const handleModerate = async (
    action: 'kick' | 'ban',
    power: Power,
    displayName: string,
    event: React.MouseEvent,
  ) => {
    const shortName = pack?.powerMeta[power]?.shortName ?? power;
    const ok = await confirm(
      action === 'kick'
        ? {
            title: `Kick ${displayName}?`,
            message: `${shortName}'s forces will enter Civil Disorder and the seat will open. ${displayName} can still spectate or reclaim a seat.`,
            confirmLabel: 'Kick Player',
          }
        : {
            title: `Ban ${displayName}?`,
            message: `${shortName}'s forces will enter Civil Disorder and the seat will open. ${displayName} will be barred from claiming any seat until unbanned.`,
            confirmLabel: 'Ban Player',
          },
      event,
    );
    if (!ok) return;

    setPendingKey(`${action}:${power}`);
    onError(null);
    try {
      const res = await apiFetch(
        `/games/${encodeURIComponent(gameId)}/${action}`,
        { method: 'POST', json: { power } },
      );
      if (!res.ok) {
        onError(
          await readErrorDetail(res, `Failed to ${action} ${displayName}.`),
        );
        return;
      }
      const data: {
        state: GameState;
        summary?: MultiplayerGameSummary | null;
      } = await res.json();
      onStateUpdated(data.state);
      if (data.summary) onSummaryUpdated?.(data.summary);
      if (action === 'ban') await refreshBans();
      onToast(
        action === 'kick'
          ? `Kicked ${displayName} (${shortName}).`
          : `Banned ${displayName} (${shortName}).`,
      );
    } catch (e: unknown) {
      onError(e instanceof Error ? e.message : `Failed to ${action} player.`);
    } finally {
      setPendingKey(null);
    }
  };

  const handleUnban = async (userId: string) => {
    setPendingKey(`unban:${userId}`);
    onError(null);
    try {
      const res = await apiFetch(`/games/${encodeURIComponent(gameId)}/unban`, {
        method: 'POST',
        json: { target_user_id: userId },
      });
      if (!res.ok) {
        onError(await readErrorDetail(res, 'Failed to unban player.'));
        return;
      }
      const data: {
        state: GameState;
        summary?: MultiplayerGameSummary | null;
      } = await res.json();
      onStateUpdated(data.state);
      if (data.summary) onSummaryUpdated?.(data.summary);
      await refreshBans();
      onToast('Player unbanned.');
    } catch (e: unknown) {
      onError(e instanceof Error ? e.message : 'Failed to unban player.');
    } finally {
      setPendingKey(null);
    }
  };

  return (
    <div
      className={cardStyles.adminCardSection}
      data-testid="admin-participants-section"
    >
      <div className={cardStyles.adminCardTitleRow}>
        <Users size={16} className={cardStyles.sectionIconGold} />
        <h4>Participants</h4>
      </div>
      <p className={cardStyles.adminSectionDesc}>
        Kick or ban seated players (entering Civil Disorder), or lift an active
        ban.
      </p>

      {seats.length === 0 ? (
        <p className={styles.empty}>No other seated players.</p>
      ) : (
        <ul className={styles.seatList} data-testid="admin-participants-list">
          {seats.map(([power, seat]) => {
            const pwr = power as Power;
            const shortName = pack?.powerMeta[pwr]?.shortName ?? power;
            const busy =
              pendingKey === `kick:${pwr}` || pendingKey === `ban:${pwr}`;
            return (
              <li
                key={power}
                className={styles.seatRow}
                data-testid={`admin-participant-${pwr}`}
              >
                <span className={styles.seatIdentity}>
                  <PowerFlag
                    power={pwr}
                    mapId={summary.map_id}
                    width={20}
                    height={14}
                  />
                  <span className={styles.seatText}>
                    <strong className={styles.seatPower}>{shortName}</strong>
                    <span className={styles.seatPlayer}>
                      {seat.display_name}
                    </span>
                  </span>
                </span>
                <span className={styles.seatActions}>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={(e) =>
                      void handleModerate('kick', pwr, seat.display_name, e)
                    }
                    data-testid={`admin-kick-${pwr}`}
                    title={`Kick ${seat.display_name}`}
                  >
                    {pendingKey === `kick:${pwr}` ? (
                      <Spinner size={13} />
                    ) : (
                      <UserMinus size={13} />
                    )}
                    <span>Kick</span>
                  </Button>
                  <Button
                    size="sm"
                    variant="danger-soft"
                    disabled={busy}
                    onClick={(e) =>
                      void handleModerate('ban', pwr, seat.display_name, e)
                    }
                    data-testid={`admin-ban-${pwr}`}
                    title={`Ban ${seat.display_name}`}
                  >
                    {pendingKey === `ban:${pwr}` ? (
                      <Spinner size={13} />
                    ) : (
                      <Ban size={13} />
                    )}
                    <span>Ban</span>
                  </Button>
                </span>
              </li>
            );
          })}
        </ul>
      )}

      <div className={styles.bansBlock} data-testid="admin-bans-block">
        <div className={styles.bansHeading}>Banned Players</div>
        <BannedPlayersList
          bans={bans}
          pendingUserId={
            pendingKey?.startsWith('unban:')
              ? pendingKey.slice('unban:'.length)
              : null
          }
          onUnban={(uid) => void handleUnban(uid)}
          emptyLabel="No banned players."
        />
      </div>
    </div>
  );
};
