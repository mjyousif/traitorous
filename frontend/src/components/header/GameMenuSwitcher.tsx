import { Check, ChevronDown, Crown, FlaskConical, Trophy } from 'lucide-react';
import type {
  AuthUser,
  MultiplayerGameSummary,
  Power,
} from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import { describeMyGame, myPowerIn } from '../../utils/heroGame';
import { MenuItem } from '../ui/MenuItem';
import { PowerFlag } from '../ui/PowerFlag';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import styles from './GameSettingsMenu.module.css';
import popoverStyles from './HeaderPopover.module.css';

export interface GameMenuSwitcherProps {
  subtitle: string | null;
  gameTypeLabel: string;
  isSandbox: boolean;
  isFinished?: boolean;
  showPowerFlag: boolean;
  playerPower: Power | null;
  open: boolean;
  onToggle: () => void;
  games: MultiplayerGameSummary[];
  activeGameId?: string;
  authUser: AuthUser | null;
  viewMode: 'lobby' | 'sandbox' | 'multiplayer';
  onSelectGame: (game: MultiplayerGameSummary) => void;
}

/**
 * Clickable game name/type header and expandable active-game switcher inside `GameSettingsMenu`.
 */
export function GameMenuSwitcher({
  subtitle,
  gameTypeLabel,
  isSandbox,
  isFinished = false,
  showPowerFlag,
  playerPower,
  open,
  onToggle,
  games,
  activeGameId,
  authUser,
  viewMode,
  onSelectGame,
}: GameMenuSwitcherProps) {
  return (
    <>
      <MenuItem
        data-testid="game-settings-change-game"
        className={styles.gameHeaderSwitcher}
        data-expanded={open}
        aria-expanded={open}
        onClick={onToggle}
      >
        <div className={styles.gameHeaderText}>
          {subtitle && (
            <div
              className={styles.gameSettingsSubtitle}
              data-testid="game-settings-subtitle"
            >
              {showPowerFlag && playerPower && (
                <span className={styles.gameHeaderIcon} aria-hidden="true">
                  <PowerFlag
                    power={playerPower}
                    width={15}
                    height={10}
                    className={styles.gameSettingsSubtitleFlag}
                  />
                </span>
              )}
              <span className={styles.gameSettingsSubtitleText}>
                {subtitle}
              </span>
            </div>
          )}
          <div
            className={styles.gameSettingsType}
            data-testid="game-settings-type"
            data-primary={!subtitle}
          >
            <span className={styles.gameHeaderIcon} aria-hidden="true">
              {isSandbox ? (
                <FlaskConical
                  size={13}
                  className={styles.gameSettingsTypeFlask}
                  data-testid="game-settings-type-flask"
                />
              ) : isFinished ? (
                <Trophy
                  size={13}
                  className={styles.gameSettingsTypeConcluded}
                  data-testid="game-settings-type-concluded"
                />
              ) : (
                <Crown
                  size={13}
                  className={styles.gameSettingsTypeCrown}
                  data-testid="game-settings-type-crown"
                />
              )}
            </span>
            <span>{gameTypeLabel}</span>
          </div>
        </div>
        <ChevronDown
          size={16}
          className={cx(
            popoverStyles.menuItemChevron,
            styles.changeGameChevron,
          )}
        />
      </MenuItem>

      {open && (
        <div
          className={cx(styles.changeGameList, scrollbarStyles.thin)}
          data-testid="change-game-list"
        >
          {games.length === 0 ? (
            <div
              className={styles.changeGameEmpty}
              data-testid="change-game-empty"
            >
              No active games
            </div>
          ) : (
            games.map((game) => {
              const copy = describeMyGame(game, authUser);
              const power = myPowerIn(game, authUser);
              const isCurrent =
                viewMode !== 'lobby' && activeGameId === game.game_id;
              return (
                <MenuItem
                  key={game.game_id}
                  data-testid={`change-game-item-${game.game_id}`}
                  className={styles.changeGameItem}
                  data-current={isCurrent}
                  onClick={() => onSelectGame(game)}
                >
                  <span className={styles.changeGameIcon}>
                    {game.is_sandbox || !power ? (
                      <FlaskConical size={14} />
                    ) : (
                      <PowerFlag power={power} width={18} height={12} />
                    )}
                  </span>
                  <span className={styles.changeGameText}>
                    <span className={styles.changeGameName}>{game.name}</span>
                    <span className={styles.changeGameMeta}>
                      {copy.turn} · {copy.status}
                    </span>
                  </span>
                  {isCurrent && (
                    <span className={styles.changeGameCurrentBadge}>
                      <Check size={11} />
                      Current
                    </span>
                  )}
                </MenuItem>
              );
            })
          )}
        </div>
      )}
    </>
  );
}
