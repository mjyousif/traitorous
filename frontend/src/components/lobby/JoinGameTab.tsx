import { Compass, Eye, Globe, KeyRound } from 'lucide-react';
import type React from 'react';
import type { AuthUser } from '../../types/diplomacy';
import type { JoinMode } from '../header/LobbyNavTabs';
import { SegmentedControl } from '../ui/SegmentedControl';
import { GameBrowser, type GameBrowserProps } from './GameBrowser';
import styles from './JoinGameTab.module.css';
import {
  JoinWithCodeCard,
  type JoinWithCodeCardProps,
} from './JoinWithCodeCard';
import { LobbyPageShell } from './LobbyPageShell';

export interface JoinGameTabProps extends JoinWithCodeCardProps {
  user: AuthUser | null;
  joinMode: JoinMode;
  onJoinModeChange: (mode: JoinMode) => void;
  gameBrowserProps: GameBrowserProps;
}

/**
 * Full-page Join view on the homepage: switches between Public (Multiplayer Lobbies)
 * and Private (Join with Game ID & passcode).
 */
export const JoinGameTab: React.FC<JoinGameTabProps> = ({
  user,
  joinMode,
  onJoinModeChange,
  gameBrowserProps,
  ...cardProps
}) => {
  return (
    <LobbyPageShell
      title="Join Game"
      subtitle={
        joinMode === 'public'
          ? 'Browse open multiplayer lobbies and claim a country, or watch a live match.'
          : 'Enter a Game ID and passcode shared by your host to claim a nation, or spectate a campaign without taking a seat.'
      }
      testId="join-tab-panel"
      headerActions={
        <SegmentedControl
          value={joinMode}
          onChange={onJoinModeChange}
          ariaLabel="Join game visibility"
          semantics="tabs"
          tone="gold"
          className={styles.modeSwitch}
          optionClassName={styles.modeOption}
          testId="join-mode-switch"
          options={[
            {
              value: 'public',
              label: 'Public',
              icon: <Globe size={16} aria-hidden="true" />,
              testId: 'join-mode-public',
            },
            {
              value: 'private',
              label: 'Private',
              icon: <KeyRound size={16} aria-hidden="true" />,
              testId: 'join-mode-private',
            },
          ]}
        />
      }
    >
      {joinMode === 'public' ? (
        <GameBrowser {...gameBrowserProps} />
      ) : (
        <div className={styles.columns}>
          <JoinWithCodeCard user={user} {...cardProps} />

          <aside className={styles.guideCard} aria-label="How joining works">
            <h2 className={styles.guideTitle}>How Joining Works</h2>
            <ul className={styles.guideList}>
              <li className={styles.guideItem}>
                <KeyRound size={16} className={styles.guideIcon} />
                <div>
                  <strong>Private &amp; Invite-Only Matches</strong>
                  <p>
                    Paste the Game ID (such as <code>mp_3d8f2b</code>) and the
                    lobby passcode from your host, then pick an open Great
                    Power.
                  </p>
                </div>
              </li>
              <li className={styles.guideItem}>
                <Eye size={16} className={styles.guideIcon} />
                <div>
                  <strong>Watch Without a Seat</strong>
                  <p>
                    Want to follow the diplomacy and turn history without
                    commanding a power? Use <em>Watch without a seat</em>.
                  </p>
                </div>
              </li>
              <li className={styles.guideItem}>
                <Compass size={16} className={styles.guideIcon} />
                <div>
                  <strong>Looking for an Open Table?</strong>
                  <p>
                    Switch to <strong>Public</strong> above to browse open
                    multiplayer lobbies.
                  </p>
                </div>
              </li>
            </ul>
          </aside>
        </div>
      )}
    </LobbyPageShell>
  );
};
