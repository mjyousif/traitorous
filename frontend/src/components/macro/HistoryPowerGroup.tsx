import { Ban } from 'lucide-react';
import type React from 'react';
import { getPowerMeta } from '../../map/mapPackStore';
import type { HistoryPowerGroup as HistoryPowerGroupModel } from '../../utils/historyTurnLog';
import type { BoardUnitMark } from '../../utils/themePieces';
import { Card } from '../ui/Card';
import { PowerFlag } from '../ui/PowerFlag';
import type { HistoryHighlightFocus } from './HistoryTurnPanel';
import styles from './HistoryTurnPanel.module.css';
import { UnitMarkPiece, useUnitMarkViewBox } from './UnitTypeIcon';

/** Single country's order cards in a resolved past turn. */
export const HistoryPowerGroup: React.FC<{
  group: HistoryPowerGroupModel;
  unitMark: BoardUnitMark;
  selectedOrderId: string | null;
  compact: boolean;
  onHoverOrder?: (focus: HistoryHighlightFocus | null) => void;
  onTogglePinOrder?: (focus: HistoryHighlightFocus) => void;
}> = ({
  group,
  unitMark,
  selectedOrderId,
  compact,
  onHoverOrder,
  onTogglePinOrder,
}) => {
  const meta = getPowerMeta(group.power);
  const unitViewBox = useUnitMarkViewBox(unitMark);
  return (
    <section
      className={styles.historyPowerGroup}
      data-testid="history-power-group"
      data-power={group.power}
      data-compact={compact ? 'true' : undefined}
      style={{ '--group-color': meta.color } as React.CSSProperties}
    >
      <header className={styles.historyPowerHeader}>
        <div className={styles.historyPowerTitle}>
          <PowerFlag power={group.power} width={18} height={12} />
          <span>{meta.shortName}</span>
        </div>
      </header>
      <div className={styles.historyEntries}>
        {group.entries.map((entry) => {
          const focus: HistoryHighlightFocus = {
            id: entry.id,
            unitId: entry.highlightUnitId,
            provinces: entry.highlightProvinces,
          };
          const isSelected = selectedOrderId === entry.id;
          const hideDetail =
            !entry.detail ||
            entry.verb === 'HOLD' ||
            entry.verb === 'BUILD' ||
            entry.verb === 'DISBAND' ||
            entry.verb === 'WAIVE';
          const compactDetail = hideDetail ? null : entry.detail;
          const unitIconSize = compact ? 18 : 19;
          const unitIcon = entry.unitType ? (
            <svg
              className={styles.historyUnitMarkIcon}
              width={unitIconSize}
              height={unitIconSize}
              viewBox={unitViewBox}
              aria-hidden="true"
              data-testid="history-order-unit-icon"
              data-unit-type={entry.unitType}
              data-unit-mark={unitMark}
            >
              <UnitMarkPiece
                unitType={entry.unitType}
                mark={unitMark}
                color={meta.color}
              />
            </svg>
          ) : entry.iconKind === 'ban' ? (
            <Ban
              className={styles.historyUnitMarkIcon}
              size={compact ? 15 : 16}
              aria-hidden="true"
              data-testid="history-order-waive-icon"
            />
          ) : null;
          return (
            <Card
              key={entry.id}
              selected={isSelected}
              density={compact ? 'compact' : 'list'}
            >
              <button
                type="button"
                className={styles.historyEntryBtn}
                data-testid="history-order-item"
                data-order-id={entry.id}
                data-selected={isSelected ? 'true' : undefined}
                data-compact={compact ? 'true' : undefined}
                aria-pressed={isSelected}
                title={
                  compact
                    ? `${entry.locationLabel}: ${entry.detail}${entry.reason ? ` — ${entry.reason}` : ''}`
                    : undefined
                }
                onPointerEnter={(e) => {
                  if (e.pointerType !== 'touch') onHoverOrder?.(focus);
                }}
                onPointerLeave={(e) => {
                  if (e.pointerType !== 'touch') onHoverOrder?.(null);
                }}
                onClick={() => onTogglePinOrder?.(focus)}
              >
                {compact ? (
                  <>
                    <div className={styles.historyCompactRow}>
                      <span className={styles.historyCompactLead}>
                        {unitIcon}
                        <span className={styles.historyCompactLoc}>
                          {entry.locationLabel}
                        </span>
                      </span>
                      <span
                        className={styles.historyOutcomePill}
                        data-tone={entry.outcomeTone}
                      >
                        {entry.outcomeLabel}
                      </span>
                    </div>
                    {compactDetail && (
                      <div className={styles.historyCompactDetail}>
                        {compactDetail}
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <div className={styles.historyEntryTop}>
                      <span className={styles.historyEntryUnit}>
                        {unitIcon}
                        <span>{entry.locationLabel}</span>
                      </span>
                      <span
                        className={styles.historyOutcomePill}
                        data-tone={entry.outcomeTone}
                      >
                        {entry.outcomeLabel}
                      </span>
                    </div>
                    {!hideDetail && (
                      <div className={styles.historyEntryDetail}>
                        {entry.detail}
                      </div>
                    )}
                    {entry.reason && (
                      <div className={styles.historyEntryReason}>
                        {entry.reason}
                      </div>
                    )}
                  </>
                )}
              </button>
            </Card>
          );
        })}
      </div>
    </section>
  );
};
