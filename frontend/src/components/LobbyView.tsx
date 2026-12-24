import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import type { PasscodeRequest } from '../hooks/useGameRoute';
import { useLobbyScroll } from '../hooks/useLobbyScroll';
import { getPowerMeta } from '../map/mapPackStore';
import type {
  AuthUser,
  MultiplayerGameSummary,
  Power,
} from '../types/diplomacy';
import {
  filterAndSortMyGames,
  gameUrgency,
  myPowerIn,
} from '../utils/heroGame';
import type { JoinMode, LobbyHomeTab } from './header/LobbyNavTabs';
import styles from './LobbyView.module.css';
import { EmptyGamesPanes } from './lobby/EmptyGamesPanes';
import { GuestLanding } from './lobby/GuestLanding';
import { useJoinWithCodeForm } from './lobby/hooks/useJoinWithCodeForm';
import { JoinGameTab } from './lobby/JoinGameTab';
import { LobbyFooter } from './lobby/LobbyFooter';
import { LobbyGameCard } from './lobby/LobbyGameCard';
import { LobbyPageShell } from './lobby/LobbyPageShell';
import {
  HeroPlaceholder,
  OtherGamesPlaceholder,
} from './lobby/LobbyPlaceholders';
import { PastGamesList } from './lobby/PastGamesList';
import { SandboxesTab } from './lobby/SandboxesTab';

export type LobbyTab = LobbyHomeTab;

interface LobbyViewProps {
  user: AuthUser | null;
  /** The first auth read is done, so a null `user` really is a guest. */
  authReady: boolean;
  games: MultiplayerGameSummary[];
  loadingGames: boolean;
  /** The signed-in player's own games have loaded at least once, so an empty list is real. */
  myGamesLoaded: boolean;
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
  uiSpacing?: 'normal' | 'compact';
}

export const LobbyView: React.FC<LobbyViewProps> = ({
  user,
  authReady,
  games,
  loadingGames,
  myGamesLoaded,
  onRefreshGames,
  onNewSandbox,
  onOpenAuth,
  onAuthSuccess,
  onSkipUsernameSetup,
  onHostGame,
  activeTab: controlledTab,
  onTabChange,
  joinMode: controlledJoinMode,
  onJoinModeChange,
  onJoinOrEnterGame,
  onWatchGame,
  passcodeRequest = null,
  onPasscodeRequestShown,
  onOpenSurrenderModal,
  uiSpacing = 'normal',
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
  const viewAllGames = uiSpacing === 'compact';
  const scroll = useLobbyScroll(activeTab);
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
  const waitingGames = myMultiplayerGames.filter((g) => {
    const urgency = gameUrgency(g, user);
    return urgency !== 'your-move' && urgency !== 'finished';
  });
  const pastGames = myMultiplayerGames.filter(
    (g) => gameUrgency(g, user) === 'finished',
  );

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

    // Every game reaching here holds the player's seat, or is hosted by them, so no passcode is
    // asked for. A host without a seat opens the waiting room to pick one there.
    setEnteringGameId(game.game_id);
    try {
      if (myPowerIn(game, user)) await onJoinOrEnterGame(game.game_id, power);
      else await onWatchGame(game.game_id);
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
      {...scroll}
      className={styles.lobbyContainer}
      data-empty-games={emptyGamesView ? 'true' : undefined}
    >
      {/* Neither the sign-in page nor a lobby until we know who this is (#715). */}
      {!authReady ? (
        <>
          <div
            className={styles.lobbyAuthPending}
            data-testid="lobby-auth-pending"
            aria-busy="true"
          />
          <LobbyFooter />
        </>
      ) : showGuestLanding ? (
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
              title="My Games"
              subtitle={
                <>
                  Welcome, <strong>{user.displayName}</strong>. Jump into a
                  match, host a new one, or join an open lobby.
                </>
              }
              fillHeight={!hasActiveGames}
              testId="games-tab-panel"
              headerTestId="games-tab-header"
            >
              {!myGamesLoaded ? (
                <>
                  <HeroPlaceholder />
                  <OtherGamesPlaceholder />
                </>
              ) : hasActiveGames ? (
                <>
                  <section
                    className={styles.divisionSection}
                    data-testid="games-your-move-section"
                    aria-label="Your Move"
                  >
                    <div className={styles.divisionHeaderRow}>
                      <h2 className={styles.divisionHeading}>Your Move</h2>
                    </div>
                    {viewAllGames ? (
                      yourMoveGames.length > 0 ? (
                        <PastGamesList
                          user={user}
                          games={yourMoveGames}
                          enteringGameId={enteringGameId}
                          testId="all-games-list"
                          wholeRowClickable
                          onEnterGame={(targetGame, power) => {
                            void handlePowerSlotClick(targetGame, power);
                          }}
                        />
                      ) : (
                        <div
                          className={styles.divisionEmpty}
                          data-testid="your-move-empty"
                        >
                          You&apos;re caught up — no games are waiting on your
                          move.
                        </div>
                      )
                    ) : yourMoveGames.length > 0 ? (
                      <div
                        className={styles.yourMoveLayout}
                        data-testid="your-move-layout"
                      >
                        {yourMoveGames.map((game) => (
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
                      <h2 className={styles.divisionHeading}>
                        Waiting For Next Turn
                      </h2>
                      {viewAllGames ? (
                        <PastGamesList
                          user={user!}
                          games={waitingGames}
                          enteringGameId={enteringGameId}
                          testId="waiting-games-list"
                          wholeRowClickable
                          onEnterGame={(targetGame, power) => {
                            void handlePowerSlotClick(targetGame, power);
                          }}
                        />
                      ) : (
                        <div
                          className={styles.yourMoveLayout}
                          data-testid="waiting-games-layout"
                        >
                          {waitingGames.map((game) => (
                            <LobbyGameCard
                              key={game.game_id}
                              user={user!}
                              game={game}
                              entering={enteringGameId === game.game_id}
                              onEnterGame={handlePowerSlotClick}
                              onOpenSurrenderModal={onOpenSurrenderModal}
                            />
                          ))}
                        </div>
                      )}
                    </section>
                  )}

                  {pastGames.length > 0 && (
                    <section
                      className={styles.divisionSection}
                      data-testid="games-past-section"
                      aria-label="Past Games"
                    >
                      <h2 className={styles.divisionHeading}>Past Games</h2>
                      <PastGamesList
                        user={user}
                        games={pastGames}
                        enteringGameId={enteringGameId}
                        onEnterGame={(targetGame, power) => {
                          void handlePowerSlotClick(targetGame, power);
                        }}
                      />
                    </section>
                  )}
                </>
              ) : (
                <EmptyGamesPanes
                  onJoinGame={() => setActiveTab('join')}
                  onHostGame={onHostGame}
                  onNewSandbox={
                    mySandboxes.length > 0
                      ? () => setActiveTab('sandboxes')
                      : onNewSandbox
                  }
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
              uiSpacing={uiSpacing}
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
