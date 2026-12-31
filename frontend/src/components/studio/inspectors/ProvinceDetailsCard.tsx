import { Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ProvinceType } from '../../../types/diplomacy';
import { isProvinceId } from '../../../utils/studio/mapNaming';
import {
  renameProvinceInDraft,
  updateProvinceInDraft,
} from '../../../utils/studio/studioDraftMutations';
import type {
  MapValidationReport,
  StudioDraft,
} from '../../../utils/studio/studioTypes';
import displayStyles from '../../header/DisplaySettings.module.css';
import adminStyles from '../../map/hud/AdminTileInspector.module.css';
import floatingStyles from '../../map/hud/FloatingMenu.module.css';
import { Button } from '../../ui/Button';
import fieldStyles from '../../ui/FormField.module.css';
import { IconButton } from '../../ui/IconButton';
import {
  IconSelectDropdown,
  type IconSelectOption,
} from '../../ui/IconSelectDropdown';
import { NodeEdgesSection } from './NodeEdgesSection';
import styles from './StudioInspector.module.css';

export interface ProvinceDetailsCardProps {
  draft: StudioDraft;
  selectedProvinceId: string;
  clientReport: MapValidationReport;
  onSelectProvince: (id: string | null) => void;
  onRemoveProvince: (id: string) => void;
  onConnectEdge: (fromId: string, toId: string) => void;
  onCommitDraft: (
    updater: (prev: StudioDraft) => StudioDraft,
    options?: {
      recordUndo?: boolean;
      syncEdges?: boolean;
      coalesceKey?: string;
    },
  ) => void;
}

export function ProvinceDetailsCard({
  draft,
  selectedProvinceId,
  clientReport,
  onSelectProvince,
  onRemoveProvince,
  onConnectEdge,
  onCommitDraft,
}: ProvinceDetailsCardProps) {
  const [newCoast, setNewCoast] = useState('');
  const [renameCode, setRenameCode] = useState(selectedProvinceId);
  useEffect(() => {
    setRenameCode(selectedProvinceId);
    setNewCoast('');
  }, [selectedProvinceId]);

  const prov = draft.nodes.provinces[selectedProvinceId];
  if (!prov) return null;

  const provErrors = clientReport.errors.filter(
    (e) => e.provinceId === selectedProvinceId,
  );
  const canBeCoast = Boolean(
    prov.type === 'COAST' ||
      prov.coasts.length > 0 ||
      draft.edges.some((e) => {
        if (e.from !== selectedProvinceId && e.to !== selectedProvinceId) {
          return false;
        }
        const peerId = e.from === selectedProvinceId ? e.to : e.from;
        const peer = draft.nodes.provinces[peerId];
        return peer?.type === 'SEA' || e.mode === 'fleet' || e.mode === 'both';
      }),
  );

  const cleanRenameCode = renameCode
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');

  const handleRenameProvince = () => {
    if (cleanRenameCode === selectedProvinceId) return;
    if (
      !isProvinceId(cleanRenameCode) ||
      draft.nodes.provinces[cleanRenameCode]
    ) {
      setRenameCode(selectedProvinceId);
      return;
    }
    onCommitDraft(
      (prev) =>
        renameProvinceInDraft(prev, selectedProvinceId, cleanRenameCode),
      { syncEdges: true },
    );
    onSelectProvince(cleanRenameCode);
  };

  const titleLabel =
    prov.name && prov.name.trim() !== ''
      ? `${prov.name} (${selectedProvinceId})`
      : selectedProvinceId;

  const terrainOptions: IconSelectOption<ProvinceType>[] = [
    { value: 'LAND', label: 'Land' },
    ...(canBeCoast ? [{ value: 'COAST' as const, label: 'Coast' }] : []),
    { value: 'SEA', label: 'Sea' },
    { value: 'IMPASSABLE', label: 'Impassable' },
  ];

  const nationOptions: IconSelectOption[] = draft.nodes.powers.map((p) => {
    const color = draft.style.powers[p.id]?.color ?? '#64748b';
    return {
      value: p.id,
      label: `${p.name} (${p.id})`,
      icon: (
        <span
          className={floatingStyles.tacticalPowerDot}
          style={{ backgroundColor: color }}
        />
      ),
    };
  });

  return (
    <div
      className={`${adminStyles.adminTileInspector} ${styles.step2Controls}`}
      data-testid="studio-selected-province-card"
    >
        <div className={adminStyles.adminInspectorCardHeader}>
          <div className={floatingStyles.floatingUnitTitle}>
            {prov.homePower && (
              <span
                className={floatingStyles.tacticalPowerDot}
                style={{
                  backgroundColor:
                    draft.style.powers[prov.homePower]?.color ?? '#64748b',
                }}
              />
            )}
            <strong>{titleLabel}</strong>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
            <IconButton
              size="xs"
              tone="danger"
              data-testid="studio-prov-delete-btn"
              aria-label={`Delete ${selectedProvinceId}`}
              title={`Delete ${selectedProvinceId}`}
              onClick={() => onRemoveProvince(selectedProvinceId)}
            >
              <Trash2 size={13} aria-hidden="true" />
            </IconButton>
            <button
              type="button"
              className={floatingStyles.floatingCloseBtn}
              data-testid="studio-deselect-province-btn"
              aria-label="Deselect province"
              title="Deselect (Esc)"
              onClick={() => onSelectProvince(null)}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className={adminStyles.adminInspectorBody}>
          <div className={styles.nameIdRow}>
            <div className={fieldStyles.field}>
              <label htmlFor="studio-prov-name">Display Name</label>
              <input
                id="studio-prov-name"
                value={prov.name}
                onChange={(e) => {
                  const name = e.target.value;
                  onCommitDraft(
                    (prev) =>
                      updateProvinceInDraft(prev, selectedProvinceId, { name }),
                    { coalesceKey: `prov-${selectedProvinceId}-name` },
                  );
                }}
              />
            </div>

            <div className={fieldStyles.field}>
              <label htmlFor="studio-prov-rename">3-Char ID</label>
              <input
                id="studio-prov-rename"
                maxLength={3}
                value={renameCode}
                onChange={(e) =>
                  setRenameCode(
                    e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''),
                  )
                }
                onBlur={handleRenameProvince}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.currentTarget.blur();
                  }
                }}
              />
            </div>
          </div>

          <div className={adminStyles.adminInspectorField}>
            <label
              className={adminStyles.adminInspectorSublabel}
              htmlFor="studio-prov-type"
            >
              Terrain
            </label>
            <IconSelectDropdown<ProvinceType>
              id="studio-prov-type"
              value={prov.type}
              options={terrainOptions}
              onChange={(type) => {
                if (!type) return;
                onCommitDraft(
                  (prev) => ({
                    ...updateProvinceInDraft(prev, selectedProvinceId, {
                      type,
                      ...(type === 'SEA' || type === 'IMPASSABLE'
                        ? { isSupplyCenter: false, homePower: null }
                        : {}),
                      ...(type === 'LAND' || type === 'IMPASSABLE'
                        ? { coasts: [] }
                        : {}),
                    }),
                    edges:
                      type === 'IMPASSABLE'
                        ? prev.edges.map((edge) =>
                            edge.from === selectedProvinceId ||
                            edge.to === selectedProvinceId
                              ? { ...edge, mode: 'border' as const }
                              : edge,
                          )
                        : prev.edges,
                  }),
                  { syncEdges: true },
                );
              }}
            />
          </div>

          {provErrors.length > 0 && (
            <div
              className={styles.importError}
              data-testid="studio-prov-inline-errors"
              role="alert"
            >
              {provErrors[0].message}
            </div>
          )}

          {prov.type !== 'SEA' && prov.type !== 'IMPASSABLE' && (
            <>
              <div className={adminStyles.adminInspectorField}>
                <label
                  className={adminStyles.adminInspectorSublabel}
                  htmlFor="studio-prov-home"
                >
                  Nation
                </label>
                <IconSelectDropdown
                  id="studio-prov-home"
                  value={prov.homePower ?? null}
                  options={nationOptions}
                  emptyOption={{ label: 'Neutral' }}
                  onChange={(homePower) =>
                    onCommitDraft((prev) =>
                      updateProvinceInDraft(prev, selectedProvinceId, {
                        homePower,
                      }),
                    )
                  }
                />
              </div>

              <label className={displayStyles.nativeControlRow}>
                <input
                  type="checkbox"
                  className={displayStyles.nativeControlInput}
                  checked={prov.isSupplyCenter}
                  data-testid="studio-prov-sc-checkbox"
                  onChange={(e) => {
                    const checked = e.target.checked;
                    onCommitDraft((prev) => {
                      const pos = prev.nodePositions[selectedProvinceId] ?? {
                        x: 100,
                        y: 100,
                      };
                      const pStyle = prev.style.provinces[selectedProvinceId];
                      return {
                        ...updateProvinceInDraft(prev, selectedProvinceId, {
                          isSupplyCenter: checked,
                        }),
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
                <span className={displayStyles.displayOptionText}>
                  <span className={displayStyles.displayOptionName}>
                    Supply Center
                  </span>
                </span>
              </label>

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
                              (prev) =>
                                updateProvinceInDraft(
                                  prev,
                                  selectedProvinceId,
                                  (existing) => ({
                                    coasts: existing.coasts.filter(
                                      (x) => x !== c,
                                    ),
                                  }),
                                ),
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
                          (prev) =>
                            updateProvinceInDraft(
                              prev,
                              selectedProvinceId,
                              (existing) => ({
                                coasts: [...existing.coasts, code],
                              }),
                            ),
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

          <hr className={adminStyles.adminInspectorDivider} />

          <NodeEdgesSection
            draft={draft}
            provinceId={selectedProvinceId}
            onConnectEdge={onConnectEdge}
            onCommitDraft={onCommitDraft}
          />
        </div>
    </div>
  );
}
