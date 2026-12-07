import type React from 'react';
import { useOptionalMapPack } from '../../map/mapPackStore';
import type {
  HotSpots,
  ProvinceHeat,
  ProvinceRow,
} from '../../types/globalStats';
import ledger from '../stats/CampaignStats.module.css';
import panel from './GlobalStatsPanels.module.css';
import styles from './HotSpotsPanel.module.css';
import { ProvinceHeatmap } from './ProvinceHeatmap';

export interface HotSpotsPanelProps {
  hotSpots: HotSpots;
  heatmap: ProvinceHeat[];
  games: number;
  minGames: number;
  mapId?: string;
}

const LISTS: { key: keyof HotSpots; title: string; hint: string }[] = [
  { key: 'bounces', title: 'Most Bounced', hint: 'Moves into it that bounced' },
  {
    key: 'captures',
    title: 'Most Captured',
    hint: 'Times its supply centre changed hands',
  },
  {
    key: 'dislodgements',
    title: 'Most Dislodgements',
    hint: 'Units dislodged there',
  },
];

/**
 * The provinces fought over most: bounces, captured supply centres and dislodgements, on the
 * map and as ranked lists.
 */
export const HotSpotsPanel: React.FC<HotSpotsPanelProps> = ({
  hotSpots,
  heatmap,
  games,
  minGames,
  mapId,
}) => {
  const pack = useOptionalMapPack();
  const name = (row: ProvinceRow) =>
    pack?.nodes.provinces[row.province]?.name ?? row.province;

  return (
    <section
      className={ledger.sectionCard}
      data-testid="global-stats-hot-spots"
      aria-labelledby="global-stats-hot-spots-heading"
    >
      <h2 id="global-stats-hot-spots-heading" className={panel.heading}>
        Hot Spots
      </h2>
      {heatmap.length > 0 && (
        <ProvinceHeatmap
          heatmap={heatmap}
          games={games}
          minGames={minGames}
          mapId={mapId}
        />
      )}
      <div className={styles.columns}>
        {LISTS.map(({ key, title, hint }) => (
          <div
            key={key}
            className={styles.column}
            data-testid={`global-hot-${key}`}
          >
            <span className={styles.columnTitle} title={hint}>
              {title}
            </span>
            {hotSpots[key].length === 0 ? (
              <p className={panel.note}>None yet.</p>
            ) : (
              <ol className={panel.rankedList}>
                {hotSpots[key].map((row) => (
                  <li key={row.province} className={panel.rankedItem}>
                    <span className={panel.rankedLabel}>
                      {name(row)}
                      <span className={panel.rankedMeta}>
                        in {row.games} games
                      </span>
                    </span>
                    <span className={panel.rankedValue}>{row.count}</span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        ))}
      </div>
    </section>
  );
};
