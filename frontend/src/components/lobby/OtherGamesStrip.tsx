import {
  ChevronLeft,
  ChevronRight,
  Clock,
  FlaskConical,
  Play,
} from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AuthUser,
  MultiplayerGameSummary,
  Power,
} from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import { deadlineLabel, describeMyGame } from '../../utils/heroGame';
import { Button } from '../ui/Button';
import { Panel } from '../ui/Panel';
import { PowerFlag } from '../ui/PowerFlag';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import { Spinner } from '../ui/Spinner';
import { StatusBadge } from '../ui/StatusBadge';
import { GameActionsMenu } from './GameActionsMenu';
import { MiniMap } from './MiniMap';
import styles from './OtherGamesStrip.module.css';

export interface OtherGamesStripProps {
  user: AuthUser;
  /** The player's games other than the hero's, already in `sortMyGames` order. */
  games: MultiplayerGameSummary[];
  nowMs?: number;
  enteringGameId?: string | null;
  onEnterGame: (game: MultiplayerGameSummary, power: Power) => void;
  onOpenSurrenderModal: (game: MultiplayerGameSummary, power: Power) => void;
  onNewSandbox?: () => void;
}

const SCROLL_EDGE_TOLERANCE_PX = 2;

/** The rest of a player's games under the hero: a horizontal conveyor belt of maps, status and entry. */
export const OtherGamesStrip: React.FC<OtherGamesStripProps> = ({
  user,
  games,
  nowMs = Date.now(),
  enteringGameId = null,
  onEnterGame,
  onOpenSurrenderModal,
  onNewSandbox,
}) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollButtons = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    const { scrollLeft, clientWidth, scrollWidth } = el;
    setCanScrollLeft(scrollLeft > SCROLL_EDGE_TOLERANCE_PX);
    setCanScrollRight(
      scrollLeft + clientWidth < scrollWidth - SCROLL_EDGE_TOLERANCE_PX,
    );
  }, []);

  useEffect(() => {
    updateScrollButtons();
    const el = trackRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      updateScrollButtons();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [updateScrollButtons, games.length, Boolean(onNewSandbox)]);

  const scrollBelt = (direction: -1 | 1) => {
    const el = trackRef.current;
    if (!el) return;
    const step = Math.max(264, Math.round(el.clientWidth * 0.75));
    if (typeof el.scrollBy === 'function') {
      el.scrollBy({ left: direction * step, behavior: 'smooth' });
    } else {
      el.scrollLeft += direction * step;
    }
    updateScrollButtons();
  };

  if (games.length === 0 && !onNewSandbox) return null;

  const showBeltControls = canScrollLeft || canScrollRight;

  return (
    <section
      className={styles.strip}
      data-testid="other-games-strip"
      aria-label="Your other games"
    >
      <div className={styles.header}>
        <h2 className={styles.heading}>Your other games</h2>
        {showBeltControls && (
          <div
            className={styles.beltControls}
            role="group"
            aria-label="Scroll other games"
          >
            <button
              type="button"
              className={styles.beltBtn}
              data-testid="other-games-prev"
              aria-label="Scroll other games left"
              disabled={!canScrollLeft}
              onClick={() => scrollBelt(-1)}
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              className={styles.beltBtn}
              data-testid="other-games-next"
              aria-label="Scroll other games right"
              disabled={!canScrollRight}
              onClick={() => scrollBelt(1)}
            >
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
      <div
        className={styles.beltViewport}
        data-can-scroll-left={canScrollLeft || undefined}
        data-can-scroll-right={canScrollRight || undefined}
      >
        <div
          ref={trackRef}
          className={cx(styles.cards, scrollbarStyles.thin)}
          data-testid="other-games-belt"
          onScroll={updateScrollButtons}
        >
          {games.map((game) => {
            const copy = describeMyGame(game, user, nowMs);
            const live =
              copy.urgency === 'your-move' || copy.urgency === 'waiting';
            const due = live ? deadlineLabel(game.deadline, nowMs) : null;
            return (
              <Panel
                as="article"
                key={game.game_id}
                tone={copy.urgency === 'your-move' ? 'featured' : 'default'}
                padding="none"
                className={styles.card}
                data-testid="my-game-card"
                data-urgency={copy.urgency}
              >
                <div className={styles.thumb}>
                  {game.is_sandbox && !game.board ? (
                    <FlaskConical size={28} aria-hidden="true" />
                  ) : (
                    <MiniMap
                      mapId={game.map_id}
                      board={game.board}
                      viewerPower={
                        copy.pool || copy.seatless ? null : copy.power
                      }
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
                  <h3 className={styles.name} data-testid="my-game-name">
                    {game.name}
                  </h3>
                  <p className={styles.meta}>
                    {!copy.pool && !copy.seatless && (
                      <PowerFlag
                        power={copy.power}
                        mapId={game.map_id}
                        width={18}
                        height={12}
                      />
                    )}
                    <span>{copy.turn}</span>
                  </p>
                  {due && (
                    <p className={styles.meta} data-testid="my-game-due">
                      <Clock size={13} aria-hidden="true" />
                      <span>{due}</span>
                    </p>
                  )}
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
                  {!copy.seatless && (
                    <GameActionsMenu
                      gameName={game.name}
                      leaveLabel={copy.leaveLabel}
                      onLeave={() => onOpenSurrenderModal(game, copy.power)}
                    />
                  )}
                </div>
              </Panel>
            );
          })}
          {onNewSandbox && (
            <button
              type="button"
              className={styles.sandboxOutline}
              data-testid="open-new-sandbox-card"
              onClick={onNewSandbox}
            >
              <FlaskConical size={22} aria-hidden="true" />
              <span>New Sandbox</span>
            </button>
          )}
        </div>
      </div>
    </section>
  );
};
