import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { ProvinceType } from '../../../types/diplomacy';
import type { ProvinceStyle } from '../../../types/mapPack';
import { cx } from '../../../utils/cx';
import type { StudioDraft } from '../../../utils/studio/studioTypes';
import { Button } from '../../ui/Button';
import fieldStyles from '../../ui/FormField.module.css';
import scrollbarStyles from '../../ui/Scrollbars.module.css';
import { MapStylesCard } from './MapStylesCard';
import { NumberInput } from './NumberInput';
import styles from './StudioInspector.module.css';
import { ThemePaletteCard } from './ThemePaletteCard';

export interface StyleInspectorProps {
  draft: StudioDraft;
  selectedProvinceId: string | null;
  previewSkinId: string | null;
  onSelectPreviewSkin: (skinId: string) => void;
  onCommitDraft: (
    updater: (prev: StudioDraft) => StudioDraft,
    options?: {
      recordUndo?: boolean;
      syncEdges?: boolean;
      coalesceKey?: string;
    },
  ) => void;
}

const PROVINCE_TYPES: ProvinceType[] = ['LAND', 'COAST', 'SEA', 'IMPASSABLE'];

export function StyleInspector({
  draft,
  selectedProvinceId,
  previewSkinId,
  onSelectPreviewSkin,
  onCommitDraft,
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

  const updateProvStyle = (
    updater: (cur: ProvinceStyle) => ProvinceStyle,
    coalesceKey?: string,
  ) => {
    if (!selectedProvinceId || !pStyle) return;
    onCommitDraft(
      (prev) => ({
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
      }),
      { coalesceKey },
    );
  };

  return (
    <div
      className={cx(styles.inspectorBody, scrollbarStyles.thin)}
      data-testid="studio-style-inspector"
    >
      {selectedProvinceId && prov && pStyle ? (
        <div key={selectedProvinceId} className={styles.sectionCard}>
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
              <NumberInput
                value={pStyle.unit[0]}
                onCommit={(x) =>
                  updateProvStyle(
                    (c) => ({ ...c, unit: [x, c.unit[1]] }),
                    `prov-${selectedProvinceId}-unit-x`,
                  )
                }
              />
            </div>
            <div className={fieldStyles.field}>
              <label>Unit Y</label>
              <NumberInput
                value={pStyle.unit[1]}
                onCommit={(y) =>
                  updateProvStyle(
                    (c) => ({ ...c, unit: [c.unit[0], y] }),
                    `prov-${selectedProvinceId}-unit-y`,
                  )
                }
              />
            </div>
          </div>

          {prov.isSupplyCenter && (
            <div className={styles.row2}>
              <div className={fieldStyles.field}>
                <label>SC Star X</label>
                <NumberInput
                  value={pStyle.star?.[0] ?? pStyle.unit[0] - 16}
                  onCommit={(x) =>
                    updateProvStyle(
                      (c) => ({
                        ...c,
                        star: [x, c.star?.[1] ?? c.unit[1] - 16],
                      }),
                      `prov-${selectedProvinceId}-star-x`,
                    )
                  }
                />
              </div>
              <div className={fieldStyles.field}>
                <label>SC Star Y</label>
                <NumberInput
                  value={pStyle.star?.[1] ?? pStyle.unit[1] - 16}
                  onCommit={(y) =>
                    updateProvStyle(
                      (c) => ({
                        ...c,
                        star: [c.star?.[0] ?? c.unit[0] - 16, y],
                      }),
                      `prov-${selectedProvinceId}-star-y`,
                    )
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
                  <NumberInput
                    value={pStyle.name.angle}
                    onCommit={(angle) =>
                      updateProvStyle(
                        (c) => ({
                          ...c,
                          name: c.name ? { ...c.name, angle } : undefined,
                        }),
                        `prov-${selectedProvinceId}-angle`,
                      )
                    }
                  />
                </div>
                <div className={fieldStyles.field}>
                  <label>Size</label>
                  <NumberInput
                    min={6}
                    max={48}
                    value={pStyle.name.size}
                    onCommit={(size) =>
                      updateProvStyle(
                        (c) => ({
                          ...c,
                          name: c.name ? { ...c.name, size } : undefined,
                        }),
                        `prov-${selectedProvinceId}-size`,
                      )
                    }
                  />
                </div>
                <div className={fieldStyles.field}>
                  <label>Spacing</label>
                  <NumberInput
                    step={0.5}
                    value={pStyle.name.spacing ?? 0}
                    onCommit={(spacing) =>
                      updateProvStyle(
                        (c) => ({
                          ...c,
                          name: c.name ? { ...c.name, spacing } : undefined,
                        }),
                        `prov-${selectedProvinceId}-spacing`,
                      )
                    }
                  />
                </div>
              </div>

              <div className={styles.row2}>
                <div className={fieldStyles.field}>
                  <label>Wrap After Words</label>
                  <NumberInput
                    min={0}
                    max={5}
                    value={pStyle.name.wrap?.after ?? 0}
                    onCommit={(after) =>
                      updateProvStyle(
                        (c) => ({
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
                        }),
                        `prov-${selectedProvinceId}-wrap`,
                      )
                    }
                  />
                </div>
                <div className={fieldStyles.field}>
                  <label>Short Name</label>
                  <input
                    placeholder="e.g. NTH"
                    value={pStyle.shortName ?? ''}
                    onChange={(e) =>
                      updateProvStyle(
                        (c) => ({
                          ...c,
                          shortName: e.target.value || undefined,
                        }),
                        `prov-${selectedProvinceId}-short-name`,
                      )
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

      <MapStylesCard
        draft={draft}
        previewSkinId={previewSkinId}
        onSelectPreviewSkin={onSelectPreviewSkin}
        onCommitDraft={onCommitDraft}
      />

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
          <NumberInput
            aria-label="Coast tag X"
            value={newTagX}
            onCommit={setNewTagX}
          />
          <NumberInput
            aria-label="Coast tag Y"
            value={newTagY}
            onCommit={setNewTagY}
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
    </div>
  );
}
