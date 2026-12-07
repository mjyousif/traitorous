import { ArrowLeft, Link2, Users } from 'lucide-react';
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
import { drawPending } from '../../utils/waitingRoom';
import page from '../newGame/NewGamePage.module.css';
import { NewGameSection } from '../newGame/sections/NewGameSection';
import { Button } from '../ui/Button';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import { InviteCard } from './InviteCard';
import { PoolList } from './PoolList';
import { SeatList } from './SeatList';
import { StartPanel } from './StartPanel';
import { WaitingRoomChat } from './WaitingRoomChat';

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
 * and the starting board. Laid out like the new game page. When the host starts the game, the
 * board replaces this page for everyone (the game socket brings the new status).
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
  const isHost = Boolean(mySeat && mySeat === summary.host_power);
  const pending = actions.pending;
  // In a draw, players sign up to a pool and Start deals the countries out (#318).
  const draws = drawPending(summary);
  const Seats = draws ? PoolList : SeatList;

  return (
    <main
      className={cx(page.page, scrollbarStyles.thin)}
      data-testid="waiting-room"
    >
      <div className={page.inner}>
        <div className={page.topRow}>
          <Button
            variant="ghost"
            size="sm"
            onClick={onBackToLobby}
            data-testid="waiting-room-back"
          >
            <ArrowLeft size={14} />
            <span>Back to Lobby</span>
          </Button>
        </div>
        <header className={page.header}>
          <h1 className={page.title} data-testid="waiting-room-title">
            {summary.name}
          </h1>
          <p className={page.lead}>
            {isHost
              ? draws
                ? 'Invite your players. Once the pool is full, start the game to draw the countries.'
                : 'Invite your players, then start the game.'
              : draws
                ? 'Countries are drawn at random when the host starts the game.'
                : 'The game starts when the host is ready.'}
          </p>
        </header>

        <div className={page.columns}>
          <div className={page.form}>
            <NewGameSection
              title={draws ? 'Pool' : 'Players'}
              icon={<Users size={18} />}
              testId="waiting-room-players"
            >
              <Seats
                summary={summary}
                mySeat={mySeat}
                isHost={isHost}
                pendingPower={pending !== 'start' ? pending : null}
                onClaim={onClaim}
                onLeave={(power) => void actions.leave(power)}
                onRemove={(power) => void actions.removePlayer(power)}
              />
            </NewGameSection>
            <NewGameSection
              title="Invite"
              icon={<Link2 size={18} />}
              testId="waiting-room-invite"
            >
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
      </div>
    </main>
  );
};
