import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import type { BorderFidelityReport } from '../../../utils/studio/borderFidelity';
import type { WorldLegalityIssue } from '../../../utils/studio/worldLegalityAudit';
import historyStyles from '../../macro/HistoryTurnPanel.module.css';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { CollapsibleSection } from '../../ui/CollapsibleSection';
import styles from './StudioInspector.module.css';

export interface BorderFidelityCardProps {
  fidelity: BorderFidelityReport;
  legalityIssues: WorldLegalityIssue[];
  hasLockedSilhouette: boolean;
  highlightedProvinceIds?: string[];
  onHighlightProvinces?: (ids: string[]) => void;
}

function sameIdSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((id) => b.includes(id));
}

export function BorderFidelityCard({
  fidelity,
  legalityIssues,
  hasLockedSilhouette,
  highlightedProvinceIds = [],
  onHighlightProvinces,
}: BorderFidelityCardProps) {
  const diffCount =
    fidelity.missingBorders.length + fidelity.phantomBorders.length;

  const issueItems = (
    <div className={styles.issueList}>
      {legalityIssues.slice(0, 5).map((issue) => {
        const ids = [issue.provinceId];
        const isActive = sameIdSet(highlightedProvinceIds, ids);
        return (
          <Button
            key={`leg_${issue.code}_${issue.provinceId}`}
            variant="ghost"
            fullWidth
            className={styles.issueBtn}
            data-severity="warning"
            data-active={isActive ? 'true' : undefined}
            data-testid="studio-fidelity-item"
            onClick={() => onHighlightProvinces?.(ids)}
          >
            <AlertTriangle size={13} />
            <span>{issue.detail}</span>
          </Button>
        );
      })}
      {fidelity.missingBorders.slice(0, 5).map(([a, b]) => {
        const ids = [a, b];
        const isActive = sameIdSet(highlightedProvinceIds, ids);
        return (
          <Button
            key={`miss_${a}_${b}`}
            variant="ghost"
            fullWidth
            className={styles.issueBtn}
            data-severity="warning"
            data-active={isActive ? 'true' : undefined}
            data-testid="studio-fidelity-item"
            onClick={() => onHighlightProvinces?.(ids)}
          >
            <AlertTriangle size={13} />
            <span>
              Missing border: <strong>{a}</strong> &harr; <strong>{b}</strong>
              {!hasLockedSilhouette && " (edge doesn't touch)"}
            </span>
          </Button>
        );
      })}
      {fidelity.phantomBorders.slice(0, 5).map(([a, b]) => {
        const ids = [a, b];
        const isActive = sameIdSet(highlightedProvinceIds, ids);
        return (
          <Button
            key={`phan_${a}_${b}`}
            variant="ghost"
            fullWidth
            className={styles.issueBtn}
            data-severity="warning"
            data-active={isActive ? 'true' : undefined}
            data-testid="studio-fidelity-item"
            onClick={() => onHighlightProvinces?.(ids)}
          >
            <AlertTriangle size={13} />
            <span>
              Touching borders with no edge: <strong>{a}</strong> &harr;{' '}
              <strong>{b}</strong>
            </span>
          </Button>
        );
      })}
    </div>
  );

  return (
    <CollapsibleSection
      title="Canonical Border Fidelity"
      defaultOpen={false}
      className={historyStyles.historyCollapsibleSection}
      headerClassName={historyStyles.historySectionHeader}
      data-testid="studio-border-fidelity"
    >
      <Card density="list" className={styles.sectionCardInner}>
        {diffCount === 0 && legalityIssues.length === 0 ? (
          <div className={styles.validBanner}>
            <CheckCircle2 size={15} />
            <span>
              100% Legal &amp; Faithful ({fidelity.matchedEdgeCount}/
              {fidelity.canonicalEdgeCount} edges)
            </span>
          </div>
        ) : hasLockedSilhouette ? (
          <details>
            <summary className={styles.mutedHint}>
              {diffCount + legalityIssues.length} border difference
              {diffCount + legalityIssues.length === 1 ? '' : 's'} (click to
              inspect)
            </summary>
            {issueItems}
          </details>
        ) : (
          issueItems
        )}
      </Card>
    </CollapsibleSection>
  );
}
