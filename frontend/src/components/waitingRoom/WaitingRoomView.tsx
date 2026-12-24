import { ArrowLeft } from 'lucide-react';
import type React from 'react';
import type { WaitingRoomActions } from '../../hooks/useWaitingRoom';
import type {
  AuthUser,
  MultiplayerGameSummary,
  Power,
  TimerSettings,
} from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import { myPowerIn } from '../../utils/heroGame';
import { drawPending, hostsGame } from '../../utils/waitingRoom';
import { BannedPlayersList } from '../admin/BannedPlayersList';
import { LobbyPageShell } from '../lobby/LobbyPageShell';
import { NewGameSection } from '../newGame/sections/NewGameSection';
import { Button } from '../ui/Button';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import { InviteCard } from './InviteCard';
import { PoolList } from './PoolList';
import { SeatList } from './SeatList';
import { StartPanel } from './StartPanel';
import { WaitingRoomChat } from './WaitingRoomChat';
import styles from './WaitingRoomView.module.css';

export interface WaitingRoomViewProps {
  summary: MultiplayerGameSummary;
  /** The match's pace, from its board once loaded (#436). */
  timerSettings?: TimerSettings | null;
  user: AuthUser | null;
  /** A private game's passcode, when this player typed or set it. */
  passcode: string | null;
  actions: WaitingRoomActions;
  onClaim: (power: Power) => void;
  onBackToLobby: () => void;
}

/**
 * `/game/<id>` before the host presses Start: who holds which country, the link to invite more,
 * and the starting board. Uses the same `LobbyPageShell` and unboxed two-column layout as `/new`.
 */
export const WaitingRoomView: React.FC<WaitingRoomViewProps> = ({
  summary,
  timerSettings = null,
  user,
  passcode,
  actions,
  onClaim,
  onBackToLobby,
}) => {
  const mySeat = myPowerIn(summary, user);
  const isHost = hostsGame(summary, user);
  const pending = actions.pending;
  // In a draw, players sign up to a pool and Start deals the countries out (#318).
  const draws = drawPending(summary);
  const Seats = draws ? PoolList : SeatList;

  const subtitle = isHost
    ? draws
      ? `${mySeat ? 'Invite' : 'Sign up, and invite'} your players. Once the pool is full, start the game to draw the countries.`
      : mySeat
        ? 'Invite your players, then start the game.'
        : 'Pick your country, invite your players, then start the game.'
    : draws
      ? 'Countries are drawn at random when the host starts the game.'
      : 'The game starts when the host is ready.';

  return (
    <main
      className={cx(styles.waitingPage, scrollbarStyles.thin)}
      data-testid="waiting-room"
    >
      <LobbyPageShell
        title={summary.name}
        titleTestId="waiting-room-title"
        subtitle={subtitle}
        headerActions={
          <Button
            variant="secondary"
            onClick={onBackToLobby}
            data-testid="waiting-room-back"
          >
            <ArrowLeft size={16} aria-hidden="true" />
            <span>Back to Lobby</span>
          </Button>
        }
      >
        <div className={styles.columns}>
          <div className={styles.sections}>
            <NewGameSection
              title={draws ? 'Pool' : 'Players'}
              testId="waiting-room-players"
            >
              <Seats
                summary={summary}
                mySeat={mySeat}
                isHost={isHost}
                pendingAction={pending !== 'start' ? pending : null}
                onClaim={onClaim}
                onLeave={(power) => void actions.leave(power)}
                onKick={(power) => void actions.kickPlayer(power)}
                onBan={(power) => void actions.banPlayer(power)}
              />
            </NewGameSection>
            {isHost && actions.bans.length > 0 && (
              <NewGameSection title="Banned Players" testId="waiting-room-bans">
                <BannedPlayersList
                  bans={actions.bans}
                  pendingUserId={
                    pending?.startsWith('unban:')
                      ? pending.slice('unban:'.length)
                      : null
                  }
                  onUnban={(userId) => void actions.unbanPlayer(userId)}
                />
              </NewGameSection>
            )}
            <NewGameSection title="Invite" testId="waiting-room-invite">
              <InviteCard
                gameId={summary.game_id}
                passcode={passcode}
                isPrivate={Boolean(summary.is_private)}
              />
            </NewGameSection>
          </div>
          <StartPanel
            summary={summary}
            timerSettings={timerSettings}
            mySeat={mySeat}
            isHost={isHost}
            starting={pending === 'start'}
            onStart={() => void actions.startGame()}
          >
            {mySeat && (
              <WaitingRoomChat
                gameId={summary.game_id}
                power={mySeat}
                participants={summary.participants}
                noPress={summary.rules?.press === 'none'}
                drawnSeats={summary.rules?.assignment === 'random'}
              />
            )}
          </StartPanel>
        </div>
      </LobbyPageShell>
    </main>
  );
};
