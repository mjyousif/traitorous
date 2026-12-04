import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { ProvinceType } from '../../../types/diplomacy';
import type { ProvinceStyle } from '../../../types/mapPack';
import { cx } from '../../../utils/cx';
import type { StudioDraft } from '../../../utils/studio/studioTypes';
import { Button } from '../../ui/Button';
import fieldStyles from '../../ui/FormField.module.css';
import scrollbarStyles from '../../ui/Scrollbars.module.css';
import { StageImportCard } from './StageImportCard';
import styles from './StudioInspector.module.css';
import { ThemePaletteCard } from './ThemePaletteCard';

export interface StyleInspectorProps {
  draft: StudioDraft;
  selectedProvinceId: string | null;
  onCommitDraft: (
    updater: (prev: StudioDraft) => StudioDraft,
    options?: { recordUndo?: boolean; syncEdges?: boolean },
  ) => void;
  triggerToast?: (msg: string) => void;
}

const PROVINCE_TYPES: ProvinceType[] = ['LAND', 'COAST', 'SEA', 'IMPASSABLE'];

export function StyleInspector({
  draft,
  selectedProvinceId,
  onCommitDraft,
  triggerToast,
}: StyleInspectorProps) {
  const [newTagText, setNewTagText] = useState('NC');
  const [newTagX, setNewTagX] = useState(120);
  const [newTagY, setNewTagY] = useState(120);

  const prov = selectedProvinceId
    ? draft.nodes.provinces[selectedProvinceId]
    : undefined;
  const pStyle: ProvinceStyle | undefined = selectedProvinceId
    ? draft.style.provinces[selectedProvinceId]
    : undefined;

  const updateProvStyle = (updater: (cur: ProvinceStyle) => ProvinceStyle) => {
    if (!selectedProvinceId || !pStyle) return;
    onCommitDraft((prev) => ({
      ...prev,
      style: {
        ...prev.style,
        provinces: {
          ...prev.style.provinces,
          [selectedProvinceId]: updater(
            prev.style.provinces[selectedProvinceId] ?? pStyle,
          ),
        },
      },
    }));
  };

  return (
    <div
      className={cx(styles.inspectorBody, scrollbarStyles.thin)}
      data-testid="studio-style-inspector"
    >
      {selectedProvinceId && prov && pStyle ? (
        <div className={styles.sectionCard}>
          <h3 className={styles.sectionTitle}>
            Markers &amp; Label: {selectedProvinceId}
          </h3>
          <p className={styles.mutedHint}>
            Drag unit, SC star, dislodged, coast, and label handles directly on
            the canvas.
          </p>

          <div className={styles.row2}>
            <div className={fieldStyles.field}>
              <label>Unit X</label>
              <input
                type="number"
                value={pStyle.unit[0]}
                onChange={(e) =>
                  updateProvStyle((c) => ({
                    ...c,
                    unit: [Number(e.target.value) || 0, c.unit[1]],
                  }))
                }
              />
            </div>
            <div className={fieldStyles.field}>
              <label>Unit Y</label>
              <input
                type="number"
                value={pStyle.unit[1]}
                onChange={(e) =>
                  updateProvStyle((c) => ({
                    ...c,
                    unit: [c.unit[0], Number(e.target.value) || 0],
                  }))
                }
              />
            </div>
          </div>

          {prov.isSupplyCenter && (
            <div className={styles.row2}>
              <div className={fieldStyles.field}>
                <label>SC Star X</label>
                <input
                  type="number"
                  value={pStyle.star?.[0] ?? pStyle.unit[0] - 16}
                  onChange={(e) =>
                    updateProvStyle((c) => ({
                      ...c,
                      star: [
                        Number(e.target.value) || 0,
                        c.star?.[1] ?? c.unit[1] - 16,
                      ],
                    }))
                  }
                />
              </div>
              <div className={fieldStyles.field}>
                <label>SC Star Y</label>
                <input
                  type="number"
                  value={pStyle.star?.[1] ?? pStyle.unit[1] - 16}
                  onChange={(e) =>
                    updateProvStyle((c) => ({
                      ...c,
                      star: [
                        c.star?.[0] ?? c.unit[0] - 16,
                        Number(e.target.value) || 0,
                      ],
                    }))
                  }
                />
              </div>
            </div>
          )}

          <div className={styles.checkboxRow}>
            <span>Custom Dislodged Anchor</span>
            <input
              type="checkbox"
              checked={Boolean(pStyle.dislodged)}
              onChange={(e) =>
                updateProvStyle((c) => ({
                  ...c,
                  dislodged: e.target.checked
                    ? [c.unit[0] + 18, c.unit[1] + 16]
                    : undefined,
                }))
              }
            />
          </div>

          {pStyle.name && (
            <>
              <div className={styles.row3}>
                <div className={fieldStyles.field}>
                  <label>Angle°</label>
                  <input
                    type="number"
                    value={pStyle.name.angle}
                    onChange={(e) =>
                      updateProvStyle((c) => ({
                        ...c,
                        name: c.name
                          ? { ...c.name, angle: Number(e.target.value) || 0 }
                          : undefined,
                      }))
                    }
                  />
                </div>
                <div className={fieldStyles.field}>
                  <label>Size</label>
                  <input
                    type="number"
                    min={6}
                    max={48}
                    value={pStyle.name.size}
                    onChange={(e) =>
                      updateProvStyle((c) => ({
                        ...c,
                        name: c.name
                          ? {
                              ...c.name,
                              size: Math.max(6, Number(e.target.value) || 12),
                            }
                          : undefined,
                      }))
                    }
                  />
                </div>
                <div className={fieldStyles.field}>
                  <label>Spacing</label>
                  <input
                    type="number"
                    step={0.5}
                    value={pStyle.name.spacing ?? 0}
                    onChange={(e) =>
                      updateProvStyle((c) => ({
                        ...c,
                        name: c.name
                          ? { ...c.name, spacing: Number(e.target.value) || 0 }
                          : undefined,
                      }))
                    }
                  />
                </div>
              </div>

              <div className={styles.row2}>
                <div className={fieldStyles.field}>
                  <label>Wrap After Words</label>
                  <input
                    type="number"
                    min={0}
                    max={5}
                    value={pStyle.name.wrap?.after ?? 0}
                    onChange={(e) => {
                      const after = Number(e.target.value) || 0;
                      updateProvStyle((c) => ({
                        ...c,
                        name: c.name
                          ? {
                              ...c.name,
                              wrap:
                                after > 0
                                  ? {
                                      after,
                                      leading: c.name.wrap?.leading ?? 12,
                                    }
                                  : undefined,
                            }
                          : undefined,
                      }));
                    }}
                  />
                </div>
                <div className={fieldStyles.field}>
                  <label>Short Name</label>
                  <input
                    placeholder="e.g. NTH"
                    value={pStyle.shortName ?? ''}
                    onChange={(e) =>
                      updateProvStyle((c) => ({
                        ...c,
                        shortName: e.target.value || undefined,
                      }))
                    }
                  />
                </div>
              </div>
            </>
          )}
        </div>
      ) : (
        <div className={styles.sectionCard}>
          <p className={styles.mutedHint}>
            Click a province on the canvas to adjust its unit, SC star,
            dislodged, coast, and name label anchors.
          </p>
        </div>
      )}

      <ThemePaletteCard draft={draft} onCommitDraft={onCommitDraft} />

      <div className={styles.sectionCard}>
        <h3 className={styles.sectionTitle}>Typography</h3>
        {PROVINCE_TYPES.map((ptype) => {
          const typ = draft.style.typography[ptype];
          return (
            <div key={ptype} className={styles.edgeRow}>
              <span className={styles.edgeLabel}>{ptype}</span>
              <select
                aria-label={`${ptype} font style`}
                className={styles.edgeSelect}
                value={typ.fontStyle}
                onChange={(e) =>
                  onCommitDraft((prev) => ({
                    ...prev,
                    style: {
                      ...prev.style,
                      typography: {
                        ...prev.style.typography,
                        [ptype]: {
                          ...typ,
                          fontStyle: e.target.value as 'normal' | 'italic',
                        },
                      },
                    },
                  }))
                }
              >
                <option value="normal">Normal</option>
                <option value="italic">Italic</option>
              </select>
              <label className={styles.checkboxRow}>
                <span>CAPS</span>
                <input
                  type="checkbox"
                  checked={typ.uppercase}
                  onChange={(e) =>
                    onCommitDraft((prev) => ({
                      ...prev,
                      style: {
                        ...prev.style,
                        typography: {
                          ...prev.style.typography,
                          [ptype]: { ...typ, uppercase: e.target.checked },
                        },
                      },
                    }))
                  }
                />
              </label>
            </div>
          );
        })}
      </div>

      <div className={styles.sectionCard}>
        <h3 className={styles.sectionTitle}>Coast Tag Badges</h3>
        {draft.style.coastTags.map((tag) => (
          <div key={tag.id} className={styles.edgeRow}>
            <span className={styles.edgeLabel}>{tag.text}</span>
            <button
              type="button"
              className={styles.chipRemove}
              onClick={() =>
                onCommitDraft((prev) => ({
                  ...prev,
                  style: {
                    ...prev.style,
                    coastTags: prev.style.coastTags.filter(
                      (t) => t.id !== tag.id,
                    ),
                  },
                }))
              }
            >
              <Trash2 size={12} />
            </button>
          </div>
        ))}
        <div className={styles.row3}>
          <input
            aria-label="Coast tag text"
            maxLength={4}
            value={newTagText}
            onChange={(e) => setNewTagText(e.target.value.toUpperCase())}
          />
          <input
            aria-label="Coast tag X"
            type="number"
            value={newTagX}
            onChange={(e) => setNewTagX(Number(e.target.value) || 0)}
          />
          <input
            aria-label="Coast tag Y"
            type="number"
            value={newTagY}
            onChange={(e) => setNewTagY(Number(e.target.value) || 0)}
          />
        </div>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            const label = newTagText.trim().toUpperCase();
            if (!label) return;
            const id = `tag_${Date.now().toString(36)}`;
            const svg = `<text x="${newTagX}" y="${newTagY}" font-size="9" font-weight="700" fill="#1e293b" text-anchor="middle">${label}</text>`;
            onCommitDraft((prev) => ({
              ...prev,
              style: {
                ...prev.style,
                coastTags: [...prev.style.coastTags, { id, text: label, svg }],
              },
            }));
          }}
        >
          <Plus size={13} />
          <span>Add Coast Tag</span>
        </Button>
      </div>

      <StageImportCard
        draft={draft}
        stage="style"
        title="Upload / Paste Style JSON"
        hint="Import `style.json` palette colors, typography rules, or per-province marker anchors."
        onCommitDraft={onCommitDraft}
        triggerToast={triggerToast}
      />
    </div>
  );
}
