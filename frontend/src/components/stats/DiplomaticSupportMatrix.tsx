import type React from 'react';
import { useMemo, useState } from 'react';
import { usePowersInPlay } from '../../hooks/usePowersInPlay';
import { getPowerMeta } from '../../map/mapPackStore';
import type { Power, PowerStats } from '../../types/diplomacy';
import { PowerFlag } from '../ui/PowerFlag';
import { SegmentedControl } from '../ui/SegmentedControl';
import styles from './CampaignStats.module.css';
import { TableScroll } from './TableScroll';

export interface DiplomaticSupportMatrixProps {
  powers: Record<Power, PowerStats>;
  supportMatrix: Record<Power, Record<Power, number>>;
  attackMatrix: Record<Power, Record<Power, number>>;
}

export const DiplomaticSupportMatrix: React.FC<
  DiplomaticSupportMatrixProps
> = ({ powers, supportMatrix, attackMatrix }) => {
  const inPlay = usePowersInPlay();
  const [mode, setMode] = useState<'support' | 'attack'>('support');
  const activeMatrix = mode === 'support' ? supportMatrix : attackMatrix;

  const totals = useMemo(() => {
    let convoys = 0;
    let foreignConvoys = 0;
    let cuts = 0;
    let selfBounces = 0;
    let waived = 0;

    for (const p of inPlay) {
      const ps = powers[p];
      if (!ps) continue;
      convoys += ps.convoys_executed;
      foreignConvoys += ps.foreign_convoys;
      cuts += ps.supports_cut;
      selfBounces += ps.self_bounces;
      waived += ps.builds_waived;
    }

    return {
      convoys,
      foreignConvoys: Math.floor(foreignConvoys / 2),
      cuts,
      selfBounces,
      waived,
    };
  }, [powers]);

  return (
    <div className={styles.sectionCard} data-testid="diplomatic-support-matrix">
      <div className={styles.logisticsBlock}>
        <span className={styles.sectionHeading}>Overview</span>
        <div className={styles.logisticsStrip}>
          <div className={styles.logisticsStat}>
            <span className={styles.logisticsLabel}>Convoys Run</span>
            <span className={styles.logisticsValue}>{totals.convoys}</span>
          </div>
          <div className={styles.logisticsStat}>
            <span className={styles.logisticsLabel}>Allied Convoys</span>
            <span className={styles.logisticsValue}>
              {totals.foreignConvoys}
            </span>
          </div>
          <div className={styles.logisticsStat}>
            <span className={styles.logisticsLabel}>Supports Cut</span>
            <span className={styles.logisticsValue}>{totals.cuts}</span>
          </div>
          <div className={styles.logisticsStat}>
            <span className={styles.logisticsLabel}>Self-Bounces</span>
            <span className={styles.logisticsValue}>{totals.selfBounces}</span>
          </div>
          <div className={styles.logisticsStat}>
            <span className={styles.logisticsLabel}>Builds Waived</span>
            <span className={styles.logisticsValue}>{totals.waived}</span>
          </div>
        </div>
      </div>

      <div className={styles.matrixHeader}>
        <span className={styles.sectionHeading}>
          {mode === 'support'
            ? 'Bilateral Foreign Support Matrix (Row → Column)'
            : 'Bilateral Offensive Conflict Matrix (Row → Column)'}
        </span>

        <SegmentedControl<'support' | 'attack'>
          value={mode}
          onChange={setMode}
          ariaLabel="Matrix view"
          semantics="toggle"
          tone="neutral"
          size="md"
          options={[
            {
              value: 'support',
              label: 'Support Ledger',
              testId: 'matrix-mode-support',
            },
            {
              value: 'attack',
              label: 'Conflict Ledger',
              testId: 'matrix-mode-attack',
            },
          ]}
        />
      </div>

      <TableScroll>
        <table className={styles.matrixTable}>
          <thead>
            <tr>
              <th>From \ To</th>
              {inPlay.map((colPower) => {
                const name = getPowerMeta(colPower).shortName;
                return (
                  <th key={colPower} title={name}>
                    <span className={styles.matrixColHeader}>
                      <PowerFlag power={colPower} width={16} height={11} />
                      <span>{name}</span>
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {inPlay.map((rowPower) => (
              <tr key={rowPower}>
                <td>
                  <span className={styles.matrixRowLabel}>
                    <PowerFlag power={rowPower} width={15} height={10} />
                    <span>{getPowerMeta(rowPower).shortName}</span>
                  </span>
                </td>
                {inPlay.map((colPower) => {
                  const isSelf = rowPower === colPower;
                  const count = activeMatrix?.[rowPower]?.[colPower] ?? 0;
                  return (
                    <td
                      key={colPower}
                      className={styles.matrixCell}
                      data-diagonal={String(isSelf)}
                      data-nonzero={String(!isSelf && count > 0)}
                      data-testid={`matrix-cell-${rowPower.toLowerCase()}-${colPower.toLowerCase()}`}
                      style={
                        !isSelf && count > 0
                          ? {
                              backgroundColor:
                                mode === 'support'
                                  ? 'rgba(16, 185, 129, 0.16)'
                                  : 'rgba(239, 68, 68, 0.16)',
                            }
                          : undefined
                      }
                    >
                      {isSelf ? '·' : count}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </TableScroll>
    </div>
  );
};
