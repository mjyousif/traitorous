import { MoveRight } from 'lucide-react';
import type React from 'react';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { cx } from '../../utils/cx';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import styles from './TableScroll.module.css';

export interface TableScrollProps {
  children: React.ReactNode;
  className?: string;
  /** True when the table pins its first column, so no left-edge fade sits over it. */
  stickyFirstColumn?: boolean;
}

interface ScrollState {
  canLeft: boolean;
  canRight: boolean;
  overflows: boolean;
}

const INITIAL_STATE: ScrollState = {
  canLeft: false,
  canRight: false,
  overflows: false,
};

const EDGE_TOLERANCE_PX = 2;

/**
 * Horizontal scroll container for stats tables and matrices. Adds edge fades
 * whenever columns overflow and a compact-only swipe cue on phone viewports.
 */
export const TableScroll: React.FC<TableScrollProps> = ({
  children,
  className,
  stickyFirstColumn = true,
}) => {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [scrollState, setScrollState] = useState<ScrollState>(INITIAL_STATE);

  const update = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    const overflows = maxScroll > EDGE_TOLERANCE_PX;
    const canLeft = overflows && el.scrollLeft > EDGE_TOLERANCE_PX;
    const canRight = overflows && el.scrollLeft < maxScroll - EDGE_TOLERANCE_PX;
    setScrollState((prev) =>
      prev.canLeft === canLeft &&
      prev.canRight === canRight &&
      prev.overflows === overflows
        ? prev
        : { canLeft, canRight, overflows },
    );
  }, []);

  useLayoutEffect(() => {
    update();
    const el = scrollerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    const firstChild = el.firstElementChild;
    if (firstChild) observer.observe(firstChild);
    return () => observer.disconnect();
  }, [update]);

  return (
    <div
      className={cx(styles.root, className)}
      data-overflow={String(scrollState.overflows)}
      data-scroll-left={String(scrollState.canLeft)}
      data-scroll-right={String(scrollState.canRight)}
    >
      <div
        className={styles.wrap}
        data-sticky-first={String(stickyFirstColumn)}
        data-scroll-left={String(scrollState.canLeft)}
        data-scroll-right={String(scrollState.canRight)}
      >
        <div
          ref={scrollerRef}
          className={cx(styles.scroller, scrollbarStyles.thin)}
          onScroll={update}
        >
          {children}
        </div>
      </div>
      <div className={styles.hint} aria-hidden="true">
        <span>Swipe for more</span>
        <MoveRight size={12} />
      </div>
    </div>
  );
};
