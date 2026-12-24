import { Sparkles } from 'lucide-react';
import { useMemo } from 'react';
import { cx } from '../../../utils/cx';
import { auditBorderFidelity } from '../../../utils/studio/borderFidelity';
import { regenerateDraftBorders } from '../../../utils/studio/borderPipeline';
import type {
  BorderGenOptions,
  StudioDraft,
} from '../../../utils/studio/studioTypes';
import { auditWorldLegality } from '../../../utils/studio/worldLegalityAudit';
import { Button } from '../../ui/Button';
import scrollbarStyles from '../../ui/Scrollbars.module.css';
import { BorderFidelityCard } from './BorderFidelityCard';
import { LockedSilhouetteControls } from './LockedSilhouetteControls';
import { RulesLockBanner } from './RulesLockBanner';
import styles from './StudioInspector.module.css';

export interface BordersInspectorProps {
  draft: StudioDraft;
  lockedSettings: BorderGenOptions;
  onChangeLockedSettings: (next: Partial<BorderGenOptions>) => void;
  onCommitDraft: (
    updater: (prev: StudioDraft) => StudioDraft,
    options?: { recordUndo?: boolean; syncEdges?: boolean },
  ) => void;
  rulesChanged?: boolean;
  onForkVersion?: () => void;
  highlightedProvinceIds?: string[];
  onHighlightProvinces?: (ids: string[]) => void;
  triggerToast?: (msg: string) => void;
}

export function BordersInspector({
  draft,
  lockedSettings,
  onChangeLockedSettings,
  onCommitDraft,
  rulesChanged,
  onForkVersion,
  highlightedProvinceIds,
  onHighlightProvinces,
  triggerToast,
}: BordersInspectorProps) {
  const hasLockedSilhouette = Boolean(
    draft.lockedSilhouette && draft.lockedSilhouette.landPolygons.length > 0,
  );

  const fidelity = useMemo(
    () =>
      auditBorderFidelity(draft.nodes, draft.edges, draft.geometry, {
        ignoreSeaLandMismatches: true,
      }),
    [draft.nodes, draft.edges, draft.geometry],
  );
  const legalityIssues = useMemo(
    () =>
      auditWorldLegality(draft.nodes, draft.geometry, draft.edges).filter(
        (issue) => issue.code !== 'DISCONNECTED_PROVINCE',
      ),
    [draft.nodes, draft.geometry, draft.edges],
  );

  const handleGenerate = () => {
    if (!hasLockedSilhouette) return;

    onCommitDraft((prev) => regenerateDraftBorders(prev, lockedSettings));
    triggerToast?.(
      `Redrew the borders of ${Object.keys(draft.nodes.provinces).length} provinces.`,
    );
  };

  const polyCount = Object.keys(draft.geometry.provinces).length;
  const coastPathCount = Object.values(draft.geometry.provinces).reduce(
    (sum, g) => sum + (g.coastPaths ? Object.keys(g.coastPaths).length : 0),
    0,
  );

  return (
    <div
      className={cx(styles.inspectorBody, scrollbarStyles.thin)}
      data-testid="studio-borders-inspector"
    >
      <RulesLockBanner
        rulesLocked={draft.meta.rulesLocked}
        rulesChanged={rulesChanged}
        onForkVersion={onForkVersion}
      />

      {hasLockedSilhouette ? (
        <div className={styles.sectionCard}>
          <h3 className={styles.sectionTitle}>Internal Borders</h3>
          <p className={styles.mutedHint}>
            Outer coastline is locked to your World Crop silhouette. Land nodes
            divide only their own landmass (never crossing water barriers).
          </p>

          <LockedSilhouetteControls
            borderRespect={lockedSettings.borderRespect}
            onChangeBorderRespect={(v) =>
              onChangeLockedSettings({ borderRespect: v })
            }
            terrainFriction={lockedSettings.terrainFriction}
            onChangeTerrainFriction={(v) =>
              onChangeLockedSettings({ terrainFriction: v })
            }
            edgePull={lockedSettings.edgePull}
            onChangeEdgePull={(v) => onChangeLockedSettings({ edgePull: v })}
            borderSmoothing={lockedSettings.borderSmoothing}
            onChangeBorderSmoothing={(v) =>
              onChangeLockedSettings({ borderSmoothing: v })
            }
          />

          <label className={styles.checkboxRow}>
            <span>Auto-place anchors &amp; labels (Polylabel)</span>
            <input
              type="checkbox"
              checked={lockedSettings.autoPlaceAnchors}
              onChange={(e) =>
                onChangeLockedSettings({ autoPlaceAnchors: e.target.checked })
              }
            />
          </label>

          <Button
            variant="primary"
            fullWidth
            data-testid="studio-generate-borders-btn"
            onClick={handleGenerate}
          >
            <Sparkles size={15} />
            <span>Generate Internal Borders</span>
          </Button>
        </div>
      ) : (
        <div className={styles.sectionCard}>
          <h3 className={styles.sectionTitle}>Internal Borders</h3>
          <p className={styles.mutedHint} data-testid="studio-no-coastline">
            {draft.geometry.crop
              ? "This map's coastline did not load, so its borders can't be redrawn. Open the map again from Maps to retry."
              : "This map was not made from a world crop, so its borders can't be redrawn. Everything else can still be edited."}
          </p>
        </div>
      )}

      <BorderFidelityCard
        fidelity={fidelity}
        legalityIssues={legalityIssues}
        hasLockedSilhouette={hasLockedSilhouette}
        highlightedProvinceIds={highlightedProvinceIds}
        onHighlightProvinces={onHighlightProvinces}
      />

      <div className={styles.sectionCard}>
        <h3 className={styles.sectionTitle}>Geometry Summary</h3>
        <div className={styles.statsGrid}>
          <div className={styles.statPill}>
            <span>Polygons</span>
            <strong>{polyCount}</strong>
          </div>
          <div className={styles.statPill}>
            <span>Impassable Shapes</span>
            <strong>{draft.geometry.impassableShapes.length}</strong>
          </div>
          <div className={styles.statPill}>
            <span>Split Coast Paths</span>
            <strong>{coastPathCount}</strong>
          </div>
        </div>
      </div>
    </div>
  );
}
