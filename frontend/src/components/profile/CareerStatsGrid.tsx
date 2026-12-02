import type React from 'react';
import { getPowerMeta } from '../../map/mapPackStore';
import type { CareerStats } from '../../types/diplomacy';
import { PowerFlag } from '../ui/PowerFlag';
import styles from './UserProfilePage.module.css';

export interface CareerStatsGridProps {
  stats: CareerStats;
}

export const CareerStatsGrid: React.FC<CareerStatsGridProps> = ({ stats }) => {
  const favMeta = stats.favorite_nation
    ? getPowerMeta(stats.favorite_nation)
    : null;

  return (
    <section
      className={styles.statsSection}
      aria-label="Career Statistics"
      data-testid="profile-career-stats"
    >
      <h2 className={styles.sectionTitle}>Career Statistics</h2>
      <div className={styles.statsGrid}>
        <div className={styles.statCard} data-testid="stat-games-played">
          <span className={styles.statLabel}>Games Played</span>
          <span className={styles.statValue}>{stats.games_played}</span>
          <span className={styles.statSub}>Completed campaigns</span>
        </div>

        <div className={styles.statCard} data-testid="stat-win-rate">
          <span className={styles.statLabel}>Win Rate</span>
          <span className={styles.statValue}>{stats.win_rate}%</span>
          <span className={styles.statSub}>
            {stats.solos} {stats.solos === 1 ? 'solo' : 'solos'} · {stats.draws}{' '}
            {stats.draws === 1 ? 'draw' : 'draws'}
          </span>
        </div>

        <div className={styles.statCard} data-testid="stat-survival-rate">
          <span className={styles.statLabel}>Survival Rate</span>
          <span className={styles.statValue}>{stats.survival_rate}%</span>
          <span className={styles.statSub}>
            {stats.survived_games} of {stats.games_played} finished with ≥1 SC
          </span>
        </div>

        <div className={styles.statCard} data-testid="stat-favorite-nation">
          <span className={styles.statLabel}>Favorite Nation</span>
          {stats.favorite_nation && favMeta ? (
            <>
              <span className={styles.statValueFlag}>
                <PowerFlag
                  power={stats.favorite_nation}
                  width={22}
                  height={15}
                />
                <span>{favMeta.shortName}</span>
              </span>
              <span className={styles.statSub}>
                {stats.favorite_nation_games}{' '}
                {stats.favorite_nation_games === 1 ? 'campaign' : 'campaigns'}
              </span>
            </>
          ) : (
            <>
              <span className={styles.statValue}>—</span>
              <span className={styles.statSub}>No finished games yet</span>
            </>
          )}
        </div>

        <div className={styles.statCard} data-testid="stat-units-created">
          <span className={styles.statLabel}>Units Created</span>
          <span className={styles.statValue}>{stats.units_created}</span>
          <span className={styles.statSub}>Winter commissions</span>
        </div>

        <div className={styles.statCard} data-testid="stat-units-destroyed">
          <span className={styles.statLabel}>Units Destroyed</span>
          <span className={styles.statValue}>{stats.units_destroyed}</span>
          <span className={styles.statSub}>Dislodged without retreat</span>
        </div>

        <div className={styles.statCard} data-testid="stat-supports-given">
          <span className={styles.statLabel}>Foreign Supports Given</span>
          <span className={styles.statValue}>
            {stats.foreign_supports_given}
          </span>
          <span className={styles.statSub}>Allied moves &amp; holds</span>
        </div>

        <div className={styles.statCard} data-testid="stat-supports-received">
          <span className={styles.statLabel}>Foreign Support Received</span>
          <span className={styles.statValue}>
            {stats.foreign_supports_received}
          </span>
          <span className={styles.statSub}>From foreign powers</span>
        </div>
      </div>
    </section>
  );
};
