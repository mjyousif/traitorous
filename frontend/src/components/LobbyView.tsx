import type React from 'react';
import { useEffect, useState } from 'react';
import type { PasscodeRequest } from '../hooks/useGameRoute';
import { getPowerMeta } from '../map/mapPackStore';
import type {
  AuthUser,
  MultiplayerGameSummary,
  Power,
} from '../types/diplomacy';
import {
  filterAndSortMyGames,
  myPowerIn,
  pickHeroGame,
} from '../utils/heroGame';
import { PRIVACY_PATH, TERMS_PATH } from '../utils/viewMode';
import { VersionBadge } from './header/VersionBadge';
import styles from './LobbyView.module.css';
import { FeaturedGameHero } from './lobby/FeaturedGameHero';
import { GameBrowser } from './lobby/GameBrowser';
import { GuestLanding } from './lobby/GuestLanding';
import { useJoinWithCodeForm } from './lobby/hooks/useJoinWithCodeForm';
import { JoinWithCodeCard } from './lobby/JoinWithCodeCard';
import { LobbyActionRow } from './lobby/LobbyActionRow';
import { LobbyFormDialog } from './lobby/LobbyFormDialog';
import { LobbyHero } from './lobby/LobbyHero';
import {
  HeroPlaceholder,
  OtherGamesPlaceholder,
} from './lobby/LobbyPlaceholders';
import { MyGamesSection } from './lobby/MyGamesSection';
import { OtherGamesStrip } from './lobby/OtherGamesStrip';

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
  /** Opens the new game page. */
  onHostGame: () => void;
  onJoinOrEnterGame: (
    gameId: string,
    power: Power,
    passcode?: string,
  ) => Promise<void>;
  /** Opens a match to watch without a seat; rejects (after a toast) when it cannot be. */
  onWatchGame: (gameId: string, passcode?: string) => Promise<void>;
  /** A private match's link opened with no passcode: Join with code opens to ask for it. */
  passcodeRequest?: PasscodeRequest | null;
  onPasscodeRequestShown?: () => void;
  onOpenStudio?: () => void;
  onOpenSurrenderModal: (game: MultiplayerGameSummary, power: Power) => void;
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
  onJoinOrEnterGame,
  onWatchGame,
  passcodeRequest = null,
  onPasscodeRequestShown,
  onOpenStudio,
  onOpenSurrenderModal,
}) => {
  // Join with code opens as a dialog from the action row; Host game opens the new game page.
  const [joinOpen, setJoinOpen] = useState(false);
  const [enteringGameId, setEnteringGameId] = useState<string | null>(null);
  const closeDialog = () => setJoinOpen(false);
  const join = useJoinWithCodeForm({
    user,
    onOpenAuth,
    onJoinOrEnterGame,
    onWatchGame,
    onDone: closeDialog,
  });
  // Join with code, with the Game ID from the link filled in.
  useEffect(() => {
    if (!passcodeRequest) return;
    join.prefill(passcodeRequest.gameId);
    setJoinOpen(true);
    onPasscodeRequestShown?.();
  }, [passcodeRequest]);

  // The user's active games (including unwitnessed & <24h grace); public games are in the browser
  const myGames = filterAndSortMyGames(games, user);
  // The game that most needs the player takes the top of the page; the rest sit in the strip.
  const heroGame = pickHeroGame(myGames, user);
  const otherGames = myGames.filter((g) => g !== heroGame);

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
      {/* Neither the sign-in page nor a lobby until we know who this is (#715). */}
      {!authReady ? (
        <div
          className={styles.lobbyAuthPending}
          data-testid="lobby-auth-pending"
          aria-busy="true"
        />
      ) : !user || user.needsUsernameSetup ? (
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
          {!myGamesLoaded ? (
            <HeroPlaceholder />
          ) : heroGame ? (
            <FeaturedGameHero
              user={user}
              game={heroGame}
              entering={enteringGameId === heroGame.game_id}
              onEnterGame={handlePowerSlotClick}
              onOpenSurrenderModal={onOpenSurrenderModal}
            />
          ) : (
            <LobbyHero
              user={user}
              onNewSandbox={onNewSandbox}
              onOpenAuth={onOpenAuth}
            />
          )}

          <div className={styles.lobbyMainGrid} data-testid="lobby-main-grid">
            {/* The player's other games, the Host and Join buttons, then the public game browser */}
            <div
              className={styles.lobbyGamesColumn}
              data-testid="lobby-games-column"
            >
              {!myGamesLoaded ? (
                <OtherGamesPlaceholder />
              ) : myGames.length > 0 ? (
                <OtherGamesStrip
                  user={user}
                  games={otherGames}
                  enteringGameId={enteringGameId}
                  onEnterGame={handlePowerSlotClick}
                  onOpenSurrenderModal={onOpenSurrenderModal}
                  onNewSandbox={onNewSandbox}
                />
              ) : (
                <MyGamesSection user={user} onOpenAuth={onOpenAuth} />
              )}
              <LobbyActionRow
                onOpenStudio={onOpenStudio}
                onHostGame={onHostGame}
                onJoinWithCode={() => {
                  join.clearError();
                  setJoinOpen(true);
                }}
              />

              <GameBrowser
                user={user}
                myGames={myGames}
                refreshSignal={games}
                loadingGames={loadingGames}
                onRefreshGames={onRefreshGames}
                onOpenAuth={onOpenAuth}
                onJoinOrEnterGame={onJoinOrEnterGame}
                onWatchGame={onWatchGame}
              />
            </div>
          </div>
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

      {joinOpen && (
        <LobbyFormDialog
          label="Join with code"
          testId="join-with-code-dialog"
          onClose={closeDialog}
        >
          <JoinWithCodeCard user={user} {...join.card} />
        </LobbyFormDialog>
      )}
    </div>
  );
};
