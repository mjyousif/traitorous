import { FlaskConical, Lock, Play } from 'lucide-react';
import type React from 'react';
import type {
  AuthUser,
  MultiplayerGameSummary,
  Power,
} from '../../types/diplomacy';
import { describeMyGame } from '../../utils/heroGame';
import { Button } from '../ui/Button';
import { PowerFlag } from '../ui/PowerFlag';
import { Spinner } from '../ui/Spinner';
import { StatusBadge } from '../ui/StatusBadge';
import { GameActionsMenu } from './GameActionsMenu';
import { LobbyPageShell } from './LobbyPageShell';
import sectionStyles from './LobbySection.module.css';
import { MiniMap } from './MiniMap';
import styles from './SandboxesTab.module.css';

export interface SandboxesTabProps {
  user: AuthUser | null;
  sandboxes: MultiplayerGameSummary[];
  nowMs?: number;
  enteringGameId?: string | null;
  onNewSandbox?: () => void;
  onOpenAuth: (reason?: string, tab?: 'signin' | 'signup') => void;
  onEnterGame: (game: MultiplayerGameSummary, power: Power) => void;
  onOpenSurrenderModal: (game: MultiplayerGameSummary, power: Power) => void;
}

/**
 * The Sandboxes page on the homepage: create a new tactical sandbox or resume/delete saved ones.
 */
export const SandboxesTab: React.FC<SandboxesTabProps> = ({
  user,
  sandboxes,
  nowMs = Date.now(),
  enteringGameId = null,
  onNewSandbox,
  onOpenAuth,
  onEnterGame,
  onOpenSurrenderModal,
}) => {
  return (
    <LobbyPageShell
      title="Sandboxes"
      subtitle="Switch freely between all Great Powers, plot moves for any nation, and test bounces, supports, and convoy chains without affecting a live match."
      testId="sandboxes-tab-panel"
      headerActions={
        onNewSandbox ? (
          <Button
            variant="primary"
            data-testid="btn-new-sandbox"
            onClick={onNewSandbox}
          >
            <FlaskConical size={16} />
            <span>New Sandbox</span>
          </Button>
        ) : undefined
      }
    >
      {!user ? (
        <section className={sectionStyles.lobbySection}>
          <div className={sectionStyles.lobbyEmptyBox} data-variant="locked">
            <Lock size={22} />
            <div>
              <strong>Sign In to Save Sandboxes</strong>
              <p>
                You can launch a solo sandbox right away, or sign in to save
                tactical studies to your account and resume them later.
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onOpenAuth(undefined, 'signin')}
            >
              Sign In
            </Button>
          </div>
        </section>
      ) : sandboxes.length === 0 ? (
        <div className={styles.emptyState} data-testid="sandboxes-empty">
          <FlaskConical size={32} className={styles.emptyIcon} />
          <h2 className={styles.emptyTitle}>No Saved Sandboxes Yet</h2>
          <p className={styles.emptyDesc}>
            Start a fresh sandbox to experiment with openings, adjudicate
            hypothetical turns, and save your board studies for later.
          </p>
          {onNewSandbox && (
            <Button
              variant="primary"
              data-testid="sandboxes-empty-new-btn"
              onClick={onNewSandbox}
            >
              <FlaskConical size={16} />
              <span>Create Your First Sandbox</span>
            </Button>
          )}
        </div>
      ) : (
        <div className={styles.grid} data-testid="sandboxes-grid">
          {sandboxes.map((game) => {
            const copy = describeMyGame(game, user, nowMs);
            return (
              <article
                key={game.game_id}
                className={styles.card}
                data-testid="my-game-card"
                data-urgency={copy.urgency}
              >
                <div className={styles.thumb}>
                  {!game.board ? (
                    <FlaskConical size={28} aria-hidden="true" />
                  ) : (
                    <MiniMap
                      mapId={game.map_id}
                      board={game.board}
                      viewerPower={copy.power}
                      showUnits={false}
                      label={`Board of ${game.name}`}
                    />
                  )}
                </div>
                <div className={styles.body}>
                  <StatusBadge
                    status={copy.urgency}
                    size="sm"
                    testId="my-game-status"
                  >
                    {copy.status}
                  </StatusBadge>
                  <h2 className={styles.name} data-testid="my-game-name">
                    {game.name}
                  </h2>
                  <p className={styles.meta}>
                    <PowerFlag
                      power={copy.power}
                      mapId={game.map_id}
                      width={18}
                      height={12}
                    />
                    <span>{copy.turn}</span>
                  </p>
                </div>
                <div className={styles.actions}>
                  <Button
                    variant="secondary"
                    className={styles.enter}
                    disabled={enteringGameId === game.game_id}
                    onClick={() => onEnterGame(game, copy.power)}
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
                    onLeave={() => onOpenSurrenderModal(game, copy.power)}
                  />
                </div>
              </article>
            );
          })}
        </div>
      )}
    </LobbyPageShell>
  );
};
