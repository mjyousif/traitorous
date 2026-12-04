import {
  GitBranch,
  MapPin,
  Mountain,
  MousePointer,
  Trash2,
  Waves,
} from 'lucide-react';
import { useState } from 'react';
import type { ProvinceType } from '../../../types/diplomacy';
import { cx } from '../../../utils/cx';
import { isReservedProvinceId } from '../../../utils/studio/datcKeywords';
import { renameProvinceInDraft } from '../../../utils/studio/studioDraftMutations';
import type {
  MapValidationReport,
  StudioDraft,
  StudioTool,
} from '../../../utils/studio/studioTypes';
import { Button } from '../../ui/Button';
import fieldStyles from '../../ui/FormField.module.css';
import scrollbarStyles from '../../ui/Scrollbars.module.css';
import { NodeEdgesSection } from './NodeEdgesSection';
import { StageImportCard } from './StageImportCard';
import styles from './StudioInspector.module.css';

export interface NodesInspectorProps {
  draft: StudioDraft;
  tool: StudioTool;
  onChangeTool: (tool: StudioTool) => void;
  selectedProvinceId: string | null;
  onSelectProvince: (id: string | null) => void;
  onCommitDraft: (
    updater: (prev: StudioDraft) => StudioDraft,
    options?: { recordUndo?: boolean; syncEdges?: boolean },
  ) => void;
  onRemoveProvince: (provinceId: string) => void;
  onConnectEdge: (fromId: string, toId: string) => void;
  clientReport: MapValidationReport;
  triggerToast?: (msg: string) => void;
}

export function NodesInspector({
  draft,
  tool,
  onChangeTool,
  selectedProvinceId,
  onSelectProvince,
  onCommitDraft,
  onRemoveProvince,
  onConnectEdge,
  clientReport,
  triggerToast,
}: NodesInspectorProps) {
  const [newCoast, setNewCoast] = useState('');
  const [renameCode, setRenameCode] = useState('');
  const prov = selectedProvinceId
    ? draft.nodes.provinces[selectedProvinceId]
    : undefined;
  const provErrors = selectedProvinceId
    ? clientReport.errors.filter((e) => e.provinceId === selectedProvinceId)
    : [];
  const cleanRenameCode = renameCode
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  const renameReservedError =
    cleanRenameCode.length === 3 && isReservedProvinceId(cleanRenameCode)
      ? `Province ID '${cleanRenameCode}' is a reserved Diplomacy keyword (e.g. THE, CUT, TSR, VIA).`
      : null;

  const handleRenameProvince = () => {
    if (!selectedProvinceId || !prov) return;
    if (
      !/^[A-Z0-9]{3}$/.test(cleanRenameCode) ||
      cleanRenameCode === selectedProvinceId
    )
      return;
    if (isReservedProvinceId(cleanRenameCode)) return;
    if (draft.nodes.provinces[cleanRenameCode]) return;
    onCommitDraft(
      (prev) =>
        renameProvinceInDraft(prev, selectedProvinceId, cleanRenameCode),
      {
        syncEdges: true,
      },
    );
    setRenameCode('');
    onSelectProvince(cleanRenameCode);
  };

  return (
    <div
      className={cx(styles.inspectorBody, scrollbarStyles.thin)}
      data-testid="studio-nodes-inspector"
    >
      <div className={styles.sectionCard}>
        <h3 className={styles.sectionTitle}>Graph Tools</h3>
        <div className={styles.toolGrid}>
          <button
            type="button"
            className={styles.toolBtn}
            data-active={tool === 'select'}
            data-testid="studio-tool-select"
            onClick={() => onChangeTool('select')}
          >
            <MousePointer size={13} />
            <span>Select</span>
          </button>
          <button
            type="button"
            className={styles.toolBtn}
            data-active={tool === 'add-land'}
            data-testid="studio-tool-add-land"
            onClick={() => onChangeTool('add-land')}
          >
            <MapPin size={13} />
            <span>+ Land</span>
          </button>
          <button
            type="button"
            className={styles.toolBtn}
            data-active={tool === 'add-sea'}
            data-testid="studio-tool-add-sea"
            onClick={() => onChangeTool('add-sea')}
          >
            <Waves size={13} />
            <span>+ Sea</span>
          </button>
          <button
            type="button"
            className={styles.toolBtn}
            data-active={tool === 'add-impassable'}
            data-testid="studio-tool-add-impassable"
            onClick={() => onChangeTool('add-impassable')}
          >
            <Mountain size={13} />
            <span>+ Peak</span>
          </button>
          <button
            type="button"
            className={styles.toolBtn}
            data-active={tool === 'draw-edge'}
            data-testid="studio-tool-draw-edge"
            onClick={() => onChangeTool('draw-edge')}
          >
            <GitBranch size={13} />
            <span>Connect</span>
          </button>
          <button
            type="button"
            className={styles.toolBtn}
            data-active={tool === 'delete'}
            data-danger="true"
            data-testid="studio-tool-delete"
            onClick={() => onChangeTool('delete')}
          >
            <Trash2 size={13} />
            <span>Delete</span>
          </button>
        </div>
        <p className={styles.mutedHint}>
          Drag nodes to reposition. The planar guard blocks intersecting edges
          automatically.
        </p>
      </div>

      {prov && selectedProvinceId ? (
        <>
          <div className={styles.sectionCard}>
            <h3 className={styles.sectionTitle}>
              Province: {selectedProvinceId}
            </h3>
            <div className={fieldStyles.field}>
              <label htmlFor="studio-prov-name">Display Name</label>
              <input
                id="studio-prov-name"
                value={prov.name}
                onChange={(e) => {
                  const name = e.target.value;
                  onCommitDraft((prev) => ({
                    ...prev,
                    nodes: {
                      ...prev.nodes,
                      provinces: {
                        ...prev.nodes.provinces,
                        [selectedProvinceId]: { ...prov, name },
                      },
                    },
                  }));
                }}
              />
            </div>

            <div className={styles.row2}>
              <div className={fieldStyles.field}>
                <label htmlFor="studio-prov-type">Terrain</label>
                <select
                  id="studio-prov-type"
                  value={prov.type}
                  onChange={(e) => {
                    const type = e.target.value as ProvinceType;
                    onCommitDraft(
                      (prev) => ({
                        ...prev,
                        edges:
                          type === 'IMPASSABLE'
                            ? prev.edges.map((edge) =>
                                edge.from === selectedProvinceId ||
                                edge.to === selectedProvinceId
                                  ? { ...edge, mode: 'border' as const }
                                  : edge,
                              )
                            : prev.edges,
                        nodes: {
                          ...prev.nodes,
                          provinces: {
                            ...prev.nodes.provinces,
                            [selectedProvinceId]: {
                              ...prov,
                              type,
                              ...(type === 'SEA' || type === 'IMPASSABLE'
                                ? { isSupplyCenter: false, homePower: null }
                                : {}),
                              ...(type === 'LAND' || type === 'IMPASSABLE'
                                ? { coasts: [] }
                                : {}),
                            },
                          },
                        },
                      }),
                      { syncEdges: true },
                    );
                  }}
                >
                  <option value="LAND">Land</option>
                  <option value="COAST">Coast</option>
                  <option value="SEA">Sea</option>
                  <option value="IMPASSABLE">Impassable</option>
                </select>
              </div>

              <div className={fieldStyles.field}>
                <label htmlFor="studio-prov-rename">3-Char ID</label>
                <div className={styles.row2}>
                  <input
                    id="studio-prov-rename"
                    maxLength={3}
                    placeholder={selectedProvinceId}
                    value={renameCode}
                    onChange={(e) =>
                      setRenameCode(e.target.value.toUpperCase())
                    }
                  />
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={Boolean(renameReservedError)}
                    onClick={handleRenameProvince}
                  >
                    Rename
                  </Button>
                </div>
              </div>
            </div>
            {(renameReservedError || provErrors.length > 0) && (
              <div
                className={styles.importError}
                data-testid="studio-prov-inline-errors"
                role="alert"
              >
                {renameReservedError ?? provErrors[0]?.message}
              </div>
            )}

            {prov.type !== 'SEA' && prov.type !== 'IMPASSABLE' && (
              <>
                <label className={styles.checkboxRow}>
                  <span>Supply Center (SC)</span>
                  <input
                    type="checkbox"
                    checked={prov.isSupplyCenter}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      onCommitDraft((prev) => {
                        const pos = prev.nodePositions[selectedProvinceId] ?? {
                          x: 100,
                          y: 100,
                        };
                        const pStyle = prev.style.provinces[selectedProvinceId];
                        return {
                          ...prev,
                          nodes: {
                            ...prev.nodes,
                            provinces: {
                              ...prev.nodes.provinces,
                              [selectedProvinceId]: {
                                ...prov,
                                isSupplyCenter: checked,
                                homePower: checked ? prov.homePower : null,
                              },
                            },
                          },
                          style: {
                            ...prev.style,
                            provinces: {
                              ...prev.style.provinces,
                              [selectedProvinceId]: {
                                ...(pStyle ?? { unit: [pos.x, pos.y] }),
                                star: checked
                                  ? (pStyle?.star ?? [pos.x - 16, pos.y - 16])
                                  : undefined,
                              },
                            },
                          },
                        };
                      });
                    }}
                  />
                </label>

                {prov.isSupplyCenter && (
                  <div className={fieldStyles.field}>
                    <label htmlFor="studio-prov-home">Home Power</label>
                    <select
                      id="studio-prov-home"
                      value={prov.homePower ?? ''}
                      onChange={(e) => {
                        const homePower = e.target.value || null;
                        onCommitDraft((prev) => ({
                          ...prev,
                          nodes: {
                            ...prev.nodes,
                            provinces: {
                              ...prev.nodes.provinces,
                              [selectedProvinceId]: { ...prov, homePower },
                            },
                          },
                        }));
                      }}
                    >
                      <option value="">Neutral SC</option>
                      {draft.nodes.powers.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.id})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {prov.type === 'COAST' && (
                  <div className={fieldStyles.field}>
                    <label>Split Coasts (e.g. NC, SC, EC)</label>
                    <div className={styles.chipList}>
                      {prov.coasts.map((c) => (
                        <span key={c} className={styles.chip}>
                          {c}
                          <button
                            type="button"
                            className={styles.chipRemove}
                            aria-label={`Remove coast ${c}`}
                            onClick={() =>
                              onCommitDraft(
                                (prev) => ({
                                  ...prev,
                                  nodes: {
                                    ...prev.nodes,
                                    provinces: {
                                      ...prev.nodes.provinces,
                                      [selectedProvinceId]: {
                                        ...prov,
                                        coasts: prov.coasts.filter(
                                          (x) => x !== c,
                                        ),
                                      },
                                    },
                                  },
                                }),
                                { syncEdges: true },
                              )
                            }
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                    <div className={styles.row2}>
                      <input
                        maxLength={2}
                        placeholder="NC"
                        value={newCoast}
                        onChange={(e) =>
                          setNewCoast(e.target.value.toUpperCase())
                        }
                      />
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          const code = newCoast.trim().toUpperCase();
                          if (
                            !/^[A-Z]{2}$/.test(code) ||
                            prov.coasts.includes(code)
                          ) {
                            return;
                          }
                          onCommitDraft(
                            (prev) => ({
                              ...prev,
                              nodes: {
                                ...prev.nodes,
                                provinces: {
                                  ...prev.nodes.provinces,
                                  [selectedProvinceId]: {
                                    ...prov,
                                    coasts: [...prov.coasts, code],
                                  },
                                },
                              },
                            }),
                            { syncEdges: true },
                          );
                          setNewCoast('');
                        }}
                      >
                        Add Coast
                      </Button>
                    </div>
                  </div>
                )}
              </>
            )}

            <Button
              size="sm"
              variant="danger-soft"
              onClick={() => onRemoveProvince(selectedProvinceId)}
            >
              Delete {selectedProvinceId}
            </Button>
          </div>

          <NodeEdgesSection
            draft={draft}
            provinceId={selectedProvinceId}
            onConnectEdge={onConnectEdge}
            onCommitDraft={onCommitDraft}
          />
        </>
      ) : (
        <div className={styles.sectionCard}>
          <p className={styles.mutedHint}>
            Select a province node on the canvas to edit its terrain, supply
            center status, split coasts, and edges.
          </p>
        </div>
      )}

      <div className={styles.sectionCard}>
        <h3 className={styles.sectionTitle}>Topology Pulse</h3>
        <div className={styles.statsGrid}>
          <div className={styles.statPill}>
            <span>Provinces</span>
            <strong>{clientReport.stats.provinceCount}</strong>
          </div>
          <div className={styles.statPill}>
            <span>Supply Centers</span>
            <strong>{clientReport.stats.scCount}</strong>
          </div>
          <div className={styles.statPill}>
            <span>Edges</span>
            <strong>{draft.edges.length}</strong>
          </div>
          <div className={styles.statPill}>
            <span>Impassable</span>
            <strong>{clientReport.stats.impassableCount}</strong>
          </div>
        </div>
      </div>

      <StageImportCard
        draft={draft}
        stage="nodes"
        title="Upload / Paste Nodes JSON"
        hint="Import AI-generated `nodes.json` (provinces, edges, and optional nodePositions)."
        onCommitDraft={onCommitDraft}
        triggerToast={triggerToast}
      />
    </div>
  );
}
