import { Search, X } from 'lucide-react';
import type React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  SearchGameHit,
  SearchMapHit,
  SearchType,
  SearchUserHit,
} from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import { Modal, ModalCloseButton } from '../modal/Modal';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import { SegmentedControl } from '../ui/SegmentedControl';
import { Spinner } from '../ui/Spinner';
import { useGlobalSearch } from './hooks/useGlobalSearch';
import styles from './SearchCommandModal.module.css';
import { SearchGameCard } from './SearchGameCard';
import { SearchUserCard } from './SearchUserCard';

/** Extensible feature flag for `[ Maps ]` scope once custom maps ship. */
export const ENABLE_MAPS_SEARCH = false;

export interface SearchCommandModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectGame: (hit: SearchGameHit) => void;
  onSelectUser: (hit: SearchUserHit) => void;
  onSelectMap?: (hit: SearchMapHit) => void;
}

type FlatSearchItem =
  | { kind: 'game'; hit: SearchGameHit }
  | { kind: 'user'; hit: SearchUserHit }
  | { kind: 'map'; hit: SearchMapHit };

export const SearchCommandModal: React.FC<SearchCommandModalProps> = ({
  isOpen,
  onClose,
  onSelectGame,
  onSelectUser,
  onSelectMap,
}) => {
  const { query, setQuery, scope, setScope, results, loading, error, reset } =
    useGlobalSearch({ open: isOpen });

  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  // Reset state when modal closes/opens during render.
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (wasOpen !== isOpen) {
    setWasOpen(isOpen);
    if (!isOpen) {
      reset();
      setActiveIndex(0);
    }
  }

  useEffect(() => {
    if (!isOpen) return;
    const id = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(id);
  }, [isOpen]);

  const games = results?.games ?? [];
  const users = results?.users ?? [];
  const maps = results?.maps ?? [];

  const flatItems = useMemo<FlatSearchItem[]>(() => {
    const out: FlatSearchItem[] = [];
    for (const g of games) out.push({ kind: 'game', hit: g });
    for (const u of users) out.push({ kind: 'user', hit: u });
    if (ENABLE_MAPS_SEARCH) {
      for (const m of maps) out.push({ kind: 'map', hit: m });
    }
    return out;
  }, [games, users, maps]);

  // Reset highlighted index when result set or scope changes.
  const [lastKey, setLastKey] = useState('');
  const resultKey = `${scope}:${results?.query ?? ''}:${flatItems.length}`;
  if (lastKey !== resultKey) {
    setLastKey(resultKey);
    if (activeIndex !== 0) setActiveIndex(0);
  }

  useEffect(() => {
    const el = itemRefs.current[activeIndex];
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex]);

  if (!isOpen) return null;

  const activateItem = (item: FlatSearchItem) => {
    onClose();
    if (item.kind === 'game') onSelectGame(item.hit);
    else if (item.kind === 'user') onSelectUser(item.hit);
    else if (item.kind === 'map') onSelectMap?.(item.hit);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      if (flatItems.length === 0) return;
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % flatItems.length);
    } else if (e.key === 'ArrowUp') {
      if (flatItems.length === 0) return;
      e.preventDefault();
      setActiveIndex(
        (prev) => (prev - 1 + flatItems.length) % flatItems.length,
      );
    } else if (e.key === 'Enter') {
      // Only the search input opens the highlighted hit; buttons and rows keep their own Enter.
      if (e.target !== inputRef.current) return;
      const selected = flatItems[activeIndex];
      if (selected) {
        e.preventDefault();
        activateItem(selected);
      }
    }
  };

  const scopeOptions: Array<{
    value: SearchType;
    label: string;
    testId: string;
  }> = [
    { value: 'all', label: 'All', testId: 'search-scope-all' },
    { value: 'games', label: 'Games', testId: 'search-scope-games' },
    { value: 'users', label: 'Users', testId: 'search-scope-users' },
    ...(ENABLE_MAPS_SEARCH
      ? [
          {
            value: 'maps' as const,
            label: 'Maps',
            testId: 'search-scope-maps',
          },
        ]
      : []),
  ];

  const trimmed = query.trim();
  const hasResults = flatItems.length > 0;

  let runningIdx = 0;

  return (
    <Modal
      scrim="raised"
      phone="fit"
      onBackdropClick={onClose}
      onEscape={onClose}
      cardClassName={styles.modalCard}
      backdropProps={{ 'data-testid': 'search-modal-backdrop' }}
      cardProps={{
        'data-testid': 'search-command-modal',
        role: 'dialog',
        'aria-modal': true,
        'aria-label': 'Search games and users',
        onKeyDown: handleKeyDown,
      }}
    >
      <div className={styles.searchHeader}>
        <div className={styles.inputRow}>
          <Search size={16} className={styles.searchIcon} aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            className={styles.searchInput}
            data-testid="search-modal-input"
            placeholder="Search games, invite codes, or players..."
            aria-label="Search games, invite codes, or players"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
          {loading && (
            <Spinner size={15} className={styles.spinner} label="Searching" />
          )}
          {query && (
            <button
              type="button"
              className={styles.clearBtn}
              aria-label="Clear search query"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
            >
              <X size={14} />
            </button>
          )}
          <ModalCloseButton
            onClick={onClose}
            aria-label="Close search"
            data-testid="search-modal-close"
          >
            <X size={17} />
          </ModalCloseButton>
        </div>

        <div className={styles.filterBar}>
          <SegmentedControl<SearchType>
            value={scope}
            onChange={(next) => {
              setScope(next);
              inputRef.current?.focus();
            }}
            ariaLabel="Search scope"
            semantics="tabs"
            tone="gold"
            size="sm"
            options={scopeOptions}
          />
          <span className={styles.shortcutHint}>
            <span>↑↓ navigate</span>
            <span>↵ open</span>
            <span>ESC close</span>
          </span>
        </div>
      </div>

      <div
        className={cx(styles.resultsBody, scrollbarStyles.thin)}
        role="listbox"
        aria-label="Search results"
        data-testid="search-results-list"
      >
        {!trimmed ? (
          <div className={styles.emptyState} data-testid="search-empty-prompt">
            Type a campaign name, exact private invite code (e.g.{' '}
            <code>mp_...</code>), or player username.
          </div>
        ) : error ? (
          <div className={styles.errorState} role="alert">
            {error}
          </div>
        ) : !loading && results && !hasResults ? (
          <div className={styles.emptyState} data-testid="search-no-results">
            No matching {scope === 'all' ? 'games or players' : scope} found for
            &ldquo;{trimmed}&rdquo;.
          </div>
        ) : (
          <>
            {games.length > 0 && (
              <div className={styles.group}>
                <div className={styles.groupHeader}>Games</div>
                <div className={styles.groupList}>
                  {games.map((hit) => {
                    const idx = runningIdx++;
                    return (
                      <SearchGameCard
                        key={hit.game_id}
                        hit={hit}
                        active={idx === activeIndex}
                        onSelect={() => activateItem({ kind: 'game', hit })}
                        onPointerHover={(e) => {
                          if (e.pointerType !== 'touch') setActiveIndex(idx);
                        }}
                        itemRef={(el) => {
                          itemRefs.current[idx] = el;
                        }}
                      />
                    );
                  })}
                </div>
              </div>
            )}

            {users.length > 0 && (
              <div className={styles.group}>
                <div className={styles.groupHeader}>Players</div>
                <div className={styles.groupList}>
                  {users.map((hit) => {
                    const idx = runningIdx++;
                    return (
                      <SearchUserCard
                        key={hit.username}
                        hit={hit}
                        active={idx === activeIndex}
                        onSelect={() => activateItem({ kind: 'user', hit })}
                        onPointerHover={(e) => {
                          if (e.pointerType !== 'touch') setActiveIndex(idx);
                        }}
                        itemRef={(el) => {
                          itemRefs.current[idx] = el;
                        }}
                      />
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
};
