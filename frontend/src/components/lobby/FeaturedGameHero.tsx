import { Lock } from 'lucide-react';
import type React from 'react';
import type {
  AuthUser,
  MultiplayerGameSummary,
  Power,
} from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import { describeMyGame } from '../../utils/heroGame';
import { PowerFlag } from '../ui/PowerFlag';
import styles from './FeaturedGameHero.module.css';
import { GameActionsMenu } from './GameActionsMenu';
import { MiniMap } from './MiniMap';

export interface FeaturedGameHeroProps {
  user: AuthUser;
  /** The player's most pressing game, from `pickHeroGame`. */
  game: MultiplayerGameSummary;
  /** The time the deadline is counted from; passed in so tests can fix it. */
  nowMs?: number;
  entering?: boolean;
  className?: string;
  onEnterGame: (game: MultiplayerGameSummary, power: Power) => void;
  onOpenSurrenderModal: (game: MultiplayerGameSummary, power: Power) => void;
}

/**
 * The top of the homepage for a player with games: the board of the game that most needs them,
 * beside its title, power flag, and current phase. Clicking anywhere on the card opens the game.
 */
export const FeaturedGameHero: React.FC<FeaturedGameHeroProps> = ({
  user,
  game,
  nowMs = Date.now(),
  entering = false,
  className,
  onEnterGame,
  onOpenSurrenderModal,
}) => {
  const copy = describeMyGame(game, user, nowMs);

  const handleOpen = () => {
    if (!entering) onEnterGame(game, copy.power);
  };

  return (
    <section
      className={cx(styles.hero, className)}
      data-testid="featured-game-hero"
      data-urgency={copy.urgency}
      role="button"
      tabIndex={0}
      aria-label={`${copy.enterLabel} in ${game.name}`}
      aria-disabled={entering || undefined}
      onClick={handleOpen}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleOpen();
        }
      }}
    >
      <div className={styles.mapPane}>
        <MiniMap
          mapId={game.map_id}
          board={game.board}
          viewerPower={copy.pool || copy.seatless ? null : copy.power}
          cover
          stripedLand
          label={`Board of ${game.name}`}
        />
        {!game.board && (
          <p className={styles.noBoard} data-testid="hero-no-board">
            The map appears once this game has been opened.
          </p>
        )}
      </div>

      <div className={styles.panel}>
        <div className={styles.copy}>
          <h2 className={styles.name} data-testid="hero-game-name">
            {game.name}
            {game.is_private && (
              <span className={styles.privateTag}>
                <Lock size={11} /> Private
              </span>
            )}
          </h2>
          <p className={styles.line} data-testid="hero-seat">
            <PowerFlag
              power={copy.power}
              mapId={game.map_id}
              width={26}
              height={17}
            />
            <span>{copy.turn.replace(' · ', ' ')}</span>
          </p>
        </div>

        <div
          className={styles.actions}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.stopPropagation();
            }
          }}
        >
          <GameActionsMenu
            gameName={game.name}
            leaveLabel={copy.leaveLabel}
            onLeave={() => onOpenSurrenderModal(game, copy.power)}
          />
        </div>
      </div>
    </section>
  );
};
