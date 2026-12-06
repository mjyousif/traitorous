import type React from 'react';
import { getAllPowers, getPowerMeta } from '../../map/mapPackStore';
import type { PowerSeasonMoves } from '../../types/globalStats';
import ledger from '../stats/CampaignStats.module.css';
import { PowerFlag } from '../ui/PowerFlag';
import styles from './CommonMovesPanel.module.css';
import { seasonName } from './format';
import panel from './GlobalStatsPanels.module.css';

export interface CommonMovesPanelProps {
  groups: PowerSeasonMoves[];
}

/** The moves each country makes most, one card per country with a list per season. */
export const CommonMovesPanel: React.FC<CommonMovesPanelProps> = ({
  groups,
}) => {
  const powers = getAllPowers().filter((p) =>
    groups.some((g) => g.power === p),
  );
  return (
    <section
      className={ledger.sectionCard}
      data-testid="global-stats-moves"
      aria-labelledby="global-stats-moves-heading"
    >
      <h2 id="global-stats-moves-heading" className={panel.heading}>
        Common Moves
      </h2>
      {powers.length === 0 ? (
        <p className={panel.note}>No move has been played in enough games.</p>
      ) : (
        <div className={styles.grid}>
          {powers.map((power) => (
            <div
              key={power}
              className={styles.powerCard}
              data-testid={`global-moves-${power.toLowerCase()}`}
            >
              <div className={styles.powerTitle}>
                <PowerFlag power={power} width={18} height={12} />
                <span>{getPowerMeta(power).shortName}</span>
              </div>
              {groups
                .filter((g) => g.power === power)
                .map((g) => (
                  <div key={g.season} className={styles.season}>
                    <span className={styles.seasonName}>
                      {seasonName(g.season)}
                    </span>
                    <ol className={panel.rankedList}>
                      {g.moves.map((m) => (
                        <li key={m.order} className={panel.rankedItem}>
                          <span className={styles.order}>{m.order}</span>
                          <span
                            className={panel.rankedValue}
                            title={`${m.count} times in ${m.games} games`}
                          >
                            {m.count}×
                          </span>
                        </li>
                      ))}
                    </ol>
                  </div>
                ))}
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
