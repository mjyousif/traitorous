import { AlertCircle, AlertTriangle, Info } from 'lucide-react';
import type React from 'react';
import styles from './UnitMacroCard.module.css';

interface UnitIssueToggleProps {
  hasError: boolean;
  hasWarn: boolean;
  isOpen: boolean;
  onToggle: () => void;
}

/** Clickable icon in the unit card's upper-right corner that expands/collapses diagnostic alerts. */
export const UnitIssueToggle: React.FC<UnitIssueToggleProps> = ({
  hasError,
  hasWarn,
  isOpen,
  onToggle,
}) => {
  const severity = hasError ? 'error' : hasWarn ? 'warning' : 'info';
  const label = isOpen ? `Hide ${severity}` : `Show ${severity}`;
  return (
    <button
      type="button"
      className={styles.unitWarningToggle}
      data-testid="btn-unit-warning-toggle"
      data-severity={severity}
      data-active={isOpen ? 'true' : undefined}
      aria-expanded={isOpen}
      aria-label={label}
      title={label}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
    >
      {hasError ? (
        <AlertCircle size={12} />
      ) : hasWarn ? (
        <AlertTriangle size={12} />
      ) : (
        <Info size={12} />
      )}
    </button>
  );
};
