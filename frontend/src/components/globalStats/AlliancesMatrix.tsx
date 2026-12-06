import type React from 'react';
import { useMemo, useState } from 'react';
import { getAllPowers, getPowerMeta } from '../../map/mapPackStore';
import type { Power } from '../../types/diplomacy';
import type { Alliances, PairRow } from '../../types/globalStats';
import { cx } from '../../utils/cx';
import ledger from '../stats/CampaignStats.module.css';
import { PowerFlag } from '../ui/PowerFlag';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import { SegmentedControl } from '../ui/SegmentedControl';
import styles from './AlliancesMatrix.module.css';
import { formatAverage } from './format';
import panel from './GlobalStatsPanels.module.css';

export interface AlliancesMatrixProps {
  alliances: Alliances;
}

type Mode = 'supports' | 'attacks';

function byPair(rows: PairRow[]): Map<string, PairRow> {
  return new Map(rows.map((r) => [`${r.from_power}|${r.to_power}`, r]));
}

/**
 * Who supports and who attacks whom across every finished match: the War Ledger's
 * matrix (row → column), counted per game. A pair seen in too few games shows a dash.
 */
export const AlliancesMatrix: React.FC<AlliancesMatrixProps> = ({
  alliances,
}) => {
  const [mode, setMode] = useState<Mode>('supports');
  const cells = useMemo(
    () => byPair(mode === 'supports' ? alliances.supports : alliances.attacks),
    [alliances, mode],
  );
  const powers: Power[] = getAllPowers();
  const tint =
    mode === 'supports'
      ? 'rgba(16, 185, 129, 0.16)'
      : 'rgba(239, 68, 68, 0.16)';

  return (
    <section
      className={ledger.sectionCard}
      data-testid="global-stats-alliances"
      aria-labelledby="global-stats-alliances-heading"
    >
      <div className={panel.headingRow}>
        <h2 id="global-stats-alliances-heading" className={panel.heading}>
          {mode === 'supports'
            ? 'Alliances: Supports per Game (Row → Column)'
            : 'Rivalries: Attacks per Game (Row → Column)'}
        </h2>
        <SegmentedControl<Mode>
          value={mode}
          onChange={setMode}
          ariaLabel="Alliances or rivalries"
          semantics="toggle"
          tone="neutral"
          size="md"
          options={[
            {
              value: 'supports',
              label: 'Alliances',
              testId: 'global-matrix-supports',
            },
            {
              value: 'attacks',
              label: 'Rivalries',
              testId: 'global-matrix-attacks',
            },
          ]}
        />
      </div>
      <div className={cx(ledger.tableScroll, scrollbarStyles.thin)}>
        <table className={ledger.matrixTable}>
          <thead>
            <tr>
              <th>From \ To</th>
              {powers.map((col) => (
                <th key={col} title={getPowerMeta(col).shortName}>
                  <PowerFlag power={col} width={16} height={11} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {powers.map((row) => (
              <tr key={row}>
                <td>
                  <span className={ledger.matrixRowLabel}>
                    <PowerFlag power={row} width={15} height={10} />
                    <span>{getPowerMeta(row).shortName}</span>
                  </span>
                </td>
                {powers.map((col) => {
                  const isSelf = row === col;
                  const cell = isSelf ? undefined : cells.get(`${row}|${col}`);
                  return (
                    <td
                      key={col}
                      className={ledger.matrixCell}
                      data-diagonal={String(isSelf)}
                      data-nonzero={String(Boolean(cell))}
                      data-testid={`global-matrix-${row.toLowerCase()}-${col.toLowerCase()}`}
                      title={
                        cell
                          ? `${cell.count} in total, over ${cell.games} games`
                          : undefined
                      }
                      style={cell ? { backgroundColor: tint } : undefined}
                    >
                      {isSelf ? '·' : cell ? formatAverage(cell.per_game) : '–'}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className={cx(panel.note, styles.footnote)}>
        A dash marks a pair never seen, or seen in too few games to show.
      </p>
    </section>
  );
};
