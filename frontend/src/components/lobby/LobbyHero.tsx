import { Compass, Crown, FlaskConical, LogIn, Sparkles } from 'lucide-react';
import type React from 'react';
import type { AuthUser } from '../../types/diplomacy';
import { Button } from '../ui/Button';
import styles from './LobbyHero.module.css';

export interface LobbyHeroProps {
  user: AuthUser | null;
  onNewSandbox?: () => void;
  onOpenAuth: (reason?: string, tab?: 'signin' | 'signup') => void;
}

/** The banner at the top of the lobby: New Sandbox CTA, sign-in CTA for guests, and the two mode cards. */
export const LobbyHero: React.FC<LobbyHeroProps> = ({
  user,
  onNewSandbox,
  onOpenAuth,
}) => {
  return (
    <section className={styles.lobbyHero} data-testid="lobby-hero">
      <div>
        <div className={styles.lobbyBadgeRow}>
          <span className={styles.lobbyEraPill}>
            <Compass size={13} /> STANDARD 1901 EUROPE
          </span>
          <span className={styles.lobbyEraPill} data-variant="gold">
            <Sparkles size={13} /> DATC ADJUDICATOR
          </span>
        </div>
        <h1 className={styles.lobbyHeroTitle}>The Chancellery of Europe</h1>
        <p className={styles.lobbyHeroSubtitle}>
          {user ? (
            <>
              Welcome back, Envoy <strong>{user.displayName}</strong>. Command
              your nation in power-locked multiplayer campaigns, or create a
              Saved Sandbox to test multi-power maneuvers.
            </>
          ) : (
            <>
              Sign in to claim your own nation, save tactical sandbox scenarios,
              and wage multiplayer campaigns across Standard 1901 Europe.
            </>
          )}
        </p>

        {(onNewSandbox || !user) && (
          <div className={styles.lobbyHeroActions}>
            {onNewSandbox && (
              <Button
                variant="primary"
                data-testid="btn-new-sandbox"
                className={styles.lobbyPrimaryCta}
                onClick={onNewSandbox}
              >
                <FlaskConical size={18} />
                <span>New Sandbox</span>
              </Button>
            )}
            {!user && (
              <Button
                variant="secondary"
                className={styles.lobbySecondaryCta}
                onClick={() => onOpenAuth(undefined, 'signin')}
              >
                <LogIn size={17} />
                <span>Sign In / Create Account for Multiplayer</span>
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Feature Comparison Card */}
      <div className={styles.lobbyModeComparison}>
        <div className={styles.modeCard}>
          <div className={styles.modeCardHeader}>
            <FlaskConical size={16} />
            <span>Saved Sandboxes &amp; Hypothetical Mode</span>
          </div>
          <ul>
            <li>Switch freely between all 7 Great Powers</li>
            <li>Plot moves for any power &amp; step turns forward</li>
            <li>Simulate bounces, supports &amp; convoy chains</li>
          </ul>
        </div>
        <div className={styles.modeCard} data-variant="mp">
          <div className={styles.modeCardHeader}>
            <Crown size={16} />
            <span>Multiplayer Campaigns (Public &amp; Private)</span>
          </div>
          <ul>
            <li>Host public or passcode-protected private campaigns</li>
            <li>Invite players via Game ID &amp; secret passcode</li>
            <li>Issue &amp; finalize orders strictly for your nation</li>
          </ul>
        </div>
      </div>
    </section>
  );
};
