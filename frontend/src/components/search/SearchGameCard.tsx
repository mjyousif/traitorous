import { ArrowRight, Eye, Lock, Play, Plus, Trophy } from 'lucide-react';
import type React from 'react';
import { getPowerMeta } from '../../map/mapPackStore';
import type { SearchGameHit } from '../../types/diplomacy';
import { PowerFlag } from '../ui/PowerFlag';
import styles from './SearchCommandModal.module.css';

export interface SearchGameCardProps {
  hit: SearchGameHit;
  active: boolean;
  onSelect: () => void;
  onPointerHover: (e: React.PointerEvent) => void;
  itemRef?: (el: HTMLButtonElement | null) => void;
}

function formatStatusBadge(hit: SearchGameHit): string {
  if (hit.status === 'completed') return 'Finished';
  if (hit.status === 'waiting') {
    return `Lobby • ${hit.player_count}/${hit.max_players}`;
  }
  return `Active • ${hit.season} ${hit.year}`;
}

export const SearchGameCard: React.FC<SearchGameCardProps> = ({
  hit,
  active,
  onSelect,
  onPointerHover,
  itemRef,
}) => {
  const actionLabel =
    hit.action === 'open'
      ? 'Open'
      : hit.action === 'join'
        ? 'Join'
        : 'Spectate';

  return (
    <button
      ref={itemRef}
      type="button"
      role="option"
      aria-selected={active}
      data-active={active}
      data-testid={`search-game-${hit.game_id}`}
      className={styles.resultRow}
      onClick={onSelect}
      onPointerEnter={onPointerHover}
    >
      <div className={styles.resultIcon}>
        {hit.my_power ? (
          <PowerFlag power={hit.my_power} width={22} height={15} />
        ) : hit.winner ? (
          <Trophy size={15} className={styles.goldIcon} />
        ) : hit.is_private ? (
          <Lock size={15} className={styles.mutedIcon} />
        ) : (
          <Play size={15} className={styles.mutedIcon} />
        )}
      </div>

      <div className={styles.resultBody}>
        <div className={styles.resultTitleRow}>
          <span className={styles.resultTitle}>{hit.name}</span>
          {hit.is_private && (
            <span className={styles.privateTag} title="Private campaign">
              <Lock size={10} />
              <span>Private</span>
            </span>
          )}
        </div>
        <div className={styles.resultMeta}>
          <span>{hit.map_name}</span>
          <span className={styles.dot}>·</span>
          <span className={styles.statusBadge} data-status={hit.status}>
            {formatStatusBadge(hit)}
          </span>
          {hit.my_power && (
            <>
              <span className={styles.dot}>·</span>
              <span>Playing {getPowerMeta(hit.my_power).shortName}</span>
            </>
          )}
        </div>
      </div>

      <span className={styles.actionChip} data-action={hit.action}>
        {hit.action === 'open' && <ArrowRight size={12} />}
        {hit.action === 'join' && <Plus size={12} />}
        {hit.action === 'spectate' && <Eye size={12} />}
        <span>{actionLabel}</span>
      </span>
    </button>
  );
};
