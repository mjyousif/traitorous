import type React from 'react';
import { usePowersInPlay } from '../../hooks/usePowersInPlay';
import { getPowerMeta, useMapPack } from '../../map/mapPackStore';
import type { Power } from '../../types/diplomacy';
import type { OpeningPlayed, ProvinceHeat } from '../../types/stats';
import { cx } from '../../utils/cx';
import { PowerFlag } from '../ui/PowerFlag';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import styles from './CampaignStats.module.css';

export interface OpeningsHotSpotsProps {
  openings?: Partial<Record<Power, OpeningPlayed>>;
  hotProvinces?: ProvinceHeat[];
}

function openingLabel(opening: OpeningPlayed | undefined): string {
  if (!opening || opening.orders.length === 0) return 'No orders given';
  if (opening.names.length === 0) return 'Off-book';
  return opening.names.join(' / ');
}

/** The War Ledger tab with each power's first-turn opening and the most fought-over provinces. */
export const OpeningsHotSpots: React.FC<OpeningsHotSpotsProps> = ({
  openings,
  hotProvinces,
}) => {
  const { nodes } = useMapPack();
  const inPlay = usePowersInPlay();
  const hasOpenings = openings && Object.keys(openings).length > 0;
  const hot = hotProvinces ?? [];

  return (
    <div className={styles.splitPanels} data-testid="openings-hot-spots">
      <div className={styles.sectionCard}>
        <span className={styles.sectionHeading}>First-Turn Openings</span>
        {hasOpenings ? (
          <div className={cx(styles.tableScroll, scrollbarStyles.thin)}>
            <table className={styles.ledgerTable} data-fit="true">
              <tbody>
                {inPlay.map((power) => {
                  const opening = openings?.[power];
                  const onBook = Boolean(opening?.names.length);
                  return (
                    <tr
                      key={power}
                      data-testid={`opening-row-${power.toLowerCase()}`}
                    >
                      <td>
                        <span className={styles.matrixRowLabel}>
                          <PowerFlag power={power} width={15} height={10} />
                          <span>{getPowerMeta(power).shortName}</span>
                        </span>
                      </td>
                      <td data-wrap="true">
                        <span
                          className={styles.openingName}
                          data-book={String(onBook)}
                        >
                          {openingLabel(opening)}
                        </span>
                        {opening && opening.orders.length > 0 && (
                          <span className={styles.subMetric}>
                            {opening.orders.join(', ')}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className={styles.chartNote}>No first-turn orders on record.</p>
        )}
      </div>

      <div className={styles.sectionCard}>
        <span className={styles.sectionHeading}>
          Most Fought-Over Provinces
        </span>
        {hot.length > 0 ? (
          <div className={cx(styles.tableScroll, scrollbarStyles.thin)}>
            <table className={styles.ledgerTable} data-fit="true">
              <thead>
                <tr>
                  <th>Province</th>
                  <th title="Moves into it that bounced">Bounces</th>
                  <th title="Times its supply centre changed hands">
                    Captures
                  </th>
                  <th title="Units dislodged there">Dislodged</th>
                </tr>
              </thead>
              <tbody>
                {hot.map((row) => (
                  <tr
                    key={row.province}
                    data-testid={`hot-province-${row.province.toLowerCase()}`}
                  >
                    <td>
                      {nodes.provinces[row.province]?.name ?? row.province}
                    </td>
                    <td>{row.bounces}</td>
                    <td>{row.captures}</td>
                    <td>{row.dislodgements}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className={styles.chartNote}>
            No province has been fought over yet.
          </p>
        )}
      </div>
    </div>
  );
};
