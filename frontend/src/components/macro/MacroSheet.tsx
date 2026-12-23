import type React from 'react';
import type { OrderPendingState } from '../../hooks/useMatchActions';
import type { Order, Power, PowerMeta, Unit } from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import type { OrderProgress } from '../../utils/orderProgress';
import type { SheetSnap } from '../../utils/sheetHelpers';
import macroStyles from '../MacroSidebar.module.css';
import { BottomSheet } from '../ui/BottomSheet';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import styles from './MacroSheet.module.css';
import { MobilePressToggle } from './MobilePressToggle';
import { OrderFooter } from './OrderFooter';
import { PowerHeader } from './PowerHeader';
import { useSheetSelection } from './useSheetSelection';

export interface MacroSheetProps {
  sheetSnap: SheetSnap;
  onSheetSnapChange?: (snap: SheetSnap) => void;
  activePower: Power;
  powerMeta: PowerMeta;
  finalizedPowers: Power[];
  units: Unit[];
  orders: Record<string, Order>;
  selectedUnitId: string | null;
  progress: OrderProgress;
  isSurrendered: boolean;
  isFinalized: boolean;
  isMultiplayer: boolean;
  gameOver: boolean;
  isAdjustmentPhase: boolean;
  isRetreatPhase: boolean;
  locked: boolean;
  /** Watching without a seat: no Finalize, and the inert cards are not dimmed. */
  spectating?: boolean;
  lockBar: React.ReactNode;
  clearAllBar?: React.ReactNode;
  clearAllFooter?: React.ReactNode;
  clearAllButton: React.ReactNode;
  openingsButton?: React.ReactNode;
  drawButton?: React.ReactNode;
  hypotheticalButton?: React.ReactNode;
  isClearingAll?: boolean;
  phaseContext: React.ReactNode;
  unitList: React.ReactNode;
  onSelectUnit?: (unitId: string | null) => void;
  onHighlightProvinces: (provinces: string[]) => void;
  onFinalizeClick: () => void;
  onUnfinalizeClick: () => void;
  onAdjudicateTurn: () => void;
  orderPending?: OrderPendingState;
  onOpenPress?: () => void;
  pressToggleRef?: React.Ref<HTMLButtonElement>;
}

/**
 * Phone bottom-sheet layout for live orders: a slim peek holding the power, Finalize, and
 * Resolve / Press; with consensus details, Clear All, and unit cards tucked inside the raised body.
 */
export const MacroSheet: React.FC<MacroSheetProps> = ({
  sheetSnap,
  onSheetSnapChange,
  activePower,
  powerMeta,
  units,
  orders,
  selectedUnitId,
  progress,
  isSurrendered,
  isFinalized,
  isMultiplayer,
  gameOver,
  isAdjustmentPhase,
  isRetreatPhase,
  locked,
  spectating = false,
  lockBar,
  clearAllBar,
  clearAllFooter,
  clearAllButton,
  openingsButton,
  drawButton,
  hypotheticalButton,
  isClearingAll = false,
  phaseContext,
  unitList,
  onSelectUnit,
  onHighlightProvinces,
  onFinalizeClick,
  onUnfinalizeClick,
  onAdjudicateTurn,
  orderPending,
  onOpenPress,
  pressToggleRef,
}) => {
  const sheetBodyRef = useSheetSelection({
    isSheet: true,
    sheetSnap,
    selectedUnitId,
    activePower,
    units,
    orders,
    onHighlightProvinces,
  });

  return (
    <BottomSheet
      snap={sheetSnap}
      onSnapChange={(snap) => onSheetSnapChange?.(snap)}
      label="Orders"
      testId="macro-sidebar"
      peek={
        <div
          className={macroStyles.macroSheetPeek}
          data-testid="macro-sheet-peek"
          data-history-locked={locked ? 'true' : undefined}
          data-spectating={spectating ? 'true' : undefined}
        >
          {lockBar}
          {clearAllBar ?? (
            <PowerHeader
              variant="sheet"
              activePower={activePower}
              progress={progress}
              isSurrendered={isSurrendered}
              isFinalized={isFinalized}
              locked={locked}
              clearAllButton={clearAllButton}
              openingsButton={openingsButton}
              drawButton={drawButton}
              hypotheticalButton={hypotheticalButton}
              isClearingAll={isClearingAll}
            />
          )}
          <div
            className={styles.macroSheetActionBar}
            data-testid="macro-sheet-action-bar"
          >
            {!spectating && (
              <div
                className={styles.macroSheetControls}
                data-testid="macro-sheet-controls"
                inert={locked || undefined}
              >
                {clearAllFooter ?? (
                  <OrderFooter
                    powerMeta={powerMeta}
                    isFinalized={isFinalized}
                    isSurrendered={isSurrendered}
                    blockingIssueCount={progress.myBlockingIssues.length}
                    unconfirmedCount={progress.unconfirmedCount}
                    isMultiplayer={isMultiplayer}
                    gameOver={gameOver}
                    isAdjustmentPhase={isAdjustmentPhase}
                    isRetreatPhase={isRetreatPhase}
                    compactLabels={true}
                    orderPending={orderPending}
                    onFinalizeClick={onFinalizeClick}
                    onUnfinalizeClick={onUnfinalizeClick}
                    onAdjudicateTurn={onAdjudicateTurn}
                  />
                )}
              </div>
            )}
            {onOpenPress && (
              <MobilePressToggle
                buttonRef={pressToggleRef}
                disabled={isClearingAll}
                inert={isClearingAll}
                onClick={onOpenPress}
              />
            )}
          </div>
        </div>
      }
    >
      <div
        className={macroStyles.macroSheetBody}
        data-testid="macro-sheet-body"
        data-history-locked={locked ? 'true' : undefined}
        data-clearing-locked={isClearingAll ? 'true' : undefined}
        data-spectating={spectating ? 'true' : undefined}
        ref={sheetBodyRef}
        inert={locked || isSurrendered || isClearingAll || undefined}
      >
        {phaseContext}
        <div
          className={cx(macroStyles.macroUnitsScrollArea, scrollbarStyles.thin)}
          data-testid="macro-units-scroll-area"
          onClick={(e) => {
            if (e.target === e.currentTarget && selectedUnitId) {
              onSelectUnit?.(null);
            }
          }}
        >
          {unitList}
        </div>
      </div>
    </BottomSheet>
  );
};
