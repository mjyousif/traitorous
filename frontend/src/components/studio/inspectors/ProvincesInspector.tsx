import { List, Merge, Star } from 'lucide-react';
import { useMemo, useState } from 'react';
import { cx } from '../../../utils/cx';
import { mergeProvincesInDraft } from '../../../utils/studio/mergeProvinces';
import type {
  BorderOverlapMode,
  MapValidationReport,
  StudioDraft,
  StudioLayerVisibility,
  StudioReferenceUnderlayVisibility,
  StudioTool,
} from '../../../utils/studio/studioTypes';
import type { LockedSilhouetteData } from '../../../utils/studio/worldCrop/types';
import historyStyles from '../../macro/HistoryTurnPanel.module.css';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { CollapsibleSection } from '../../ui/CollapsibleSection';
import scrollbarStyles from '../../ui/Scrollbars.module.css';
import { CoastlineDetailCard } from './CoastlineDetailCard';
import { ProvinceDetailsCard } from './ProvinceDetailsCard';
import { RulesLockBanner } from './RulesLockBanner';
import styles from './StudioInspector.module.css';

const TERRAIN_DOT_COLOR: Record<string, string> = {
  LAND: '#b45309',
  COAST: '#16a34a',
  SEA: '#0284c7',
  IMPASSABLE: '#475569',
};

const TERRAIN_LABEL: Record<string, string> = {
  LAND: 'Land',
  COAST: 'Coast',
  SEA: 'Sea',
  IMPASSABLE: 'Impassable',
};

export interface ProvincesInspectorProps {
  draft: StudioDraft;
  tool: StudioTool;
  onChangeTool: (next: StudioTool) => void;
  overlapMode: BorderOverlapMode;
  onChangeOverlapMode: (next: BorderOverlapMode) => void;
  straightToggle: boolean;
  onToggleStraight: () => void;
  anchorCount: number;
  onUndoPoint: () => void;
  onCloseLoop: () => void;
  onCancelLoop: () => void;
  underlays: StudioReferenceUnderlayVisibility;
  onToggleUnderlay: (key: keyof StudioReferenceUnderlayVisibility) => void;
  layers?: StudioLayerVisibility;
  onToggleLayer?: (key: keyof StudioLayerVisibility) => void;
  hideSmallIslands?: boolean;
  onToggleHideSmallIslands?: () => void;
  hasReferenceImage?: boolean;
  showReferenceImage?: boolean;
  onToggleReferenceImage?: () => void;
  selectedProvinceId: string | null;
  onSelectProvince: (id: string | null) => void;
  onRemoveProvince: (id: string) => void;
  onConnectEdge: (fromId: string, toId: string) => void;
  clientReport: MapValidationReport;
  onCommitDraft: (
    updater: (prev: StudioDraft) => StudioDraft,
    options?: {
      recordUndo?: boolean;
      syncEdges?: boolean;
      coalesceKey?: string;
    },
  ) => void;
  rulesChanged?: boolean;
  onForkVersion?: () => void;
  highlightedProvinceIds?: string[];
  onHighlightProvinces?: (ids: string[]) => void;
  silhouetteOverride?: LockedSilhouetteData | null;
  triggerToast?: (msg: string) => void;
}

export function ProvincesInspector({
  draft,
  underlays,
  onToggleUnderlay,
  layers,
  onToggleLayer,
  hideSmallIslands,
  onToggleHideSmallIslands,
  hasReferenceImage,
  showReferenceImage,
  onToggleReferenceImage,
  selectedProvinceId,
  onSelectProvince,
  onRemoveProvince,
  onConnectEdge,
  clientReport,
  onCommitDraft,
  rulesChanged,
  onForkVersion,
  highlightedProvinceIds = [],
  onHighlightProvinces,
  silhouetteOverride,
  triggerToast,
}: ProvincesInspectorProps) {
  const [search, setSearch] = useState('');
  const hasSelection = Boolean(
    selectedProvinceId && draft.nodes.provinces[selectedProvinceId],
  );
  const allProvinces = useMemo(
    () =>
      Object.entries(draft.nodes.provinces).sort(([, a], [, b]) =>
        a.name.localeCompare(b.name),
      ),
    [draft.nodes.provinces],
  );
  const filteredProvinces = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allProvinces;
    return allProvinces.filter(
      ([pid, prov]) =>
        pid.toLowerCase().includes(q) || prov.name.toLowerCase().includes(q),
    );
  }, [allProvinces, search]);

  return (
    <div
      className={cx(historyStyles.historyScrollPanel, scrollbarStyles.thin)}
      data-testid="studio-provinces-inspector"
    >
      <RulesLockBanner
        rulesLocked={draft.meta.rulesLocked}
        rulesChanged={rulesChanged}
        onForkVersion={onForkVersion}
      />

      <CoastlineDetailCard
        draft={draft}
        underlays={underlays}
        onToggleUnderlay={onToggleUnderlay}
        layers={layers}
        onToggleLayer={onToggleLayer}
        hideSmallIslands={hideSmallIslands}
        onToggleHideSmallIslands={onToggleHideSmallIslands}
        hasReferenceImage={hasReferenceImage}
        showReferenceImage={showReferenceImage}
        onToggleReferenceImage={onToggleReferenceImage}
        onCommitDraft={onCommitDraft}
        triggerToast={triggerToast}
      />

      <CollapsibleSection
        title={`Provinces (${allProvinces.length})`}
        icon={
          <span className={styles.sectionTitleIcon} aria-hidden="true">
            <List size={14} />
          </span>
        }
        collapsible={false}
        className={cx(
          historyStyles.historyCollapsibleSection,
          styles.step2Section,
          styles.lastSection,
        )}
        headerClassName={cx(
          historyStyles.historySectionHeader,
          styles.step2SectionHeader,
        )}
        data-testid="studio-provinces-list"
      >
        {highlightedProvinceIds.length >= 2 ? (
          <div
            className={styles.sectionCardInner}
            data-testid="studio-merge-provinces-card"
          >
            <p className={styles.mutedHint}>
              {highlightedProvinceIds.length} provinces selected. Merging keeps{' '}
              <strong>{highlightedProvinceIds[0]}</strong>&rsquo;s name, type,
              and nation.
            </p>
            <div className={historyStyles.historyEntries}>
              {highlightedProvinceIds
                .filter((pid) => Boolean(draft.nodes.provinces[pid]))
                .map((pid) => {
                  const p = draft.nodes.provinces[pid];
                  return (
                    <Card key={pid} density="list">
                      <div className={historyStyles.historyEntryBtn}>
                        <div className={historyStyles.historyEntryTop}>
                          <span className={historyStyles.historyEntryUnit}>
                            <span
                              className={styles.provinceDot}
                              style={{
                                background: TERRAIN_DOT_COLOR[p.type],
                              }}
                              aria-hidden="true"
                            />
                            <span>
                              {p.name ? `${p.name} (${pid})` : pid}
                            </span>
                          </span>
                          <span className={styles.provinceRowMeta}>
                            {TERRAIN_LABEL[p.type] ?? p.type}
                          </span>
                        </div>
                      </div>
                    </Card>
                  );
                })}
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <Button
                size="sm"
                variant="primary"
                data-testid="studio-merge-provinces-btn"
                onClick={() => {
                  const res = mergeProvincesInDraft(
                    draft,
                    highlightedProvinceIds,
                  );
                  if (!res.ok) {
                    triggerToast?.(res.reason);
                    return;
                  }
                  onCommitDraft(() => res.draft, {
                    recordUndo: true,
                    syncEdges: true,
                  });
                  onHighlightProvinces?.([]);
                  onSelectProvince(res.keptId);
                  triggerToast?.(
                    `Merged ${res.mergedCount} provinces into ${res.keptId}.`,
                  );
                }}
              >
                <Merge size={14} aria-hidden="true" />
                Merge ({highlightedProvinceIds.length})
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => onHighlightProvinces?.([])}
              >
                Clear
              </Button>
            </div>
          </div>
        ) : hasSelection && selectedProvinceId ? (
          <ProvinceDetailsCard
            draft={draft}
            selectedProvinceId={selectedProvinceId}
            clientReport={clientReport}
            onSelectProvince={onSelectProvince}
            onRemoveProvince={onRemoveProvince}
            onConnectEdge={onConnectEdge}
            onCommitDraft={onCommitDraft}
          />
        ) : (
          <div className={styles.sectionCardInner}>
            {allProvinces.length >= 8 && (
              <input
                type="search"
                className={styles.selectInput}
                placeholder="Search provinces…"
                aria-label="Search provinces"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            )}
            {allProvinces.length === 0 ? (
              <p className={styles.mutedHint}>
                No provinces yet — use the lasso or straight-line tool to draw
                your first territory.
              </p>
            ) : filteredProvinces.length === 0 ? (
              <p className={styles.mutedHint}>No matching provinces.</p>
            ) : (
              <div className={historyStyles.historyEntries}>
                {filteredProvinces.map(([pid, prov]) => (
                  <Card key={pid} density="list">
                    <button
                      type="button"
                      className={historyStyles.historyEntryBtn}
                      data-testid={`studio-province-row-${pid}`}
                      onClick={(e) => {
                        if (e.shiftKey && onHighlightProvinces) {
                          const base =
                            highlightedProvinceIds.length > 0
                              ? highlightedProvinceIds
                              : selectedProvinceId
                                ? [selectedProvinceId]
                                : [];
                          const next = base.includes(pid)
                            ? base.filter((id) => id !== pid)
                            : [...base, pid];
                          onHighlightProvinces(next);
                          return;
                        }
                        onHighlightProvinces?.([]);
                        onSelectProvince(pid);
                      }}
                    >
                      <div className={historyStyles.historyEntryTop}>
                        <span className={historyStyles.historyEntryUnit}>
                          <span
                            className={styles.provinceDot}
                            style={{
                              background: TERRAIN_DOT_COLOR[prov.type],
                            }}
                            aria-hidden="true"
                          />
                          <span>
                            {prov.name && prov.name.trim() !== ''
                              ? `${prov.name} (${pid})`
                              : pid}
                          </span>
                        </span>
                        <span className={styles.provinceRowMeta}>
                          {prov.isSupplyCenter && (
                            <Star
                              size={12}
                              className={styles.provinceScStar}
                              fill="currentColor"
                              aria-label="Supply Center"
                            />
                          )}
                          <span>{TERRAIN_LABEL[prov.type] ?? prov.type}</span>
                        </span>
                      </div>
                    </button>
                  </Card>
                ))}
              </div>
            )}
          </div>
        )}
      </CollapsibleSection>
    </div>
  );
}
