import {
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Sliders,
} from 'lucide-react';
import type React from 'react';
import type { CameraPosition } from '../../utils/displayPrefs';
import { cx } from '../../utils/cx';
import macroStyles from '../MacroSidebar.module.css';
import hypotheticalStyles from '../macro/HypotheticalSidebar.module.css';
import { SidebarModeHeader } from '../macro/SidebarModeHeader';
import { Button } from '../ui/Button';
import { SidebarBody } from '../ui/SidebarBody';
import chromeStyles from '../ui/SidebarChrome.module.css';
import { SidebarCornerToggle } from '../ui/SidebarCornerToggle';
import styles from './MapStudioPage.module.css';

export interface StudioRightSidebarProps {
  /** Short muted-gold prefix before the bold title (e.g. "Step 1"). */
  prefix?: string;
  title: string;
  /** Short helper copy displayed directly inside the mode header below the title row. */
  description?: React.ReactNode;
  icon?: React.ReactNode;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileCollapsed: boolean;
  onToggleMobileCollapse: () => void;
  cameraPosition?: CameraPosition;
  compact?: boolean;
  testId?: string;
  ariaLabel?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

export function StudioNextStepButton({
  onClick,
  disabled = false,
  loading = false,
  loadingLabel = 'Loading vector data…',
  testId = 'studio-next-step-btn',
}: {
  onClick: (event: React.MouseEvent) => void;
  disabled?: boolean;
  loading?: boolean;
  loadingLabel?: string;
  testId?: string;
}) {
  return (
    <Button
      variant="primary"
      size="footer"
      disabled={disabled || loading}
      data-testid={testId}
      onClick={onClick}
    >
      <span>{loading ? loadingLabel : 'Next Step'}</span>
      {!loading && <ArrowRight size={15} aria-hidden="true" />}
    </Button>
  );
}

/**
 * Right sidebar shell for Map Studio, reusing `SidebarChrome.module.css`,
 * `SidebarBody`, `SidebarCornerToggle`, `SidebarModeHeader` (sandbox style),
 * and the `MacroSidebar` sticky footer.
 */
export function StudioRightSidebar({
  prefix,
  title,
  description,
  icon,
  collapsed,
  onToggleCollapse,
  mobileCollapsed,
  onToggleMobileCollapse,
  cameraPosition = 'top-left',
  compact = false,
  testId = 'studio-right-sidebar',
  ariaLabel,
  footer,
  children,
}: StudioRightSidebarProps) {
  const isCollapsedPanel = collapsed && !compact;

  return (
    <aside
      className={cx(
        chromeStyles.sidebarShell,
        compact && styles.studioCompactSidebar,
      )}
      data-side="right"
      data-collapsed={isCollapsedPanel ? 'true' : undefined}
      data-expanded={!isCollapsedPanel ? 'true' : undefined}
      data-mobile-collapsed={compact && mobileCollapsed ? 'true' : undefined}
      data-testid={testId}
      aria-label={ariaLabel ?? title}
    >
      {!compact && cameraPosition !== 'top-right' && (
        <SidebarCornerToggle
          side="right"
          collapsed={isCollapsedPanel}
          onToggle={onToggleCollapse}
          title={isCollapsedPanel ? `Expand ${title}` : `Collapse ${title}`}
          ariaLabel={isCollapsedPanel ? `Expand ${title}` : `Collapse ${title}`}
        />
      )}

      {isCollapsedPanel ? (
        cameraPosition === 'top-right' ? null : (
          <button
            type="button"
            className={cx(
              chromeStyles.sidebarRailBtn,
              chromeStyles.railToggleBtn,
            )}
            onClick={onToggleCollapse}
            title={`Expand ${title}`}
            aria-label={`Expand ${title}`}
          >
            <ChevronLeft size={16} />
          </button>
        )
      ) : (
        <SidebarBody>
          <SidebarModeHeader
            className={hypotheticalStyles.sandboxBar}
            icon={
              <span className={hypotheticalStyles.sandboxIcon} aria-hidden="true">
                {icon ?? <Sliders size={13} />}
              </span>
            }
            title={
              prefix ? (
                <>
                  {prefix} <strong>{title}</strong>
                </>
              ) : (
                <strong>{title}</strong>
              )
            }
            titleClassName={hypotheticalStyles.sandboxLabel}
            actions={
              compact ? (
                <Button
                  size="sm"
                  variant="ghost"
                  className={styles.mobileDrawerToggle}
                  aria-label={mobileCollapsed ? 'Expand panel' : 'Collapse panel'}
                  onClick={onToggleMobileCollapse}
                >
                  {mobileCollapsed ? (
                    <ChevronUp size={14} />
                  ) : (
                    <ChevronDown size={14} />
                  )}
                </Button>
              ) : undefined
            }
          >
            {description && (
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                  paddingTop: '4px',
                  fontSize: '12px',
                  lineHeight: 1.5,
                  color: 'var(--text-muted)',
                }}
              >
                {description}
              </div>
            )}
          </SidebarModeHeader>
          {!compact || !mobileCollapsed ? (
            <>
              {children}
              {footer && (
                <div className={macroStyles.sidebarFooterActions}>{footer}</div>
              )}
            </>
          ) : null}
        </SidebarBody>
      )}
    </aside>
  );
}
