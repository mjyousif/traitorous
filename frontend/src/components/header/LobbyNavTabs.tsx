import {
  BarChart2,
  FlaskConical,
  Map as MapIcon,
  Swords,
  User,
} from 'lucide-react';
import type React from 'react';
import { Button } from '../ui/Button';
import styles from './LobbyNavTabs.module.css';

export type LobbyHomeTab = 'games' | 'sandboxes' | 'join';
export type TopNavTab = LobbyHomeTab | 'profile' | 'stats' | 'studio';
export type JoinMode = 'public' | 'private';

export interface LobbyNavTabsProps {
  activeTab: TopNavTab | null;
  profileLabel?: string | null;
  sandboxCount?: number;
  showStudio?: boolean;
  onSelectTab: (tab: TopNavTab) => void;
}

/**
 * Top-bar navigation tabs for switching between Games, Sandboxes,
 * Stats, Studio (/studio), and Profile (username) on the right.
 */
export const LobbyNavTabs: React.FC<LobbyNavTabsProps> = ({
  activeTab,
  profileLabel = null,
  showStudio = false,
  onSelectTab,
}) => {
  return (
    <nav aria-label="Primary navigation">
      <div
        className={styles.navTabs}
        role="tablist"
        aria-label="Homepage navigation"
        data-testid="lobby-nav-tabs"
      >
        <Button
          variant="ghost"
          role="tab"
          aria-selected={activeTab === 'games'}
          data-active={activeTab === 'games' ? 'true' : undefined}
          data-testid="lobby-tab-games"
          className={styles.navTabOption}
          onClick={() => onSelectTab('games')}
        >
          <Swords size={16} aria-hidden="true" />
          <span>Games</span>
        </Button>

        <Button
          variant="ghost"
          role="tab"
          aria-selected={activeTab === 'sandboxes'}
          data-active={activeTab === 'sandboxes' ? 'true' : undefined}
          data-testid="lobby-tab-sandboxes"
          className={styles.navTabOption}
          onClick={() => onSelectTab('sandboxes')}
        >
          <FlaskConical size={16} aria-hidden="true" />
          <span>Sandboxes</span>
        </Button>

        <Button
          variant="ghost"
          role="tab"
          aria-selected={activeTab === 'stats'}
          data-active={activeTab === 'stats' ? 'true' : undefined}
          data-testid="lobby-tab-stats"
          className={styles.navTabOption}
          onClick={() => onSelectTab('stats')}
        >
          <BarChart2 size={16} aria-hidden="true" />
          <span>Stats</span>
        </Button>

        {showStudio && (
          <Button
            variant="ghost"
            role="tab"
            aria-selected={activeTab === 'studio'}
            data-active={activeTab === 'studio' ? 'true' : undefined}
            data-testid="lobby-tab-studio"
            className={styles.navTabOption}
            onClick={() => onSelectTab('studio')}
          >
            <MapIcon size={16} aria-hidden="true" />
            <span>Studio</span>
          </Button>
        )}

        {profileLabel && (
          <Button
            variant="ghost"
            role="tab"
            aria-selected={activeTab === 'profile'}
            data-active={activeTab === 'profile' ? 'true' : undefined}
            data-testid="lobby-tab-profile"
            className={styles.navTabOption}
            onClick={() => onSelectTab('profile')}
          >
            <User size={16} aria-hidden="true" />
            <span className={styles.profileLabel}>{profileLabel}</span>
          </Button>
        )}
      </div>
    </nav>
  );
};
