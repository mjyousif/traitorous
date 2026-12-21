import { GitFork, Lock } from 'lucide-react';
import { Button } from '../../ui/Button';
import styles from './StudioInspector.module.css';

export interface RulesLockBannerProps {
  rulesLocked?: boolean;
  rulesChanged?: boolean;
  onForkVersion?: () => void;
}

export function RulesLockBanner({
  rulesLocked,
  rulesChanged,
  onForkVersion,
}: RulesLockBannerProps) {
  if (!rulesLocked) return null;
  return (
    <div
      className={styles.rulesLockBanner}
      data-dirty={String(Boolean(rulesChanged))}
      data-testid="studio-rules-lock-banner"
    >
      <div className={styles.rulesLockText}>
        <Lock size={14} className={styles.rulesLockIcon} />
        <span>
          {rulesChanged
            ? 'Node graph or rules changed. Live matches use this map, so Save is blocked — fork your edits as a new version instead.'
            : 'Node graph and rules are locked because multiplayer matches use this map. Borders, art, and style can still be updated.'}
        </span>
      </div>
      {onForkVersion && (
        <Button
          size="sm"
          variant={rulesChanged ? 'primary' : 'secondary'}
          fullWidth
          data-testid="studio-fork-version-btn"
          onClick={onForkVersion}
        >
          <GitFork size={13} />
          <span>Fork as New Version</span>
        </Button>
      )}
    </div>
  );
}
