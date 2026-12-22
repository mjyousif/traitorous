import type React from 'react';
import { getPowerMeta } from '../../map/mapPackStore';
import type {
  AuthUser,
  MultiplayerGameSummary,
  Power,
} from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import { describeMyGame } from '../../utils/heroGame';
import styles from '../profile/ProfileGameHistory.module.css';
import { PowerFlag } from '../ui/PowerFlag';
import selectionStyles from './PastGamesList.module.css';

export interface PastGamesListProps {
  user: AuthUser;
  games: MultiplayerGameSummary[];
  enteringGameId?: string | null;
  testId?: string;
  onEnterGame: (game: MultiplayerGameSummary, power: Power) => void;
  wholeRowClickable?: boolean;
}

function outcomeBadge(
  game: MultiplayerGameSummary,
  myPower: Power,
): { label: string; tone: 'solo' | 'draw' | 'finished' } {
  if (game.winner) {
    return {
      label: game.winner === myPower ? 'Solo Victory' : 'Defeated',
      tone: game.winner === myPower ? 'solo' : 'finished',
    };
  }
  if ((game.draw_powers?.length ?? 0) > 0) {
    return {
      label: game.draw_powers?.includes(myPower)
        ? `${game.draw_powers.length}-Way Draw`
        : 'Draw',
      tone: game.draw_powers?.includes(myPower) ? 'draw' : 'finished',
    };
  }
  return { label: 'Finished', tone: 'finished' };
}

function statusBadge(
  game: MultiplayerGameSummary,
  myPower: Power,
  urgency: string,
  statusLabel: string,
): { label: string; tone: 'solo' | 'draw' | 'finished' | 'your-move' } | null {
  if (urgency === 'your-move') return null;
  if (urgency === 'finished') {
    return outcomeBadge(game, myPower);
  }
  return {
    label: statusLabel,
    tone: urgency === 'your-move' ? 'your-move' : 'finished',
  };
}

/** Compact list of matches shown on the Games page (used for Past Games and View All). */
export const PastGamesList: React.FC<PastGamesListProps> = ({
  user,
  games,
  enteringGameId = null,
  testId = 'past-games-list',
  onEnterGame,
  wholeRowClickable = false,
}) => {
  return (
    <ul className={styles.gameList} data-testid={testId}>
      {games.map((game) => {
        const copy = describeMyGame(game, user);
        const powerName = getPowerMeta(copy.power, game.map_id).shortName;
        const badge = statusBadge(game, copy.power, copy.urgency, copy.status);
        const isSample = game.game_id.startsWith('sample_past_');
        const isEntering = enteringGameId === game.game_id;
        const canEnter = !isSample && !isEntering;

        return (
          <li
            key={game.game_id}
            className={cx(
              styles.gameRow,
              wholeRowClickable && selectionStyles.clickableRow,
            )}
            data-testid={`past-game-row-${game.game_id}`}
            role={wholeRowClickable ? 'button' : undefined}
            tabIndex={wholeRowClickable && canEnter ? 0 : undefined}
            aria-disabled={wholeRowClickable && !canEnter ? true : undefined}
            onClick={
              wholeRowClickable && canEnter
                ? () => onEnterGame(game, copy.power)
                : undefined
            }
            onKeyDown={(event) => {
              if (
                wholeRowClickable &&
                canEnter &&
                (event.key === 'Enter' || event.key === ' ')
              ) {
                event.preventDefault();
                onEnterGame(game, copy.power);
              }
            }}
          >
            <div className={styles.gameRowLeft}>
              <PowerFlag
                power={copy.power}
                mapId={game.map_id}
                width={22}
                height={15}
              />
              <div className={styles.gameRowText}>
                <div className={styles.gameRowTitle}>{game.name}</div>
                <div className={styles.gameRowMeta}>
                  <span>{powerName}</span>
                  <span>·</span>
                  <span>{copy.turn.replace(' · ', ' ')}</span>
                </div>
              </div>
            </div>

            <div className={styles.gameRowRight}>
              {badge && (
                <span className={styles.resultBadge} data-result={badge.tone}>
                  {badge.label}
                </span>
              )}
              {isEntering && <span aria-live="polite">Entering...</span>}
            </div>
          </li>
        );
      })}
    </ul>
  );
};
