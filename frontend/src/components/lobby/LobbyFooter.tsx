import type React from 'react';
import { PRIVACY_PATH, TERMS_PATH } from '../../utils/viewMode';
import { VersionBadge } from '../header/VersionBadge';
import styles from './LobbyFooter.module.css';

/** Shared footer bar rendered at the bottom of lobby pages. */
export const LobbyFooter: React.FC = () => (
  <footer className={styles.lobbyFooterBar} data-testid="lobby-footer">
    <div className={styles.lobbyFooterCopy}>
      <span className={styles.lobbyFooterTagline}>Traitorous</span>
      <span className={styles.lobbyFooterDisclaimer}>
        Independent fan project. Diplomacy is a registered trademark of Hasbro,
        Inc. Not affiliated with Hasbro, Inc. or Renegade Game Studios.
      </span>
    </div>
    <div className={styles.lobbyFooterLinks}>
      <a
        href={PRIVACY_PATH}
        className={styles.lobbyFooterLink}
        data-testid="lobby-footer-privacy"
      >
        Privacy Policy
      </a>
      <a
        href={TERMS_PATH}
        className={styles.lobbyFooterLink}
        data-testid="lobby-footer-terms"
      >
        Terms of Service
      </a>
      <VersionBadge />
    </div>
  </footer>
);
