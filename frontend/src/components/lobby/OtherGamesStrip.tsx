import { ChevronLeft, ChevronRight, FlaskConical } from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AuthUser,
  MultiplayerGameSummary,
  Power,
} from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import { LobbyGameCard } from './LobbyGameCard';
import styles from './OtherGamesStrip.module.css';

export interface OtherGamesStripProps {
  user: AuthUser;
  /** The player's games other than the hero's, already in `sortMyGames` order. */
  games: MultiplayerGameSummary[];
  heading?: string;
  testId?: string;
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
  heading = 'Your other games',
  testId = 'other-games-strip',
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
    <section className={styles.strip} data-testid={testId} aria-label={heading}>
      <div className={styles.header}>
        <h2 className={styles.heading}>{heading}</h2>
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
          {games.map((game) => (
            <div className={styles.sharedCard} key={game.game_id}>
              <LobbyGameCard
                user={user}
                game={game}
                nowMs={nowMs}
                entering={enteringGameId === game.game_id}
                onEnterGame={onEnterGame}
                onOpenSurrenderModal={onOpenSurrenderModal}
              />
            </div>
          ))}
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
