import type React from 'react';
import { getPowerMeta } from '../../map/mapPackStore';
import type { CountryResultRow } from '../../types/globalStats';
import { cx } from '../../utils/cx';
import ledger from '../stats/CampaignStats.module.css';
import { PowerFlag } from '../ui/PowerFlag';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import styles from './CountryResultsTable.module.css';
import { formatAverage, formatPercent } from './format';
import panel from './GlobalStatsPanels.module.css';

export interface CountryResultsTableProps {
  rows: CountryResultRow[];
}

/** How each country does across every finished match, best win rate first. */
export const CountryResultsTable: React.FC<CountryResultsTableProps> = ({
  rows,
}) => {
  const sorted = [...rows].sort(
    (a, b) => b.win_rate - a.win_rate || b.avg_final_scs - a.avg_final_scs,
  );
  return (
    <section
      className={ledger.sectionCard}
      data-testid="global-stats-countries"
      aria-labelledby="global-stats-countries-heading"
    >
      <h2 id="global-stats-countries-heading" className={panel.heading}>
        Country Results
      </h2>
      <div className={cx(ledger.tableScroll, scrollbarStyles.thin)}>
        <table className={ledger.ledgerTable}>
          <thead>
            <tr>
              <th>Country</th>
              <th>Games</th>
              <th title="Games won outright">Win</th>
              <th title="Still on the board at the end, the winner included">
                Survived
              </th>
              <th>Eliminated</th>
              <th title="Average supply centres at the end">Avg SCs</th>
              <th title="Average most supply centres held">Avg Peak</th>
              <th title="Average game length in years">Avg Years</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((row) => (
              <tr
                key={row.power}
                data-testid={`global-country-${row.power.toLowerCase()}`}
              >
                <td>
                  <span className={ledger.matrixRowLabel}>
                    <PowerFlag power={row.power} width={18} height={12} />
                    <span>{getPowerMeta(row.power).shortName}</span>
                  </span>
                </td>
                <td>{row.games}</td>
                <td className={styles.win}>{formatPercent(row.win_rate)}</td>
                <td>{formatPercent(row.survival_rate)}</td>
                <td>{formatPercent(row.elimination_rate)}</td>
                <td>{formatAverage(row.avg_final_scs)}</td>
                <td>{formatAverage(row.avg_peak_scs)}</td>
                <td>{formatAverage(row.avg_game_years)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
};
