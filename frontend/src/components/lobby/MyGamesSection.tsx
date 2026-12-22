import { Lock } from 'lucide-react';
import type React from 'react';
import type { AuthUser } from '../../types/diplomacy';
import { Panel } from '../ui/Panel';
import sectionStyles from './LobbySection.module.css';
import styles from './MyGamesSection.module.css';

export interface MyGamesSectionProps {
  user: AuthUser | null;
  onOpenAuth: (reason?: string, tab?: 'signin' | 'signup') => void;
}

/**
 * What stands where a player's games would be when there are none to show: a sign-in prompt
 * for a guest, a pointer at Host or Join for a player without games.
 */
export const MyGamesSection: React.FC<MyGamesSectionProps> = ({
  user,
  onOpenAuth,
}) => {
  return (
    <section className={sectionStyles.lobbySection}>
      {!user ? (
        <Panel
          as="div"
          tone="inset"
          padding="none"
          className={sectionStyles.lobbyEmptyBox}
          data-variant="locked"
        >
          <Lock size={22} />
          <div>
            <strong>Account Required to Save &amp; Track Campaigns</strong>
            <p>
              Sign in to see your active multiplayer nations and saved tactical
              studies here.
            </p>
          </div>
          <button
            type="button"
            className={styles.lobbyInlineAuthBtn}
            onClick={() => onOpenAuth(undefined, 'signin')}
          >
            Sign In
          </button>
        </Panel>
      ) : (
        <Panel
          as="div"
          tone="inset"
          padding="none"
          className={sectionStyles.lobbyEmptyBox}
        >
          <p>
            You haven&apos;t joined any campaigns yet. Host a public or private
            campaign with Host game, or join an open lobby or private code from
            Join!
          </p>
        </Panel>
      )}
    </section>
  );
};
