import { Lock } from 'lucide-react';
import type React from 'react';
import { getPowerMeta } from '../../map/mapPackStore';
import type { OpeningRow, OpeningsProgress } from '../../types/globalStats';
import { cx } from '../../utils/cx';
import ledger from '../stats/CampaignStats.module.css';
import { PowerFlag } from '../ui/PowerFlag';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import { formatAverage, formatPercent } from './format';
import panel from './GlobalStatsPanels.module.css';
import styles from './OpeningsPanel.module.css';

export interface OpeningsPanelProps {
  openings: OpeningRow[] | null;
  progress: OpeningsProgress;
}

/** The first-turn openings each country plays, locked until enough games are logged. */
export const OpeningsPanel: React.FC<OpeningsPanelProps> = ({
  openings,
  progress,
}) => (
  <section
    className={ledger.sectionCard}
    data-testid="global-stats-openings"
    aria-labelledby="global-stats-openings-heading"
  >
    <h2 id="global-stats-openings-heading" className={panel.heading}>
      Openings
    </h2>
    {openings === null ? (
      <p className={styles.locked} data-testid="global-openings-locked">
        <Lock size={14} aria-hidden="true" />
        <span>
          Openings unlock at {progress.games_needed} finished games (
          {progress.games_logged} so far).
        </span>
      </p>
    ) : openings.length === 0 ? (
      <p className={panel.note}>No opening has been played in enough games.</p>
    ) : (
      <div className={cx(ledger.tableScroll, scrollbarStyles.thin)}>
        <table className={ledger.ledgerTable} data-fit="true">
          <thead>
            <tr>
              <th>Country</th>
              <th>Opening</th>
              <th>Games</th>
              <th title="Share of the country's games">Played</th>
              <th>Win</th>
              <th title="Average supply centres at the end">Avg SCs</th>
            </tr>
          </thead>
          <tbody>
            {openings.map((o) => (
              <tr key={`${o.power}:${o.orders.join(';')}`}>
                <td>
                  <span className={ledger.matrixRowLabel}>
                    <PowerFlag power={o.power} width={15} height={10} />
                    <span>{getPowerMeta(o.power).shortName}</span>
                  </span>
                </td>
                <td data-wrap="true">
                  <span
                    className={ledger.openingName}
                    data-book={String(o.names.length > 0)}
                  >
                    {o.names.length > 0 ? o.names.join(' / ') : 'Off-book'}
                  </span>
                  <span className={ledger.subMetric}>
                    {o.orders.join(', ')}
                  </span>
                </td>
                <td>{o.games}</td>
                <td>{formatPercent(o.play_rate)}</td>
                <td>{formatPercent(o.win_rate)}</td>
                <td>{formatAverage(o.avg_final_scs)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
  </section>
);
