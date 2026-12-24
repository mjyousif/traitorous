import { Globe, KeyRound, RefreshCw } from 'lucide-react';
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
import { SegmentedControl, type SegmentedOption } from '../ui/SegmentedControl';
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

const JOIN_MODE_OPTIONS: readonly SegmentedOption<JoinMode>[] = [
  {
    value: 'public',
    label: 'Public',
    icon: <Globe size={14} aria-hidden="true" />,
    testId: 'join-mode-public',
  },
  {
    value: 'private',
    label: 'Private',
    icon: <KeyRound size={14} aria-hidden="true" />,
    testId: 'join-mode-private',
  },
];

export interface JoinGameTabProps extends JoinWithCodeCardProps {
  user: AuthUser | null;
  joinMode: JoinMode;
  onJoinModeChange: (mode: JoinMode) => void;
  gameBrowserProps: GameBrowserProps;
}

/**
 * Two-pane Join view (`/join`): Public / Private selector and icon-only Refresh
 * in the top right, list or join-by-code form on the left, "At a glance" preview on the right.
 */
export const JoinGameTab: React.FC<JoinGameTabProps> = ({
  user,
  joinMode,
  onJoinModeChange,
  gameBrowserProps,
  ...cardProps
}) => {
  const [selectedRow, setSelectedRow] = useState<LobbyGameRow | null>(null);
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
      const res = await apiFetch(`/games/${encodeURIComponent(gid)}`, {
        passcode: pw || null,
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          detail?: string;
        } | null;
        setUnlockError(
          body?.detail ??
            (res.status === 404
              ? 'Game not found. Check the Game ID.'
              : 'Could not unlock this game.'),
        );
        return;
      }
      const summary = (await res.json()) as MultiplayerGameSummary;
      if (summary.has_passcode && !summary.created_by) {
        setUnlockError('Incorrect passcode.');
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

  const showPreview = joinMode === 'public' || Boolean(unlockedSummary);

  return (
    <LobbyPageShell
      title={joinMode === 'public' ? 'Join Public Game' : 'Join Private Game'}
      testId="join-tab-panel"
      headerActions={
        <div className={styles.headerControls}>
          {joinMode === 'public' && (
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
          )}
          <SegmentedControl
            value={joinMode}
            onChange={handleModeChange}
            options={JOIN_MODE_OPTIONS}
            ariaLabel="Join game visibility"
            testId="join-mode-control"
            className={styles.modeControl}
          />
        </div>
      }
    >
      <div className={showPreview ? styles.columns : styles.panePanel}>
        <div className={styles.panePanel}>
          {joinMode === 'public' ? (
            <GameBrowser
              variant="page"
              selectedGameId={selectedRow?.game_id ?? null}
              onSelectRow={setSelectedRow}
              {...gameBrowserProps}
            />
          ) : (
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
          )}
        </div>

        {showPreview && (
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
        )}
      </div>
    </LobbyPageShell>
  );
};
