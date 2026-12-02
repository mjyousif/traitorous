import { ArrowRight, Users } from 'lucide-react';
import type React from 'react';
import type { SearchUserHit } from '../../types/diplomacy';
import styles from './SearchCommandModal.module.css';

export interface SearchUserCardProps {
  hit: SearchUserHit;
  active: boolean;
  onSelect: () => void;
  onPointerHover: (e: React.PointerEvent) => void;
  itemRef?: (el: HTMLButtonElement | null) => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'E';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export const SearchUserCard: React.FC<SearchUserCardProps> = ({
  hit,
  active,
  onSelect,
  onPointerHover,
  itemRef,
}) => {
  return (
    <button
      ref={itemRef}
      type="button"
      role="option"
      aria-selected={active}
      data-active={active}
      data-testid={`search-user-${hit.username}`}
      className={styles.resultRow}
      onClick={onSelect}
      onPointerEnter={onPointerHover}
    >
      <div className={styles.avatarMonogram} aria-hidden="true">
        {hit.avatar_url ? (
          <img src={hit.avatar_url} alt="" className={styles.avatarImg} />
        ) : (
          <span>{getInitials(hit.display_name)}</span>
        )}
      </div>

      <div className={styles.resultBody}>
        <div className={styles.resultTitleRow}>
          <span className={styles.resultTitle}>{hit.display_name}</span>
          {hit.is_self && <span className={styles.selfBadge}>You</span>}
        </div>
        <div className={styles.resultMeta}>
          <span>@{hit.username}</span>
          {hit.shared_games_count > 0 && (
            <>
              <span className={styles.dot}>·</span>
              <span
                className={styles.mutualBadge}
                data-testid={`search-user-shared-${hit.username}`}
              >
                <Users size={11} />
                <span>
                  {hit.shared_games_count}{' '}
                  {hit.shared_games_count === 1
                    ? 'shared game'
                    : 'shared games'}
                </span>
              </span>
            </>
          )}
        </div>
      </div>

      <span className={styles.actionChip} data-action="profile">
        <span>Profile</span>
        <ArrowRight size={12} />
      </span>
    </button>
  );
};
