import type React from 'react';
import { cx } from '../../utils/cx';
import styles from './LobbyPlaceholders.module.css';

/**
 * A blank bar inside the real text element it stands for, so it takes that text's line height
 * and the placeholder keeps the real layout's size on every theme and screen width.
 */
const Bar: React.FC<{ width: string }> = ({ width }) => (
  <span className={styles.bar} style={{ width }}>
    {' '}
  </span>
);

/** A blank status badge, the height of `StatusBadge` at this size. */
const BadgeBar: React.FC<{ size: 'sm' | 'md' }> = ({ size }) => (
  <span className={cx(styles.bar, styles.badge)} data-size={size}>
    {' '}
  </span>
);

/**
 * What stands in the lobby while the signed-in player's games first load (#715). A later
 * refresh keeps the real lobby on screen.
 */
export const HeroPlaceholder: React.FC = () => (
  <section
    className={styles.hero}
    data-testid="hero-placeholder"
    aria-busy="true"
    aria-label="Loading your games"
  >
    <div className={styles.mapPane} />
    <div className={styles.panel} aria-hidden="true">
      <BadgeBar size="md" />
      <h2 className={styles.name}>
        <Bar width="70%" />
      </h2>
      <p className={styles.line}>
        <Bar width="40%" />
      </p>
      <p className={styles.line}>
        <Bar width="60%" />
      </p>
      <p className={styles.line}>
        <Bar width="30%" />
      </p>
      <div className={styles.actions}>
        <span className={cx(styles.bar, styles.button)} data-size="md" />
      </div>
    </div>
  </section>
);

// Enough cards to fill the strip's first view on desktop.
const CARD_KEYS = ['first', 'second', 'third'];

export const OtherGamesPlaceholder: React.FC = () => (
  <section data-testid="other-games-placeholder" aria-hidden="true">
    <div className={styles.header}>
      <h2 className={styles.heading}>
        <Bar width="160px" />
      </h2>
    </div>
    <div className={styles.cards}>
      {CARD_KEYS.map((key) => (
        <div key={key}>
          <div />
          <div>
            <BadgeBar size="sm" />
            <h3>
              <Bar width="140px" />
            </h3>
            <p>
              <Bar width="100px" />
            </p>
          </div>
          <div>
            <span className={cx(styles.bar, styles.button)} data-size="sm" />
          </div>
        </div>
      ))}
    </div>
  </section>
);
