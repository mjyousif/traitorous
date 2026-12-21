import type React from 'react';
import { cx } from '../../utils/cx';
import heroStyles from './FeaturedGameHero.module.css';
import styles from './LobbyPlaceholders.module.css';
import stripStyles from './OtherGamesStrip.module.css';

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
 * What stands in the lobby while the signed-in player's games first load (#715). Each piece
 * borrows the boxes of the part it stands in for (`FeaturedGameHero`, `OtherGamesStrip`), so
 * the real lobby replaces it without the page jumping. A later refresh keeps the real one.
 */
export const HeroPlaceholder: React.FC = () => (
  <section
    className={heroStyles.hero}
    data-testid="hero-placeholder"
    aria-busy="true"
    aria-label="Loading your games"
  >
    <div className={cx(heroStyles.mapPane, styles.mapBlank)} />
    <div className={heroStyles.panel} aria-hidden="true">
      <BadgeBar size="md" />
      <h2 className={heroStyles.name}>
        <Bar width="70%" />
      </h2>
      <p className={heroStyles.line}>
        <Bar width="40%" />
      </p>
      <p className={heroStyles.line}>
        <Bar width="60%" />
      </p>
      <p className={heroStyles.line}>
        <Bar width="30%" />
      </p>
      <div className={heroStyles.actions}>
        <span className={cx(styles.bar, styles.button)} data-size="md" />
      </div>
    </div>
  </section>
);

// Enough cards to fill the strip's first view on desktop.
const CARD_KEYS = ['first', 'second', 'third'];

export const OtherGamesPlaceholder: React.FC = () => (
  <section data-testid="other-games-placeholder" aria-hidden="true">
    <div className={cx(stripStyles.header, styles.stripHeader)}>
      <h2 className={stripStyles.heading}>
        <Bar width="160px" />
      </h2>
    </div>
    <div className={cx(stripStyles.cards, styles.cardsStill)}>
      {CARD_KEYS.map((key) => (
        <div key={key} className={stripStyles.card}>
          <div className={cx(stripStyles.thumb, styles.mapBlank)} />
          <div className={stripStyles.body}>
            <BadgeBar size="sm" />
            <h3 className={stripStyles.name}>
              <Bar width="140px" />
            </h3>
            <p className={stripStyles.meta}>
              <Bar width="100px" />
            </p>
          </div>
          <div className={stripStyles.actions}>
            <span className={cx(styles.bar, styles.button)} data-size="sm" />
          </div>
        </div>
      ))}
    </div>
  </section>
);
