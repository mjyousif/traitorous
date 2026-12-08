import {
  FlaskConical,
  KeyRound,
  Map as MapIcon,
  PlusCircle,
  Swords,
} from 'lucide-react';
import type React from 'react';
import { Button } from '../ui/Button';
import { CountBadge } from '../ui/CountBadge';
import styles from './LobbyNavTabs.module.css';

export type LobbyHomeTab = 'games' | 'sandboxes' | 'join';
export type TopNavTab = LobbyHomeTab | 'host' | 'studio';
export type JoinMode = 'public' | 'private';

export interface LobbyNavTabsProps {
  activeTab: TopNavTab | null;
  sandboxCount?: number;
  showStudio?: boolean;
  onSelectTab: (tab: TopNavTab) => void;
}

/**
 * Top-bar navigation tabs for switching between Games, Sandboxes, Join,
 * Host (/new), and Map Studio (/studio).
 */
export const LobbyNavTabs: React.FC<LobbyNavTabsProps> = ({
  activeTab,
  sandboxCount = 0,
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
          {sandboxCount > 0 ? (
            <>
              <span>Sandboxes</span>
              <CountBadge count={sandboxCount} />
            </>
          ) : (
            <span>Sandboxes</span>
          )}
        </Button>

        <Button
          variant="ghost"
          role="tab"
          aria-selected={activeTab === 'join'}
          data-active={activeTab === 'join' ? 'true' : undefined}
          data-testid="lobby-tab-join"
          className={styles.navTabOption}
          onClick={() => onSelectTab('join')}
        >
          <KeyRound size={16} aria-hidden="true" />
          <span>Join</span>
        </Button>

        <Button
          variant="ghost"
          role="tab"
          aria-selected={activeTab === 'host'}
          data-active={activeTab === 'host' ? 'true' : undefined}
          data-testid="lobby-tab-host"
          className={styles.navTabOption}
          onClick={() => onSelectTab('host')}
        >
          <PlusCircle size={16} aria-hidden="true" />
          <span>Host</span>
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
            <span>Map Studio</span>
          </Button>
        )}
      </div>
    </nav>
  );
};
