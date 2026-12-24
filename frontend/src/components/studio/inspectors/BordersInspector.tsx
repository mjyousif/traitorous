import { Sparkles } from 'lucide-react';
import { useMemo, useState } from 'react';
import { cx } from '../../../utils/cx';
import { auditBorderFidelity } from '../../../utils/studio/borderFidelity';
import { synthesizeBordersForDraft } from '../../../utils/studio/borderPipeline';
import type { StudioDraft } from '../../../utils/studio/studioTypes';
import { auditWorldLegality } from '../../../utils/studio/worldLegalityAudit';
import { Button } from '../../ui/Button';
import scrollbarStyles from '../../ui/Scrollbars.module.css';
import { BorderFidelityCard } from './BorderFidelityCard';
import { LockedSilhouetteControls } from './LockedSilhouetteControls';
import { RulesLockBanner } from './RulesLockBanner';
import styles from './StudioInspector.module.css';

export interface LockedEikonalSettings {
  borderRespect: number;
  terrainFriction: number;
  edgePull: number;
  borderSmoothing: number;
}

export interface BordersInspectorProps {
  draft: StudioDraft;
  lockedSettings: LockedEikonalSettings;
  onChangeLockedSettings: (next: Partial<LockedEikonalSettings>) => void;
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
  const [autoPlaceAnchors, setAutoPlaceAnchors] = useState(true);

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

    let toastSummary = '';
    onCommitDraft(
      (prev) => {
        const result = synthesizeBordersForDraft(prev, {
          workflowMode: 'graph-organic',
          style: 'organic',
          smoothing: 2,
          organicJitter: 0.15,
          coastRoughness: 0.6,
          inlandMeander: 0.35,
          curveSmoothing: 1,
          straightSeaLanes: true,
          seed: 42,
          autoPlaceAnchors,
          borderRespect: lockedSettings.borderRespect,
          terrainFriction: lockedSettings.terrainFriction,
          edgePull: lockedSettings.edgePull,
          borderSmoothing: lockedSettings.borderSmoothing,
        });
        toastSummary = result.summary;
        return {
          ...prev,
          nodes: result.nodes ?? prev.nodes,
          edges: result.edges ?? prev.edges,
          geometry: result.geometry,
          style: {
            ...prev.style,
            provinces: result.provinceStyles,
          },
        };
      },
      { recordUndo: true },
    );
    triggerToast?.(
      toastSummary ||
        `Synthesized ${Object.keys(draft.nodes.provinces).length} non-overlapping province polygons.`,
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

      {hasLockedSilhouette && (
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
              checked={autoPlaceAnchors}
              onChange={(e) => setAutoPlaceAnchors(e.target.checked)}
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
