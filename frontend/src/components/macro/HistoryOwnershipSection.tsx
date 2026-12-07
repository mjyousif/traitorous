import type React from 'react';
import { getPowerMeta } from '../../map/mapPackStore';
import type { Power } from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import type { HistoryOwnershipChange } from '../../utils/historyOwnershipChanges';
import type { HistoryPhaseKind } from '../../utils/historyTurnLog';
import { powerShortNameOrNeutral } from '../../utils/powerHelpers';
import { SupplyStar } from '../MapPiece';
import { Card } from '../ui/Card';
import { CollapsibleSection } from '../ui/CollapsibleSection';
import type { HistoryHighlightFocus } from './HistoryTurnPanel';
import styles from './HistoryTurnPanel.module.css';
import unitMacroCardStyles from './UnitMacroCard.module.css';

const OwnerTag: React.FC<{ power: Power | null }> = ({ power }) => (
  <span className={styles.historyOwnerTag}>
    <span
      className={styles.historyOwnerDot}
      style={
        power
          ? ({
              '--owner-color': getPowerMeta(power).fillColor,
            } as React.CSSProperties)
          : undefined
      }
    />
    <span>{powerShortNameOrNeutral(power)}</span>
  </span>
);

export interface HistoryOwnershipSectionProps {
  ownershipChanges: readonly HistoryOwnershipChange[];
  phaseKind: HistoryPhaseKind;
  selectedOrderId: string | null;
  compact: boolean;
  densityToggle: React.ReactNode;
  onHoverOrder?: (focus: HistoryHighlightFocus | null) => void;
  onTogglePinOrder?: (focus: HistoryHighlightFocus) => void;
}

/** Past-turn "Territorial Changes" log section listing captured supply centers and claimed land. */
export const HistoryOwnershipSection: React.FC<
  HistoryOwnershipSectionProps
> = ({
  ownershipChanges,
  phaseKind,
  selectedOrderId,
  compact,
  densityToggle,
  onHoverOrder,
  onTogglePinOrder,
}) => {
  if (ownershipChanges.length === 0) return null;

  return (
    <div data-testid="history-ownership-section">
      <CollapsibleSection
        title="Territorial Changes"
        badge={densityToggle}
        collapsible={false}
        className={styles.historyCollapsibleSection}
        headerClassName={styles.historySectionHeader}
      >
        <section
          className={styles.historyPowerGroup}
          data-testid="history-ownership-group"
          data-compact={compact ? 'true' : undefined}
          style={
            {
              '--group-color':
                phaseKind === 'Admin'
                  ? 'var(--history-group-admin)'
                  : 'var(--history-group-phase)',
            } as React.CSSProperties
          }
        >
          <div className={styles.historyEntries}>
            {ownershipChanges.map((change) => {
              const focusId = `own_${change.province}`;
              const focus: HistoryHighlightFocus = {
                id: focusId,
                unitId: null,
                provinces: [change.province],
              };
              const isSelected = selectedOrderId === focusId;
              return (
                <Card
                  key={change.province}
                  selected={isSelected}
                  className={cx(
                    unitMacroCardStyles.unitMacroCard,
                    compact && unitMacroCardStyles.unitMacroCardCompact,
                  )}
                >
                  <button
                    type="button"
                    className={styles.historyOwnershipBtn}
                    data-testid="history-ownership-item"
                    data-province={change.province}
                    data-selected={isSelected ? 'true' : undefined}
                    data-compact={compact ? 'true' : undefined}
                    aria-pressed={isSelected}
                    onPointerEnter={(e) => {
                      if (e.pointerType !== 'touch') onHoverOrder?.(focus);
                    }}
                    onPointerLeave={(e) => {
                      if (e.pointerType !== 'touch') onHoverOrder?.(null);
                    }}
                    onClick={() => onTogglePinOrder?.(focus)}
                  >
                    <span className={styles.historyOwnershipProv}>
                      {change.isSupplyCenter && (
                        <svg
                          className={styles.historyOwnershipStar}
                          width={compact ? 18 : 19}
                          height={compact ? 18 : 19}
                          viewBox="-11 -11 22 22"
                          role="img"
                          aria-label="Supply Center"
                          data-testid="history-ownership-sc"
                        >
                          <title>Supply Center</title>
                          <SupplyStar
                            ownerColor={
                              change.nextPower
                                ? getPowerMeta(change.nextPower).color
                                : undefined
                            }
                          />
                        </svg>
                      )}
                      <span>{change.provinceName}</span>
                    </span>
                    <span className={styles.historyOwnershipTransfer}>
                      <OwnerTag power={change.prevPower} />
                      {' → '}
                      <OwnerTag power={change.nextPower} />
                    </span>
                  </button>
                </Card>
              );
            })}
          </div>
        </section>
      </CollapsibleSection>
    </div>
  );
};
