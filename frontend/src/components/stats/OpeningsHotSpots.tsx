import type React from 'react';
import { usePowersInPlay } from '../../hooks/usePowersInPlay';
import { getPowerMeta, useMapPack } from '../../map/mapPackStore';
import type { Power } from '../../types/diplomacy';
import type { OpeningPlayed, ProvinceHeat } from '../../types/stats';
import { PowerFlag } from '../ui/PowerFlag';
import styles from './CampaignStats.module.css';
import { TableScroll } from './TableScroll';

export interface OpeningsHotSpotsProps {
  openings?: Partial<Record<Power, OpeningPlayed>>;
  hotProvinces?: ProvinceHeat[];
  /** Current board ownership, used to show the owning power's flag beside each province. */
  ownership?: Record<string, Power>;
  /** Show both side by side (default), or just one panel. */
  section?: 'both' | 'openings' | 'hot';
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
  ownership,
  section = 'both',
}) => {
  const { nodes } = useMapPack();
  const inPlay = usePowersInPlay();
  const hasOpenings = openings && Object.keys(openings).length > 0;
  const hot = hotProvinces ?? [];

  const openingsCard = (
    <div className={styles.sectionCard}>
      {section === 'both' && (
        <span className={styles.sectionHeading}>First-Turn Openings</span>
      )}
      {hasOpenings ? (
        <TableScroll>
          <table
            className={styles.ledgerTable}
            data-fit="true"
            data-expanded={section !== 'both' ? 'true' : undefined}
          >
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
        </TableScroll>
      ) : (
        <p className={styles.chartNote}>No first-turn orders on record.</p>
      )}
    </div>
  );

  const hotCard = (
    <div className={styles.sectionCard}>
      {section === 'both' && (
        <span className={styles.sectionHeading}>
          Most Fought-Over Provinces
        </span>
      )}
      {hot.length > 0 ? (
        <TableScroll>
          <table
            className={styles.ledgerTable}
            data-fit="true"
            data-expanded={section !== 'both' ? 'true' : undefined}
          >
            <thead>
              <tr>
                <th>Province</th>
                <th title="Moves into it that bounced">Bounces</th>
                <th title="Times its supply centre changed hands">Captures</th>
                <th title="Units dislodged there">Dislodged</th>
              </tr>
            </thead>
            <tbody>
              {hot.map((row) => {
                const owner = ownership?.[row.province];
                return (
                  <tr
                    key={row.province}
                    data-testid={`hot-province-${row.province.toLowerCase()}`}
                  >
                    <td>
                      <span className={styles.matrixRowLabel}>
                        {owner ? (
                          <PowerFlag
                            power={owner}
                            width={15}
                            height={10}
                            title={getPowerMeta(owner).shortName}
                          />
                        ) : (
                          <svg
                            width={15}
                            height={10}
                            viewBox="0 0 14 10"
                            aria-hidden="true"
                            data-testid="unclaimed-flag-outline"
                            style={{ flexShrink: 0, opacity: 0.55 }}
                          >
                            <rect
                              x="0.75"
                              y="0.75"
                              width="12.5"
                              height="8.5"
                              rx="1.5"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1"
                              strokeDasharray="2 1.5"
                            />
                          </svg>
                        )}
                        <span>
                          {nodes.provinces[row.province]?.name ?? row.province}
                        </span>
                      </span>
                    </td>
                    <td>{row.bounces}</td>
                    <td>{row.captures}</td>
                    <td>{row.dislodgements}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableScroll>
      ) : (
        <p className={styles.chartNote}>
          No province has been fought over yet.
        </p>
      )}
    </div>
  );

  if (section === 'openings') {
    return <div data-testid="openings-section">{openingsCard}</div>;
  }
  if (section === 'hot') {
    return <div data-testid="hot-spots-section">{hotCard}</div>;
  }

  return (
    <div className={styles.splitPanels} data-testid="openings-hot-spots">
      {openingsCard}
      {hotCard}
    </div>
  );
};
