import { Globe, KeyRound } from 'lucide-react';
import type React from 'react';
import type { AuthUser } from '../../types/diplomacy';
import type { JoinMode } from '../header/LobbyNavTabs';
import {
  type SettingsCategoryItem,
  SettingsCategorySidebar,
} from '../settings/SettingsCategorySidebar';
import { GameBrowser, type GameBrowserProps } from './GameBrowser';
import styles from './JoinGameTab.module.css';
import {
  JoinWithCodeCard,
  type JoinWithCodeCardProps,
} from './JoinWithCodeCard';
import { LobbyPageShell } from './LobbyPageShell';

const JOIN_CATEGORIES: readonly SettingsCategoryItem<JoinMode>[] = [
  { id: 'public', label: 'Public', icon: Globe },
  { id: 'private', label: 'Private', icon: KeyRound },
];

export interface JoinGameTabProps extends JoinWithCodeCardProps {
  user: AuthUser | null;
  joinMode: JoinMode;
  onJoinModeChange: (mode: JoinMode) => void;
  gameBrowserProps: GameBrowserProps;
}

/**
 * Full-page Join view (`/join`): matches the `/settings` and `/display` layout with
 * `LobbyPageShell` and the shared `SettingsCategorySidebar` switching between Public and Private.
 */
export const JoinGameTab: React.FC<JoinGameTabProps> = ({
  user,
  joinMode,
  onJoinModeChange,
  gameBrowserProps,
  ...cardProps
}) => {
  return (
    <LobbyPageShell title="Join Game" testId="join-tab-panel">
      <div className={styles.twoPane}>
        <SettingsCategorySidebar
          categories={JOIN_CATEGORIES}
          activeCategory={joinMode}
          onSelect={onJoinModeChange}
          ariaLabel="Join game visibility"
          tabIdPrefix="join-mode"
          panelId="join-game-tabpanel"
          testIdPrefix="join-mode"
        />

        <div
          id="join-game-tabpanel"
          role="tabpanel"
          aria-labelledby={`join-mode-${joinMode}`}
          className={styles.panePanel}
        >
          {joinMode === 'public' ? (
            <GameBrowser {...gameBrowserProps} />
          ) : (
            <div className={styles.privatePane}>
              <h2 className={styles.paneTitle}>Join Private Game</h2>
              <JoinWithCodeCard user={user} variant="page" {...cardProps} />
            </div>
          )}
        </div>
      </div>
    </LobbyPageShell>
  );
};
