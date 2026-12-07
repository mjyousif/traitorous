import { X } from 'lucide-react';
import type React from 'react';
import { Button } from '../ui/Button';
import styles from './GuestLanding.module.css';

export interface AuthStepHeaderProps {
  title: string;
  asHeading?: boolean;
  disabled?: boolean;
  backLabel?: string;
  headerTestId?: string;
  backTestId?: string;
  onBack?: () => void;
}

export const AuthStepHeader: React.FC<AuthStepHeaderProps> = ({
  title,
  asHeading = false,
  disabled = false,
  backLabel = 'Back',
  headerTestId,
  backTestId,
  onBack,
}) => (
  <div className={styles.magicSentHeader} data-testid={headerTestId}>
    {asHeading ? (
      <h2 className={styles.magicSentTitle}>{title}</h2>
    ) : (
      <span className={styles.magicSentTitle}>{title}</span>
    )}
    {onBack && (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className={styles.backBtn}
        onClick={onBack}
        disabled={disabled}
        aria-label={backLabel}
        data-testid={backTestId}
      >
        <X size={16} />
      </Button>
    )}
  </div>
);
