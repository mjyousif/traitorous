import { KeyRound, PlusCircle } from 'lucide-react';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import type { PasscodeRequest } from '../hooks/useGameRoute';
import { getPowerMeta } from '../map/mapPackStore';
import type {
  AuthUser,
  MultiplayerGameSummary,
  Power,
} from '../types/diplomacy';
import { filterAndSortMyGames, gameUrgency } from '../utils/heroGame';
import type { JoinMode, LobbyHomeTab } from './header/LobbyNavTabs';
import styles from './LobbyView.module.css';
import { EmptyGamesPanes } from './lobby/EmptyGamesPanes';
import { FeaturedGameHero } from './lobby/FeaturedGameHero';
import { GuestLanding } from './lobby/GuestLanding';
import { useJoinWithCodeForm } from './lobby/hooks/useJoinWithCodeForm';
import { JoinGameTab } from './lobby/JoinGameTab';
import { LobbyFooter } from './lobby/LobbyFooter';
import { LobbyGameCard } from './lobby/LobbyGameCard';
import { LobbyPageShell } from './lobby/LobbyPageShell';
import { OtherGamesStrip } from './lobby/OtherGamesStrip';
import { SandboxesTab } from './lobby/SandboxesTab';
import { Button } from './ui/Button';

export type LobbyTab = LobbyHomeTab;

interface LobbyViewProps {
  user: AuthUser | null;
  games: MultiplayerGameSummary[];
  loadingGames: boolean;
  onRefreshGames: () => void;
  onNewSandbox?: () => void;
  onOpenAuth: (reason?: string, tab?: 'signin' | 'signup') => void;
  onAuthSuccess?: (user: AuthUser, message?: string) => void;
  onSkipUsernameSetup?: () => void;
  /** Controlled active homepage tab (from the top bar); defaults to 'games'. */
  activeTab?: LobbyHomeTab;
  onTabChange?: (tab: LobbyHomeTab) => void;
  /** Controlled Join sub-mode ('public' | 'private'); defaults to 'public'. */
  joinMode?: JoinMode;
  onJoinModeChange?: (mode: JoinMode) => void;
  /** Opens the new game page. */
  onHostGame?: () => void;
  onJoinOrEnterGame: (
    gameId: string,
    power: Power,
    passcode?: string,
  ) => Promise<void>;
  /** Opens a match to watch without a seat; rejects (after a toast) when it cannot be. */
  onWatchGame: (gameId: string, passcode?: string) => Promise<void>;
  /** A private match's link opened with no passcode: Join tab opens in Private mode. */
  passcodeRequest?: PasscodeRequest | null;
  onPasscodeRequestShown?: () => void;
  onOpenStudio?: () => void;
  onOpenSurrenderModal: (game: MultiplayerGameSummary, power: Power) => void;
}

export const LobbyView: React.FC<LobbyViewProps> = ({
  user,
  games,
  loadingGames,
  onRefreshGames,
  onNewSandbox,
  onOpenAuth,
  onAuthSuccess,
  onSkipUsernameSetup,
  activeTab: controlledTab,
  onTabChange,
  joinMode: controlledJoinMode,
  onJoinModeChange,
  onHostGame,
  onJoinOrEnterGame,
  onWatchGame,
  passcodeRequest = null,
  onPasscodeRequestShown,
  onOpenSurrenderModal,
}) => {
  const [uncontrolledTab, setUncontrolledTab] = useState<LobbyHomeTab>('games');
  const [uncontrolledJoinMode, setUncontrolledJoinMode] =
    useState<JoinMode>('public');
  const activeTab = controlledTab ?? uncontrolledTab;
  const joinMode = controlledJoinMode ?? uncontrolledJoinMode;

  const setActiveTab = (next: LobbyHomeTab) => {
    if (next === 'join') join.clearError();
    onTabChange?.(next);
    if (controlledTab === undefined) {
      setUncontrolledTab(next);
    }
  };

  const setJoinMode = (next: JoinMode) => {
    if (next === 'private') join.clearError();
    onJoinModeChange?.(next);
    if (controlledJoinMode === undefined) {
      setUncontrolledJoinMode(next);
    }
  };

  const [enteringGameId, setEnteringGameId] = useState<string | null>(null);
  const join = useJoinWithCodeForm({
    user,
    onOpenAuth,
    onJoinOrEnterGame,
    onWatchGame,
    onDone: () => setActiveTab('games'),
  });

  const prevTabRef = useRef(activeTab);
  if (prevTabRef.current !== activeTab) {
    prevTabRef.current = activeTab;
    if (activeTab === 'join') {
      join.clearError();
    }
  }

  // Switch to Join (Private) with the Game ID from a private link pre-filled.
  useEffect(() => {
    if (!passcodeRequest) return;
    join.prefill(passcodeRequest.gameId);
    setJoinMode('private');
    setActiveTab('join');
    onPasscodeRequestShown?.();
  }, [passcodeRequest]);

  // Split the user's active games from their saved sandboxes so each lives in its own tab.
  const myGames = filterAndSortMyGames(games, user);
  const myMultiplayerGames = myGames.filter((g) => !g.is_sandbox);
  const mySandboxes = myGames.filter((g) => g.is_sandbox);
  const showGuestLanding = !user || Boolean(user.needsUsernameSetup);
  const hasActiveGames = Boolean(
    user && !user.needsUsernameSetup && myMultiplayerGames.length > 0,
  );
  const emptyGamesView =
    !showGuestLanding && activeTab === 'games' && !hasActiveGames;

  const yourMoveGames = myMultiplayerGames.filter(
    (g) => gameUrgency(g, user) === 'your-move',
  );
  const waitingGames = myMultiplayerGames.filter(
    (g) => gameUrgency(g, user) !== 'your-move',
  );
  const yourMoveHero = yourMoveGames[0] ?? null;
  const moreYourMoveGames = yourMoveGames.slice(1);

  const handlePowerSlotClick = async (
    game: MultiplayerGameSummary,
    power: Power,
  ) => {
    if (!user) {
      onOpenAuth(
        `Sign in or create an account to claim ${getPowerMeta(power).shortName} in "${game.name}".`,
        'signin',
      );
      return;
    }

    // Every game reaching here holds the player's seat, so no passcode is asked for.
    setEnteringGameId(game.game_id);
    try {
      await onJoinOrEnterGame(game.game_id, power);
    } catch (err) {
      console.error(err);
    } finally {
      setEnteringGameId((current) =>
        current === game.game_id ? null : current,
      );
    }
  };

  return (
    <div
      className={styles.lobbyContainer}
      data-empty-games={emptyGamesView ? 'true' : undefined}
    >
      {showGuestLanding ? (
        <>
          <GuestLanding
            pendingUser={user?.needsUsernameSetup ? user : null}
            onSkipUsernameSetup={onSkipUsernameSetup}
            loadingGames={loadingGames}
            onRefreshGames={onRefreshGames}
            onOpenAuth={onOpenAuth}
            onAuthSuccess={onAuthSuccess}
            onJoinOrEnterGame={onJoinOrEnterGame}
            onWatchGame={onWatchGame}
          />
          <LobbyFooter />
        </>
      ) : (
        <>
          {activeTab === 'games' && (
            <LobbyPageShell
              title="Games"
              subtitle={
                user ? (
                  <>
                    Welcome back, <strong>{user.displayName}</strong>. Jump into
                    a match, host a new one, or join an open lobby.
                  </>
                ) : (
                  'Jump into a match, host a new game, or join an open lobby.'
                )
              }
              fillHeight={!hasActiveGames}
              testId="games-tab-panel"
              headerTestId="games-tab-header"
              headerActions={
                hasActiveGames ? (
                  <>
                    <Button
                      variant="secondary"
                      className={styles.headerCta}
                      data-testid="btn-join-game"
                      onClick={() => setActiveTab('join')}
                    >
                      <KeyRound size={18} aria-hidden="true" />
                      <span>Join Game</span>
                    </Button>
                    {onHostGame && (
                      <Button
                        variant="primary"
                        className={styles.headerCta}
                        data-testid="btn-host-game"
                        onClick={onHostGame}
                      >
                        <PlusCircle size={18} aria-hidden="true" />
                        <span>Host Game</span>
                      </Button>
                    )}
                  </>
                ) : undefined
              }
            >
              {user && myMultiplayerGames.length > 0 ? (
                <>
                  <section
                    className={styles.divisionSection}
                    data-testid="games-your-move-section"
                    aria-label="Your Move"
                  >
                    <h2 className={styles.divisionHeading}>Your Move</h2>
                    {yourMoveHero ? (
                      <div
                        className={styles.yourMoveLayout}
                        data-solo={
                          moreYourMoveGames.length === 0 ? 'true' : undefined
                        }
                        data-testid="your-move-layout"
                      >
                        <FeaturedGameHero
                          user={user}
                          game={yourMoveHero}
                          entering={enteringGameId === yourMoveHero.game_id}
                          className={styles.yourMoveHero}
                          onEnterGame={handlePowerSlotClick}
                          onOpenSurrenderModal={onOpenSurrenderModal}
                        />
                        {moreYourMoveGames.map((game) => (
                          <LobbyGameCard
                            key={game.game_id}
                            user={user}
                            game={game}
                            entering={enteringGameId === game.game_id}
                            onEnterGame={handlePowerSlotClick}
                            onOpenSurrenderModal={onOpenSurrenderModal}
                          />
                        ))}
                      </div>
                    ) : (
                      <div
                        className={styles.divisionEmpty}
                        data-testid="your-move-empty"
                      >
                        You&apos;re caught up — no games are waiting on your
                        move.
                      </div>
                    )}
                  </section>

                  {waitingGames.length > 0 && (
                    <section
                      className={styles.divisionSection}
                      data-testid="games-waiting-section"
                      aria-label="Waiting For Next Turn"
                    >
                      <OtherGamesStrip
                        user={user}
                        games={waitingGames}
                        heading="Waiting For Next Turn"
                        testId="waiting-games-strip"
                        enteringGameId={enteringGameId}
                        onEnterGame={handlePowerSlotClick}
                        onOpenSurrenderModal={onOpenSurrenderModal}
                      />
                    </section>
                  )}
                </>
              ) : (
                <EmptyGamesPanes
                  onJoinGame={() => setActiveTab('join')}
                  onHostGame={onHostGame}
                  onNewSandbox={onNewSandbox}
                />
              )}
            </LobbyPageShell>
          )}

          {activeTab === 'sandboxes' && (
            <SandboxesTab
              user={user}
              sandboxes={mySandboxes}
              enteringGameId={enteringGameId}
              onNewSandbox={onNewSandbox}
              onOpenAuth={onOpenAuth}
              onEnterGame={handlePowerSlotClick}
              onOpenSurrenderModal={onOpenSurrenderModal}
            />
          )}

          {activeTab === 'join' && (
            <JoinGameTab
              user={user}
              joinMode={joinMode}
              onJoinModeChange={setJoinMode}
              gameBrowserProps={{
                user,
                myGames: myMultiplayerGames,
                refreshSignal: games,
                loadingGames,
                onRefreshGames,
                onOpenAuth,
                onJoinOrEnterGame,
                onWatchGame,
              }}
              {...join.card}
            />
          )}
        </>
      )}
    </div>
  );
};
