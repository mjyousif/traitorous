import { CheckCircle2, RotateCcw } from 'lucide-react';
import type React from 'react';
import { getPowerMeta } from '../../map/mapPackStore';
import type { Order, Power, ProvinceInfo } from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import { isChosenWaive } from '../../utils/orderHelpers';
import type { BoardUnitMark } from '../../utils/themePieces';
import { provinceName, unitTypeName } from '../../utils/turnFormat';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { BuildChoiceTabs } from './BuildChoiceTabs';
import styles from './UnitMacroCard.module.css';
import { UnitTypeIcon } from './UnitTypeIcon';

export interface BuildSlotCardProps {
  homeProv: string;
  buildOrder: Order | undefined;
  pInfo: ProvinceInfo | undefined;
  activePower: Power;
  isSelected: boolean;
  isHovered?: boolean;
  provinces: Record<string, ProvinceInfo>;
  unitMark?: BoardUnitMark;
  compact?: boolean;
  onSelectUnit: (unitId: string | null) => void;
  onHoverUnit: (unitId: string | null) => void;
  onHighlightProvinces: (provinces: string[]) => void;
  onUpdateOrder: (order: Order) => void;
  onRemove?: () => void;
  removeLabel?: string;
}

/**
 * A free home centre in Winter, drawn like a unit card: the piece it will build (faint until a
 * build is chosen) and the province, the choice in a pill on the right, and Army / Fleet / Waive
 * tabs below (Detailed) or at the end of the row (Compact). The server's default WAIVE is shown
 * as unordered, like a dislodged unit's default DISBAND.
 */
export const BuildSlotCard: React.FC<BuildSlotCardProps> = ({
  homeProv,
  buildOrder,
  pInfo,
  activePower,
  isSelected,
  isHovered = false,
  provinces,
  unitMark = 'icons',
  compact = false,
  onSelectUnit,
  onHoverUnit,
  onHighlightProvinces,
  onUpdateOrder,
  onRemove,
  removeLabel,
}) => {
  const bId = `BUILD_${activePower}_${homeProv}`;
  const built = buildOrder?.order_type === 'BUILD' ? buildOrder : undefined;
  const waived = isChosenWaive(buildOrder);
  const coast = built?.origin_coast || built?.target_coast || null;
  const unitType = built?.unit_type ?? 'A';
  const name = provinceName(provinces, homeProv);
  const color = getPowerMeta(activePower).color;

  const statusPill = built ? (
    <span
      className={cx(styles.unitMiniPill, styles.confirmed)}
      data-testid="unit-mini-pill"
    >
      <CheckCircle2 size={11} /> Build {unitTypeName(unitType)}
      {coast ? ` (${coast})` : ''}
    </span>
  ) : waived ? (
    <span
      className={cx(styles.unitMiniPill, styles.unconfirmed)}
      data-testid="unit-mini-pill"
    >
      Waived
    </span>
  ) : null;

  const removeButton = onRemove && (
    <Button
      variant="ghost"
      className={styles.unitRemoveBtn}
      aria-label={removeLabel ?? `Revert ${name}`}
      title="Revert suggestion"
      onClick={(e) => {
        e.stopPropagation();
        onRemove();
      }}
    >
      <RotateCcw size={13} />
    </Button>
  );

  const icon = (
    <span
      className={styles.buildSlotIcon}
      data-placeholder={built ? undefined : 'true'}
    >
      <UnitTypeIcon
        unitType={unitType}
        unitMark={unitMark}
        color={color}
        size={compact ? 18 : 19}
        title={
          built
            ? `${unitTypeName(unitType)} to be built in ${name}`
            : `Free home centre: ${name}`
        }
      />
    </span>
  );

  const tabs = (
    <BuildChoiceTabs
      slotId={bId}
      homeProv={homeProv}
      power={activePower}
      buildOrder={buildOrder}
      pInfo={pInfo}
      compact={compact}
      onUpdateOrder={onUpdateOrder}
    />
  );

  return (
    <Card
      density={compact ? 'compact' : 'list'}
      className={styles.unitMacroCard}
      selected={isSelected}
      hovered={isHovered}
      data-testid="build-macro-card"
      data-home-province={homeProv}
      data-compact={compact ? 'true' : undefined}
      onClick={() => onSelectUnit(isSelected ? null : bId)}
      onPointerEnter={(e) => {
        if (e.pointerType === 'touch') return;
        onHoverUnit(bId);
        onHighlightProvinces([homeProv]);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === 'touch') return;
        onHoverUnit(null);
        onHighlightProvinces([]);
      }}
    >
      {compact ? (
        <div className={styles.unitCompactRow} data-testid="build-compact-row">
          {icon}
          <span
            className={styles.unitCompactProv}
            title={`${name} (${homeProv}${coast ? `/${coast}` : ''})`}
          >
            {name}
          </span>
          <div
            className={styles.unitCompactControls}
            onClick={(e) => e.stopPropagation()}
          >
            {tabs}
          </div>
          {removeButton}
        </div>
      ) : (
        <>
          <div className={styles.unitCardHeader}>
            <div className={styles.unitIdentity}>
              {icon}
              <div
                className={styles.unitProvTitle}
                title={`${name} (${homeProv}${coast ? `/${coast}` : ''})`}
              >
                {name}
              </div>
            </div>
            {(statusPill || removeButton) && (
              <div className={styles.unitHeaderRight}>
                {statusPill}
                {removeButton}
              </div>
            )}
          </div>
          <div
            className={styles.unitInlineControls}
            onClick={(e) => e.stopPropagation()}
          >
            {tabs}
          </div>
        </>
      )}
    </Card>
  );
};
