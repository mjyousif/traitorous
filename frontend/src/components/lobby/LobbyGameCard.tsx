import { Clock, Flag, FlaskConical } from 'lucide-react';
import type React from 'react';
import type {
  AuthUser,
  MultiplayerGameSummary,
  Power,
} from '../../types/diplomacy';
import { deadlineLabel, describeMyGame } from '../../utils/heroGame';
import { PowerFlag } from '../ui/PowerFlag';
import { StatusBadge } from '../ui/StatusBadge';
import { GameActionsMenu } from './GameActionsMenu';
import styles from './LobbyGameCard.module.css';
import { MiniMap } from './MiniMap';

export interface LobbyGameCardProps {
  user: AuthUser;
  game: MultiplayerGameSummary;
  nowMs?: number;
  entering?: boolean;
  onEnterGame: (game: MultiplayerGameSummary, power: Power) => void;
  onOpenSurrenderModal: (game: MultiplayerGameSummary, power: Power) => void;
}

/** Shared clickable game/sandbox card used on the Games and Sandboxes tabs. */
export const LobbyGameCard: React.FC<LobbyGameCardProps> = ({
  user,
  game,
  nowMs = Date.now(),
  entering = false,
  onEnterGame,
  onOpenSurrenderModal,
}) => {
  const copy = describeMyGame(game, user, nowMs);
  const due = deadlineLabel(game.deadline, nowMs);
  const openCard = () => {
    if (!entering) onEnterGame(game, copy.power);
  };

  return (
    <article
      className={styles.card}
      data-testid="my-game-card"
      data-urgency={copy.urgency}
      role="button"
      tabIndex={0}
      aria-label={`${copy.enterLabel} in ${game.name}`}
      aria-disabled={entering || undefined}
      onClick={openCard}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openCard();
        }
      }}
    >
      <div className={styles.thumb}>
        {game.is_sandbox && !game.board ? (
          <FlaskConical size={28} aria-hidden="true" />
        ) : (
          <MiniMap
            mapId={game.map_id}
            board={game.board}
            viewerPower={copy.power}
            cover
            showUnits={false}
            label={`Board of ${game.name}`}
          />
        )}
      </div>
      <div className={styles.panel}>
        <div className={styles.body}>
          {!game.is_sandbox && copy.urgency !== 'your-move' && (
            <StatusBadge
              status={copy.urgency}
              size="sm"
              testId="my-game-status"
            >
              {copy.status}
            </StatusBadge>
          )}
          <h3 className={styles.name} data-testid="my-game-name">
            {game.name}
          </h3>
          <p className={styles.meta}>
            <PowerFlag
              power={copy.power}
              mapId={game.map_id}
              width={26}
              height={17}
            />
            <span>{copy.turn}</span>
          </p>
          {game.rules?.end_year && (
            <p className={styles.meta} data-testid="my-game-end-year">
              <Flag size={13} aria-hidden="true" />
              <span>Ends in {game.rules.end_year}</span>
            </p>
          )}
          {due && (
            <p className={styles.meta} data-testid="my-game-due">
              <Clock size={13} aria-hidden="true" />
              <span>{due}</span>
            </p>
          )}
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
    </article>
  );
};
