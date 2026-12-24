import { Globe, RefreshCw } from 'lucide-react';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { getPowerMeta } from '../../map/mapPackStore';
import type {
  AuthUser,
  LobbyGameRow,
  MultiplayerGameSummary,
  Power,
} from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import {
  DEFAULT_BROWSE_FILTERS,
  hasActiveFilters,
  myPowerIn,
  pageCount,
} from '../../utils/lobbyBrowse';
import historyStyles from '../profile/ProfileGameHistory.module.css';
import { Button } from '../ui/Button';
import { Panel } from '../ui/Panel';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import { Spinner, spinIconClass } from '../ui/Spinner';
import styles from './GameBrowser.module.css';
import { GameBrowserFilters } from './GameBrowserFilters';
import { GameBrowserPager } from './GameBrowserPager';
import { GameBrowserRow } from './GameBrowserRow';
import { useLobbyBrowse } from './hooks/useLobbyBrowse';
import sectionStyles from './LobbySection.module.css';

export interface GameBrowserProps {
  user: AuthUser | null;
  /** The player's own games (from `/api/games/mine`), so a row they are in offers Resume. */
  myGames: MultiplayerGameSummary[];
  /** Changes whenever the lobby does, which reloads the open page. */
  refreshSignal: unknown;
  loadingGames: boolean;
  onRefreshGames: () => void;
  onOpenAuth: (reason?: string, tab?: 'signin' | 'signup') => void;
  onJoinOrEnterGame: (gameId: string, power: Power) => Promise<void>;
  /** Watches a game without a seat. Signed-out visitors may watch too. */
  onWatchGame: (gameId: string) => Promise<void>;
  /** Simplified guest spectating view: no filters, auto-refreshes every 10s, Spectate only. */
  spectateOnly?: boolean;
  /** `page` renders unboxed inside the `/join` two-pane shell; `card` keeps the bordered Panel. */
  variant?: 'card' | 'page';
  selectedGameId?: string | null;
  onSelectRow?: (row: LobbyGameRow | null) => void;
  onCountChange?: (count: number) => void;
}

/** The public games, paged and filtered: open seats first, then most recently played. */
export const GameBrowser: React.FC<GameBrowserProps> = ({
  user,
  myGames,
  refreshSignal,
  loadingGames,
  onRefreshGames,
  onOpenAuth,
  onJoinOrEnterGame,
  onWatchGame,
  spectateOnly = false,
  variant = 'card',
  selectedGameId = null,
  onSelectRow,
  onCountChange,
}) => {
  const [autoTick, setAutoTick] = useState(0);
  useEffect(() => {
    if (!spectateOnly) return;
    const id = window.setInterval(() => setAutoTick((t) => t + 1), 10_000);
    return () => window.clearInterval(id);
  }, [spectateOnly]);

  const { filters, setFilters, page, setPage, result, loading, error } =
    useLobbyBrowse(
      spectateOnly ? autoTick : refreshSignal,
      spectateOnly
        ? { ...DEFAULT_BROWSE_FILTERS, seats: 'all' }
        : DEFAULT_BROWSE_FILTERS,
    );
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [joiningKey, setJoiningKey] = useState<string | null>(null);
  const [watchingGameId, setWatchingGameId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const autoSelectedRef = useRef(false);
  const now = Date.now();
  const busy = loadingGames || loading;

  const claim = async (gameId: string, gameName: string, power: Power) => {
    if (!user) {
      onOpenAuth(
        `Sign in or create an account to claim ${getPowerMeta(power).shortName} in "${gameName}".`,
        'signin',
      );
      return;
    }
    setJoiningKey(`${gameId}_${power}`);
    try {
      await onJoinOrEnterGame(gameId, power);
    } catch (err) {
      console.error(err);
    } finally {
      setJoiningKey(null);
    }
  };

  const watch = async (gameId: string) => {
    setWatchingGameId(gameId);
    try {
      await onWatchGame(gameId);
    } catch {
      // onWatchGame surfaces its own toast
    } finally {
      setWatchingGameId((current) => (current === gameId ? null : current));
    }
  };

  const isPage = variant === 'page';
  const rawRows = result?.games ?? [];
  const myCreatedIds =
    isPage && user
      ? new Set(
          myGames.filter((g) => g.creator_id === user.id).map((g) => g.game_id),
        )
      : null;
  const trimmedSearch = searchQuery.trim().toLowerCase();
  const rows = (
    myCreatedIds
      ? rawRows.filter((row) => !myCreatedIds.has(row.game_id))
      : rawRows
  ).filter((row) =>
    trimmedSearch
      ? row.name.toLowerCase().includes(trimmedSearch) ||
        row.host_name.toLowerCase().includes(trimmedSearch)
      : true,
  );
  const pages = pageCount(result?.total ?? 0, result?.page_size);
  const filtered = hasActiveFilters(filters) || Boolean(trimmedSearch);

  useEffect(() => {
    if (!isPage || !onCountChange || !result) return;
    onCountChange(rows.length);
  }, [isPage, onCountChange, result, rows.length]);

  useEffect(() => {
    if (
      !isPage ||
      !onSelectRow ||
      selectedGameId ||
      autoSelectedRef.current ||
      rows.length === 0
    ) {
      return;
    }
    autoSelectedRef.current = true;
    onSelectRow(rows[0]);
  }, [isPage, onSelectRow, selectedGameId, rows]);

  const header = isPage ? null : (
    <div className={sectionStyles.lobbySectionHeader}>
      <div className={sectionStyles.lobbySectionTitle}>
        <Globe size={18} />
        <h2>
          {spectateOnly
            ? 'Spectate a Public Game'
            : 'Multiplayer Lobbies — Pick Your Country'}
        </h2>
        {busy && (
          <Spinner
            size={15}
            className={styles.headerSpinner}
            label="Loading lobbies"
            testId="game-browser-spinner"
          />
        )}
      </div>
      {!spectateOnly && (
        <Button
          variant="ghost"
          size="sm"
          onClick={onRefreshGames}
          disabled={busy}
          aria-busy={busy || undefined}
          data-testid="game-browser-refresh"
        >
          <RefreshCw
            size={14}
            className={busy ? spinIconClass : undefined}
            data-spinning={busy ? 'true' : undefined}
            aria-hidden="true"
          />
          <span>Refresh</span>
        </Button>
      )}
    </div>
  );

  const emptyClass = isPage ? styles.emptyPage : sectionStyles.lobbyEmptyBox;

  const content = (
    <>
      {header}

      {!spectateOnly && (
        <GameBrowserFilters
          filters={filters}
          onChange={setFilters}
          variant={variant}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
        />
      )}

      {error && rows.length === 0 ? (
        isPage ? (
          <div className={emptyClass} role="alert">
            Could not load games: {error}
          </div>
        ) : (
          <Panel
            as="div"
            tone="inset"
            padding="none"
            className={emptyClass}
            role="alert"
          >
            Could not load games: {error}
          </Panel>
        )
      ) : busy && rows.length === 0 ? (
        <div
          className={emptyClass}
          data-testid="game-browser-loading"
          role="status"
        >
          <Spinner size={20} className={styles.loadingSpinner} />
          <span>Loading multiplayer lobbies…</span>
        </div>
      ) : rows.length === 0 && result ? (
        isPage ? (
          <div className={emptyClass} data-variant="no-lobbies">
            <Globe size={24} className={styles.emptyIcon} />
            <div>
              <strong>
                {spectateOnly
                  ? 'No Public Games to Watch Right Now'
                  : filtered
                    ? 'No Games Match These Filters'
                    : 'No Open Campaigns Right Now'}
              </strong>
              <p className={styles.emptyText}>
                {spectateOnly
                  ? 'Sign in to host your own match, or check back once a public game opens.'
                  : filtered
                    ? 'Try clearing a filter, or host your own match with Host game.'
                    : "Host a new public or private match with Host game, or join a friend's game with Join with code."}
              </p>
            </div>
          </div>
        ) : (
          <Panel
            as="div"
            tone="inset"
            padding="none"
            className={emptyClass}
            data-variant="no-lobbies"
          >
            <Globe size={28} className={styles.emptyIcon} />
            <div>
              <strong>
                {spectateOnly
                  ? 'No Public Games to Watch Right Now'
                  : filtered
                    ? 'No Games Match These Filters'
                    : 'No Open Campaigns Right Now'}
              </strong>
              <p>
                {spectateOnly
                  ? 'Sign in to host your own match, or check back once a public game opens.'
                  : filtered
                    ? 'Try clearing a filter, or host your own match with Host game.'
                    : "Host a new public or private match with Host game, or join a friend's game with Join with code."}
              </p>
            </div>
          </Panel>
        )
      ) : (
        <div
          className={
            isPage ? cx(styles.pageListScroll, scrollbarStyles.thin) : undefined
          }
        >
          <ul
            className={isPage ? historyStyles.gameList : styles.list}
            data-testid="browser-list"
            data-variant={variant}
            data-busy={busy ? 'true' : undefined}
            aria-busy={busy || undefined}
          >
            {rows.map((row) => (
              <GameBrowserRow
                key={row.game_id}
                row={row}
                now={now}
                expanded={expandedId === row.game_id}
                selected={isPage && selectedGameId === row.game_id}
                onSelect={onSelectRow ? () => onSelectRow(row) : undefined}
                onToggle={() => {
                  onSelectRow?.(row);
                  setExpandedId((id) =>
                    id === row.game_id ? null : row.game_id,
                  );
                }}
                myPower={myPowerIn(row.game_id, myGames, user?.id ?? null)}
                joiningKey={joiningKey}
                watching={watchingGameId === row.game_id}
                onClaim={(power) => claim(row.game_id, row.name, power)}
                onWatch={() => void watch(row.game_id)}
                spectateOnly={spectateOnly}
                variant={variant}
              />
            ))}
          </ul>
          {pages > 1 && (
            <GameBrowserPager page={page} pages={pages} onPage={setPage} />
          )}
        </div>
      )}
    </>
  );

  if (isPage) {
    return (
      <div
        className={styles.pageContainer}
        data-testid="game-browser"
        data-variant="page"
      >
        {content}
      </div>
    );
  }

  return <Panel data-testid="game-browser">{content}</Panel>;
};
