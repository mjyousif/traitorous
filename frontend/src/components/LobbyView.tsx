import { Clock, Play } from 'lucide-react';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import type { PasscodeRequest } from '../hooks/useGameRoute';
import { getPowerMeta } from '../map/mapPackStore';
import type {
  AuthUser,
  MultiplayerGameSummary,
  Power,
} from '../types/diplomacy';
import {
  describeMyGame,
  filterAndSortMyGames,
  gameUrgency,
} from '../utils/heroGame';
import { PRIVACY_PATH, TERMS_PATH } from '../utils/viewMode';
import type { JoinMode, LobbyHomeTab } from './header/LobbyNavTabs';
import { VersionBadge } from './header/VersionBadge';
import styles from './LobbyView.module.css';
import { FeaturedGameHero } from './lobby/FeaturedGameHero';
import { GameActionsMenu } from './lobby/GameActionsMenu';
import { GuestLanding } from './lobby/GuestLanding';
import { useJoinWithCodeForm } from './lobby/hooks/useJoinWithCodeForm';
import { JoinGameTab } from './lobby/JoinGameTab';
import { LobbyHero } from './lobby/LobbyHero';
import { LobbyPageShell } from './lobby/LobbyPageShell';
import { MiniMap } from './lobby/MiniMap';
import { MyGamesSection } from './lobby/MyGamesSection';
import { OtherGamesStrip } from './lobby/OtherGamesStrip';
import { SandboxesTab } from './lobby/SandboxesTab';
import { Button } from './ui/Button';
import { PowerFlag } from './ui/PowerFlag';
import { Spinner } from './ui/Spinner';
import { StatusBadge } from './ui/StatusBadge';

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
    <div className={styles.lobbyContainer}>
      {!user || user.needsUsernameSetup ? (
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
      ) : (
        <>
          {activeTab === 'games' && (
            <LobbyPageShell
              title="My Games"
              subtitle="Resume your active campaigns or check on games waiting for the next turn."
              testId="games-tab-panel"
              headerTestId="games-tab-header"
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
                      onEnterGame={handlePowerSlotClick}
                      onOpenSurrenderModal={onOpenSurrenderModal}
                    />
                    {moreYourMoveGames.length > 0 && (
                      <div
                        className={styles.moreMovesGrid}
                        data-testid="more-moves-grid"
                      >
                        {moreYourMoveGames.map((game) => {
                          const copy = describeMyGame(game, user);
                          const due = deadlineLabel(game.deadline, Date.now());
                          return (
                            <article
                              key={game.game_id}
                              className={styles.moreMovesCard}
                              data-testid="my-game-card"
                              data-urgency={copy.urgency}
                            >
                              <div className={styles.moreMovesThumb}>
                                <MiniMap
                                  mapId={game.map_id}
                                  board={game.board}
                                  viewerPower={copy.power}
                                  showUnits={false}
                                  label={`Board of ${game.name}`}
                                />
                              </div>
                              <div className={styles.moreMovesBody}>
                                <StatusBadge
                                  status={copy.urgency}
                                  size="sm"
                                  testId="my-game-status"
                                >
                                  {copy.status}
                                </StatusBadge>
                                <h3
                                  className={styles.moreMovesName}
                                  data-testid="my-game-name"
                                >
                                  {game.name}
                                </h3>
                                <p className={styles.moreMovesMeta}>
                                  <PowerFlag
                                    power={copy.power}
                                    mapId={game.map_id}
                                    width={18}
                                    height={12}
                                  />
                                  <span>{copy.turn}</span>
                                </p>
                                {due && (
                                  <p
                                    className={styles.moreMovesMeta}
                                    data-testid="my-game-due"
                                  >
                                    <Clock size={13} aria-hidden="true" />
                                    <span>{due}</span>
                                  </p>
                                )}
                              </div>
                              <div className={styles.moreMovesActions}>
                                <Button
                                  variant="secondary"
                                  className={styles.moreMovesEnter}
                                  disabled={enteringGameId === game.game_id}
                                  onClick={() =>
                                    handlePowerSlotClick(game, copy.power)
                                  }
                                >
                                  {enteringGameId === game.game_id ? (
                                    <Spinner size={13} />
                                  ) : (
                                    <Play size={13} />
                                  )}
                                  <span>
                                    {enteringGameId === game.game_id
                                      ? 'Entering...'
                                      : copy.enterLabel}
                                  </span>
                                </Button>
                                <GameActionsMenu
                                  gameName={game.name}
                                  leaveLabel={copy.leaveLabel}
                                  onLeave={() =>
                                    onOpenSurrenderModal(game, copy.power)
                                  }
                                />
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ) : (
                  <div
                    className={styles.divisionEmpty}
                    data-testid="your-move-empty"
                  >
                    You&apos;re caught up — no games are waiting on your move.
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
            <>
              <LobbyHero
                user={user}
                onNewSandbox={onNewSandbox}
                onOpenAuth={onOpenAuth}
              />
              <div
                className={styles.lobbyMainGrid}
                data-testid="lobby-main-grid"
              >
                <div
                  className={styles.lobbyGamesColumn}
                  data-testid="lobby-games-column"
                >
                  <MyGamesSection user={user} onOpenAuth={onOpenAuth} />
                </div>
              </div>
            </>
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

      {/* FOOTER BAR */}
      <footer className={styles.lobbyFooterBar} data-testid="lobby-footer">
        <div className={styles.lobbyFooterCopy}>
          <span className={styles.lobbyFooterTagline}>Traitorous</span>
          <span className={styles.lobbyFooterDisclaimer}>
            Independent fan project. Diplomacy is a registered trademark of
            Hasbro, Inc. Not affiliated with Hasbro, Inc. or Renegade Game
            Studios.
          </span>
        </div>
        <div className={styles.lobbyFooterLinks}>
          <a
            href={PRIVACY_PATH}
            className={styles.lobbyFooterLink}
            data-testid="lobby-footer-privacy"
          >
            Privacy Policy
          </a>
          <a
            href={TERMS_PATH}
            className={styles.lobbyFooterLink}
            data-testid="lobby-footer-terms"
          >
            Terms of Service
          </a>
          <VersionBadge />
        </div>
      </footer>
    </div>
  );
};
