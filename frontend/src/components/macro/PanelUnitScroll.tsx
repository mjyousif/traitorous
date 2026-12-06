import type React from 'react';
import { cx } from '../../utils/cx';
import styles from '../MacroSidebar.module.css';
import scrollbarStyles from '../ui/Scrollbars.module.css';

/** The order panel's scrolling unit list. A click on its empty space drops the selection. */
export const PanelUnitScroll: React.FC<{
  scrollRef: React.Ref<HTMLDivElement>;
  inert: boolean;
  onBackgroundClick: () => void;
  children: React.ReactNode;
}> = ({ scrollRef, inert, onBackgroundClick, children }) => (
  <div
    className={cx(styles.macroUnitsScrollArea, scrollbarStyles.thin)}
    data-testid="macro-units-scroll-area"
    ref={scrollRef}
    inert={inert || undefined}
    onClick={(e) => {
      if (e.target === e.currentTarget) onBackgroundClick();
    }}
  >
    {children}
  </div>
);
