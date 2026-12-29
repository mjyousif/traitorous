import { ArrowLeft, KeyRound, RefreshCw } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { apiFetch } from '../../lib/api';
import { getPowerMeta } from '../../map/mapPackStore';
import type {
  AuthUser,
  LobbyGameRow,
  MultiplayerGameSummary,
  Power,
} from '../../types/diplomacy';
import { myPowerIn } from '../../utils/lobbyBrowse';
import type { JoinMode } from '../header/LobbyNavTabs';
import { Button } from '../ui/Button';
import { spinIconClass } from '../ui/Spinner';
import { GameBrowser, type GameBrowserProps } from './GameBrowser';
import { JoinGamePreview } from './JoinGamePreview';
import styles from './JoinGameTab.module.css';
import {
  JoinWithCodeCard,
  type JoinWithCodeCardProps,
} from './JoinWithCodeCard';
import { LobbyPageShell } from './LobbyPageShell';

function extractGameId(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/\/game\/([^/?#]+)/);
  return match ? decodeURIComponent(match[1]) : trimmed;
}

export interface JoinGameTabProps extends JoinWithCodeCardProps {
  user: AuthUser | null;
  joinMode: JoinMode;
  onJoinModeChange: (mode: JoinMode) => void;
  gameBrowserProps: GameBrowserProps;
}

/**
 * Two-pane Join view (`/join`):
 * - Public mode: public games browser on the left, "At a glance" on the right,
 *   icon-only Refresh and "Join Game by ID" button in the top right.
 * - Private mode ("Join Game by ID"): Game ID + passcode Unlock -> Nation to Claim
 *   on the left, "At a glance" with Watch/Claim on the right once unlocked.
 */
export const JoinGameTab: React.FC<JoinGameTabProps> = ({
  user,
  joinMode,
  onJoinModeChange,
  gameBrowserProps,
  ...cardProps
}) => {
  const [selectedRow, setSelectedRow] = useState<LobbyGameRow | null>(null);
  const [availableCount, setAvailableCount] = useState<number | null>(null);
  const [joiningKey, setJoiningKey] = useState<string | null>(null);
  const [watchingGameId, setWatchingGameId] = useState<string | null>(null);
  const [unlockedSummary, setUnlockedSummary] =
    useState<MultiplayerGameSummary | null>(null);
  const [unlocking, setUnlocking] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);

  const handleModeChange = (mode: JoinMode) => {
    setSelectedRow(null);
    setUnlockedSummary(null);
    setUnlockError(null);
    onJoinModeChange(mode);
  };

  const handleSelectPublicRow = (row: LobbyGameRow | null) => {
    setSelectedRow((current) =>
      row && current?.game_id === row.game_id ? null : row,
    );
  };

  const handleGameIdChange = (val: string) => {
    setUnlockedSummary(null);
    setUnlockError(null);
    cardProps.setJoinCodeGameId(val);
  };

  const handlePasscodeChange = (val: string) => {
    setUnlockedSummary(null);
    setUnlockError(null);
    cardProps.setJoinCodePasscode(val);
  };

  const handleUnlock = async () => {
    const gid = extractGameId(cardProps.joinCodeGameId);
    if (!gid) return;
    if (gid !== cardProps.joinCodeGameId.trim()) {
      cardProps.setJoinCodeGameId(gid);
    }
    setUnlocking(true);
    setUnlockError(null);
    try {
      const pw = cardProps.joinCodePasscode.trim();
      const res = await apiFetch(`/games/${encodeURIComponent(gid)}/unlock`, {
        method: 'POST',
        passcode: pw || null,
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          detail?: string;
        } | null;
        setUnlockError(
          res.status === 403
            ? body?.detail && /banned/i.test(body.detail)
              ? body.detail
              : 'Incorrect passcode.'
            : (body?.detail ??
                (res.status === 404
                  ? 'Game not found. Check the Game ID.'
                  : 'Could not unlock this game.')),
        );
        return;
      }
      const summary = (await res.json()) as MultiplayerGameSummary;
      const existingPower = user
        ? (myPowerIn(summary.game_id, gameBrowserProps.myGames, user.id) ??
          (Object.entries(summary.participants ?? {}).find(
            ([, part]) => part.user_id === user.id,
          )?.[0] as Power | undefined) ??
          null)
        : null;
      if (existingPower) {
        await gameBrowserProps.onJoinOrEnterGame(
          summary.game_id,
          existingPower,
        );
        return;
      }
      setUnlockedSummary(summary);
    } catch {
      setUnlockError('Could not reach the server. Please try again.');
    } finally {
      setUnlocking(false);
    }
  };

  const handleClaim = async (row: LobbyGameRow, power: Power) => {
    if (!user) {
      gameBrowserProps.onOpenAuth(
        `Sign in or create an account to claim ${getPowerMeta(power, row.map_id).shortName} in "${row.name}".`,
        'signin',
      );
      return;
    }
    setJoiningKey(`${row.game_id}_${power}`);
    try {
      await gameBrowserProps.onJoinOrEnterGame(row.game_id, power);
    } catch (err) {
      console.error(err);
    } finally {
      setJoiningKey(null);
    }
  };

  const handleWatch = async (row: LobbyGameRow) => {
    setWatchingGameId(row.game_id);
    try {
      await gameBrowserProps.onWatchGame(row.game_id);
    } catch {
      // onWatchGame surfaces its own toast
    } finally {
      setWatchingGameId((current) =>
        current === row.game_id ? null : current,
      );
    }
  };

  const selectedMyPower = selectedRow
    ? myPowerIn(selectedRow.game_id, gameBrowserProps.myGames, user?.id ?? null)
    : null;
  const isPrivate = joinMode === 'private';
  const showPreview = !isPrivate || Boolean(unlockedSummary);
  const publicSubtitle =
    availableCount === null
      ? undefined
      : availableCount === 0
        ? 'No games available to join'
        : availableCount === 1
          ? '1 game available to join'
          : `${availableCount} games available to join`;

  return (
    <LobbyPageShell
      title={isPrivate ? 'Join Game by ID' : 'Browse Public Games'}
      subtitle={
        isPrivate ? 'Enter a game ID to join or watch.' : publicSubtitle
      }
      testId="join-tab-panel"
      headerActions={
        <div className={styles.headerControls}>
          {isPrivate ? (
            <Button
              variant="secondary"
              className={styles.headerBtn}
              onClick={() => handleModeChange('public')}
              data-testid="join-mode-public"
            >
              <ArrowLeft size={15} aria-hidden="true" />
              <span>Browse Public Games</span>
            </Button>
          ) : (
            <>
              <Button
                variant="secondary"
                data-icon-only="true"
                className={styles.refreshBtn}
                onClick={gameBrowserProps.onRefreshGames}
                disabled={gameBrowserProps.loadingGames}
                aria-busy={gameBrowserProps.loadingGames || undefined}
                aria-label="Refresh public games"
                title="Refresh public games"
                data-testid="game-browser-refresh"
              >
                <RefreshCw
                  size={18}
                  className={
                    gameBrowserProps.loadingGames ? spinIconClass : undefined
                  }
                  data-spinning={
                    gameBrowserProps.loadingGames ? 'true' : undefined
                  }
                  aria-hidden="true"
                />
              </Button>
              <Button
                variant="secondary"
                className={styles.headerBtn}
                onClick={() => handleModeChange('private')}
                data-testid="join-mode-private"
              >
                <KeyRound size={15} aria-hidden="true" />
                <span>Join Game by ID</span>
              </Button>
            </>
          )}
        </div>
      }
    >
      <div
        className={
          isPrivate
            ? `${styles.columns} ${styles.columnsPrivate}`
            : styles.columns
        }
      >
        <div className={styles.panePanel}>
          {isPrivate ? (
            <div className={styles.privatePane}>
              <JoinWithCodeCard
                user={user}
                variant="page"
                {...cardProps}
                setJoinCodeGameId={handleGameIdChange}
                setJoinCodePasscode={handlePasscodeChange}
                unlockedSummary={unlockedSummary}
                unlocking={unlocking}
                unlockError={unlockError}
                onUnlock={() => void handleUnlock()}
              />
            </div>
          ) : (
            <GameBrowser
              variant="page"
              selectedGameId={selectedRow?.game_id ?? null}
              onSelectRow={handleSelectPublicRow}
              onCountChange={setAvailableCount}
              {...gameBrowserProps}
            />
          )}
        </div>

        {showPreview && (
          <div
            className={
              isPrivate
                ? `${styles.rightPane} ${styles.rightPanePrivate}`
                : styles.rightPane
            }
          >
            <JoinGamePreview
              joinMode={joinMode}
              selectedRow={selectedRow}
              unlockedSummary={unlockedSummary}
              myPower={selectedMyPower}
              joiningKey={joiningKey}
              watching={Boolean(
                selectedRow && watchingGameId === selectedRow.game_id,
              )}
              onClaim={(row, power) => void handleClaim(row, power)}
              onWatch={(row) => void handleWatch(row)}
              privatePower={cardProps.joinCodePower}
              privateSignedIn={Boolean(user)}
              privateLoading={cardProps.joinCodeLoading}
              privateAction={cardProps.joinCodeAction}
              onPrivateClaim={() =>
                cardProps.handleJoinCodeSubmit({
                  preventDefault: () => {},
                } as React.FormEvent)
              }
              onPrivateWatch={cardProps.handleWatchClick}
            />
          </div>
        )}
      </div>
    </LobbyPageShell>
  );
};
