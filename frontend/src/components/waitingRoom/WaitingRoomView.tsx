import { ArrowLeft, MessageSquare, X } from 'lucide-react';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { useOverlayFocusEscape } from '../../hooks/useOverlayFocusEscape';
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
import { SidebarBody } from '../ui/SidebarBody';
import chromeStyles from '../ui/SidebarChrome.module.css';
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
 * Seated players can open the room's chat drawer from the header.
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
  const [chatOpen, setChatOpen] = useState(false);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const mySeat = myPowerIn(summary, user);
  const isHost = hostsGame(summary, user);
  const pending = actions.pending;
  // In a draw, players sign up to a pool and Start deals the countries out (#318).
  const draws = drawPending(summary);
  const Seats = draws ? PoolList : SeatList;

  useEffect(() => {
    if (!mySeat) setChatOpen(false);
  }, [mySeat]);

  useOverlayFocusEscape({
    open: Boolean(mySeat && chatOpen),
    focusRef: closeButtonRef,
    onClose: () => setChatOpen(false),
  });

  return (
    <main
      className={cx(styles.waitingPage, scrollbarStyles.thin)}
      data-testid="waiting-room"
    >
      <LobbyPageShell
        title={summary.name}
        subtitle="Waiting room"
        titleTestId="waiting-room-title"
        headerActions={
          <div className={styles.headerActions}>
            {mySeat && (
              <Button
                variant="secondary"
                className={styles.headerBtn}
                onClick={() => setChatOpen((open) => !open)}
                aria-expanded={chatOpen}
                data-testid="waiting-room-chat-toggle"
              >
                <MessageSquare size={16} aria-hidden="true" />
                <span>Chat</span>
              </Button>
            )}
            <Button
              variant="secondary"
              className={styles.headerBtn}
              onClick={onBackToLobby}
              data-testid="waiting-room-back"
            >
              <ArrowLeft size={16} aria-hidden="true" />
              <span>Back to Lobby</span>
            </Button>
          </div>
        }
      >
        <div className={styles.columns}>
          <div className={styles.sections}>
            <NewGameSection title="Invite" testId="waiting-room-invite">
              <InviteCard
                gameId={summary.game_id}
                passcode={passcode}
                isPrivate={Boolean(summary.is_private)}
              />
            </NewGameSection>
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
          </div>
          <StartPanel
            summary={summary}
            timerSettings={timerSettings}
            mySeat={mySeat}
            isHost={isHost}
            starting={pending === 'start'}
            onStart={() => void actions.startGame()}
          />
        </div>
      </LobbyPageShell>

      {mySeat && (
        <div
          className={styles.drawerLayer}
          data-open={chatOpen ? 'true' : 'false'}
          aria-hidden={!chatOpen || undefined}
          inert={!chatOpen || undefined}
        >
          <div
            className={styles.drawerBackdrop}
            role="presentation"
            onClick={() => setChatOpen(false)}
          />
          <aside
            className={cx(chromeStyles.sidebarShell, styles.chatDrawer)}
            data-side="right"
            data-expanded="true"
            aria-label="Waiting room chat"
          >
            <SidebarBody>
              <div className={cx(chromeStyles.panelHeader, styles.chatHeader)}>
                <div className={chromeStyles.panelHeaderTitle}>
                  <MessageSquare
                    size={15}
                    className={chromeStyles.panelHeaderIcon}
                    aria-hidden="true"
                  />
                  <h3>CHAT</h3>
                </div>
                <Button
                  ref={closeButtonRef}
                  variant="ghost"
                  className={chromeStyles.sidebarCollapseToggleBtn}
                  aria-label="Close chat"
                  title="Close chat"
                  onClick={() => setChatOpen(false)}
                  data-testid="waiting-room-chat-close"
                >
                  <X size={14} aria-hidden="true" />
                </Button>
              </div>
              <div className={styles.drawerBody}>
                <WaitingRoomChat
                  gameId={summary.game_id}
                  power={mySeat}
                  participants={summary.participants}
                  noPress={summary.rules?.press === 'none'}
                  drawnSeats={summary.rules?.assignment === 'random'}
                  hideTitle
                />
              </div>
            </SidebarBody>
          </aside>
        </div>
      )}
    </main>
  );
};
