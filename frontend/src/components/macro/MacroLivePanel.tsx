import type React from 'react';
import styles from '../MacroSidebar.module.css';
import { SidebarBody } from '../ui/SidebarBody';
import { PanelUnitScroll } from './PanelUnitScroll';

export interface MacroLiveBodyProps {
  locked: boolean;
  spectating: boolean;
  lockBar: React.ReactNode;
  clearAllBar?: React.ReactNode;
  powerHeader: React.ReactNode;
  phaseContext: React.ReactNode;
  panelScrollRef: React.RefObject<HTMLDivElement | null>;
  isSurrendered: boolean;
  isClearingAll?: boolean;
  selectedUnitId: string | null;
  onSelectUnit: (unitId: string | null) => void;
  unitList: React.ReactNode;
  footerActions: React.ReactNode;
}

/** Desktop live-turn body inside MacroSidebar's <aside>. */
export const MacroLiveBody: React.FC<MacroLiveBodyProps> = ({
  locked,
  spectating,
  lockBar,
  clearAllBar,
  powerHeader,
  phaseContext,
  panelScrollRef,
  isSurrendered,
  isClearingAll = false,
  selectedUnitId,
  onSelectUnit,
  unitList,
  footerActions,
}) => (
  <SidebarBody>
    {lockBar}
    {/* 1. ACTIVE POWER HEADER & TELEMETRY */}
    {clearAllBar ?? (
      <div
        inert={locked || undefined}
        className={styles.activePowerBanner}
        data-testid="active-power-banner"
      >
        {powerHeader}
        {phaseContext}
      </div>
    )}

    {/* 2. UNIT ORDERS LIST (BUILDS + FIELD UNITS) */}
    <PanelUnitScroll
      scrollRef={panelScrollRef}
      inert={locked || isSurrendered || isClearingAll}
      onBackgroundClick={() => selectedUnitId && onSelectUnit(null)}
    >
      {unitList}
    </PanelUnitScroll>

    {/* 3. STICKY FOOTER: FINALIZE & ADJUDICATE (a spectator has nothing to finalize) */}
    {!spectating && (
      <div
        className={styles.sidebarFooterActions}
        data-testid="macro-footer-actions"
        inert={locked || undefined}
      >
        {footerActions}
      </div>
    )}
  </SidebarBody>
);
