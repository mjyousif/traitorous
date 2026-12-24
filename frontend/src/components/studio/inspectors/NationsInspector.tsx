import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { ArtLayerRef, LoadedMapPack } from '../../../types/mapPack';
import { cx } from '../../../utils/cx';
import { makeSafePowerId } from '../../../utils/studio/datcKeywords';
import type {
  MapValidationReport,
  StudioDraft,
} from '../../../utils/studio/studioTypes';
import { Button } from '../../ui/Button';
import fieldStyles from '../../ui/FormField.module.css';
import scrollbarStyles from '../../ui/Scrollbars.module.css';
import { DraftFlagPreview } from './DraftFlagPreview';
import { FlagDesignerCard } from './FlagDesignerCard';
import { RulesLockBanner } from './RulesLockBanner';
import { StartingUnitsCard } from './StartingUnitsCard';
import styles from './StudioInspector.module.css';

export interface NationsInspectorProps {
  draft: StudioDraft;
  liveMapPack: LoadedMapPack;
  clientReport?: MapValidationReport;
  onCommitDraft: (
    updater: (prev: StudioDraft) => StudioDraft,
    options?: {
      recordUndo?: boolean;
      syncEdges?: boolean;
      coalesceKey?: string;
    },
  ) => void;
  onUploadArtFile: (
    assetPath: string,
    fileOrSvg: File | { svgText: string; name?: string },
  ) => Promise<ArtLayerRef | null>;
  /** False when the server refuses art uploads, which covers designed flags too. */
  uploadsEnabled?: boolean;
  rulesChanged?: boolean;
  onForkVersion?: () => void;
}

const PALETTE_PRESETS = [
  '#2563eb',
  '#dc2626',
  '#16a34a',
  '#d97706',
  '#7c3aed',
  '#0891b2',
  '#db2777',
];

export function NationsInspector({
  draft,
  liveMapPack,
  clientReport,
  onCommitDraft,
  onUploadArtFile,
  uploadsEnabled = false,
  rulesChanged,
  onForkVersion,
}: NationsInspectorProps) {
  const [selectedPowerId, setSelectedPowerId] = useState<string>(
    () => draft.nodes.powers[0]?.id ?? '',
  );
  const [newPowerName, setNewPowerName] = useState('');

  const activePower =
    draft.nodes.powers.find((p) => p.id === selectedPowerId) ??
    draft.nodes.powers[0];
  const activeStyle = activePower
    ? draft.style.powers[activePower.id]
    : undefined;
  const activePowerErrors =
    activePower && clientReport
      ? clientReport.errors.filter((e) => e.powerId === activePower.id)
      : [];

  const handleAddPower = () => {
    const cleanName = newPowerName.trim() || 'New Empire';
    const candidate = makeSafePowerId(
      cleanName,
      new Set(draft.nodes.powers.map((p) => p.id)),
    );
    const color =
      PALETTE_PRESETS[draft.nodes.powers.length % PALETTE_PRESETS.length];
    onCommitDraft((prev) => ({
      ...prev,
      nodes: {
        ...prev.nodes,
        powers: [
          ...prev.nodes.powers,
          {
            id: candidate,
            name: cleanName,
            shortName: cleanName.slice(0, 14),
            adjective: cleanName,
          },
        ],
      },
      style: {
        ...prev.style,
        powers: {
          ...prev.style.powers,
          [candidate]: {
            color,
            fillColor: color,
            borderColor: color,
            lightBg: 'rgba(100, 116, 139, 0.16)',
          },
        },
      },
    }));
    setNewPowerName('');
    setSelectedPowerId(candidate);
  };

  const handleRemovePower = (pid: string) => {
    if (draft.nodes.powers.length <= 2) return;
    onCommitDraft((prev) => {
      const nextPowers = prev.nodes.powers.filter((p) => p.id !== pid);
      const nextStyles = { ...prev.style.powers };
      delete nextStyles[pid];
      const nextProvs = Object.fromEntries(
        Object.entries(prev.nodes.provinces).map(([id, prov]) => [
          id,
          prov.homePower === pid ? { ...prov, homePower: null } : prov,
        ]),
      );
      return {
        ...prev,
        nodes: {
          powers: nextPowers,
          provinces: nextProvs,
          startingUnits: prev.nodes.startingUnits.filter(
            (u) => u.power !== pid,
          ),
        },
        style: { ...prev.style, powers: nextStyles },
      };
    });
  };

  return (
    <div
      className={cx(styles.inspectorBody, scrollbarStyles.thin)}
      data-testid="studio-nations-inspector"
    >
      <RulesLockBanner
        rulesLocked={draft.meta.rulesLocked}
        rulesChanged={rulesChanged}
        onForkVersion={onForkVersion}
      />
      <div className={styles.sectionCard}>
        <h3 className={styles.sectionTitle}>Campaign Metadata &amp; Rules</h3>
        <div className={fieldStyles.field}>
          <label htmlFor="studio-map-name">Map Name</label>
          <input
            id="studio-map-name"
            value={draft.manifest.name}
            onChange={(e) =>
              onCommitDraft(
                (prev) => ({
                  ...prev,
                  manifest: { ...prev.manifest, name: e.target.value },
                }),
                { coalesceKey: 'map-name' },
              )
            }
          />
        </div>
        <div className={styles.row3}>
          <div className={fieldStyles.field}>
            <label htmlFor="studio-victory-scs">Victory SCs</label>
            <input
              id="studio-victory-scs"
              type="number"
              min={1}
              value={draft.manifest.victoryCenters}
              onChange={(e) =>
                onCommitDraft((prev) => ({
                  ...prev,
                  manifest: {
                    ...prev.manifest,
                    victoryCenters: Math.max(1, Number(e.target.value) || 1),
                  },
                }))
              }
            />
          </div>
          <div className={fieldStyles.field}>
            <label>Start Season</label>
            <select
              className={styles.selectInput}
              value={draft.manifest.startSeason}
              onChange={(e) =>
                onCommitDraft((prev) => ({
                  ...prev,
                  manifest: { ...prev.manifest, startSeason: e.target.value },
                }))
              }
            >
              <option value="Spring">Spring</option>
              <option value="Fall">Fall</option>
            </select>
          </div>
          <div className={fieldStyles.field}>
            <label>Start Year</label>
            <input
              type="number"
              value={draft.manifest.startYear}
              onChange={(e) =>
                onCommitDraft((prev) => ({
                  ...prev,
                  manifest: {
                    ...prev.manifest,
                    startYear: Number(e.target.value) || 1901,
                  },
                }))
              }
            />
          </div>
        </div>
      </div>

      <div className={styles.sectionCard}>
        <h3 className={styles.sectionTitle}>
          Nations ({draft.nodes.powers.length})
        </h3>
        {draft.nodes.powers.map((pwr) => (
          <button
            key={pwr.id}
            type="button"
            className={styles.nationRow}
            data-active={activePower?.id === pwr.id}
            onClick={() => setSelectedPowerId(pwr.id)}
          >
            <span className={styles.nationInfo}>
              <DraftFlagPreview
                flag={liveMapPack.flags[pwr.id]}
                color={draft.style.powers[pwr.id]?.color ?? '#64748b'}
                shortName={pwr.shortName}
              />
              <span>{pwr.name}</span>
            </span>
            {draft.nodes.powers.length > 2 && (
              <span
                role="button"
                tabIndex={0}
                className={styles.chipRemove}
                aria-label={`Remove ${pwr.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  handleRemovePower(pwr.id);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.stopPropagation();
                    handleRemovePower(pwr.id);
                  }
                }}
              >
                <Trash2 size={12} />
              </span>
            )}
          </button>
        ))}

        <div className={styles.row2}>
          <input
            aria-label="New nation name"
            className={styles.selectInput}
            placeholder="e.g. Carthage"
            value={newPowerName}
            onChange={(e) => setNewPowerName(e.target.value)}
          />
          <Button size="sm" variant="secondary" onClick={handleAddPower}>
            <Plus size={13} />
            <span>Add Nation</span>
          </Button>
        </div>
      </div>

      {activePower && activeStyle && (
        <>
          <div className={styles.sectionCard}>
            <h3 className={styles.sectionTitle}>
              Nation Details: {activePower.id}
            </h3>
            <div className={styles.row2}>
              <div className={fieldStyles.field}>
                <label>Display Name</label>
                <input
                  value={activePower.name}
                  onChange={(e) =>
                    onCommitDraft(
                      (prev) => ({
                        ...prev,
                        nodes: {
                          ...prev.nodes,
                          powers: prev.nodes.powers.map((p) =>
                            p.id === activePower.id
                              ? {
                                  ...p,
                                  name: e.target.value,
                                  shortName: e.target.value,
                                }
                              : p,
                          ),
                        },
                      }),
                      { coalesceKey: `power-${activePower.id}-name` },
                    )
                  }
                />
              </div>
              <div className={fieldStyles.field}>
                <label>Adjective</label>
                <input
                  value={activePower.adjective}
                  onChange={(e) =>
                    onCommitDraft(
                      (prev) => ({
                        ...prev,
                        nodes: {
                          ...prev.nodes,
                          powers: prev.nodes.powers.map((p) =>
                            p.id === activePower.id
                              ? { ...p, adjective: e.target.value }
                              : p,
                          ),
                        },
                      }),
                      { coalesceKey: `power-${activePower.id}-adjective` },
                    )
                  }
                />
              </div>
            </div>
            {activePowerErrors.length > 0 && (
              <div
                className={styles.importError}
                data-testid="studio-power-inline-errors"
                role="alert"
              >
                {activePowerErrors[0]?.message}
              </div>
            )}

            <div className={styles.row3}>
              <label className={styles.colorField}>
                <span>Badge</span>
                <input
                  type="color"
                  className={styles.colorInput}
                  value={activeStyle.color}
                  onChange={(e) =>
                    onCommitDraft(
                      (prev) => ({
                        ...prev,
                        style: {
                          ...prev.style,
                          powers: {
                            ...prev.style.powers,
                            [activePower.id]: {
                              ...activeStyle,
                              color: e.target.value,
                            },
                          },
                        },
                      }),
                      { coalesceKey: `power-${activePower.id}-color` },
                    )
                  }
                />
              </label>
              <label className={styles.colorField}>
                <span>Fill</span>
                <input
                  type="color"
                  className={styles.colorInput}
                  value={activeStyle.fillColor}
                  onChange={(e) =>
                    onCommitDraft(
                      (prev) => ({
                        ...prev,
                        style: {
                          ...prev.style,
                          powers: {
                            ...prev.style.powers,
                            [activePower.id]: {
                              ...activeStyle,
                              fillColor: e.target.value,
                            },
                          },
                        },
                      }),
                      { coalesceKey: `power-${activePower.id}-fill` },
                    )
                  }
                />
              </label>
              <label className={styles.colorField}>
                <span>Border</span>
                <input
                  type="color"
                  className={styles.colorInput}
                  value={activeStyle.borderColor}
                  onChange={(e) =>
                    onCommitDraft(
                      (prev) => ({
                        ...prev,
                        style: {
                          ...prev.style,
                          powers: {
                            ...prev.style.powers,
                            [activePower.id]: {
                              ...activeStyle,
                              borderColor: e.target.value,
                            },
                          },
                        },
                      }),
                      { coalesceKey: `power-${activePower.id}-border` },
                    )
                  }
                />
              </label>
            </div>
          </div>

          <FlagDesignerCard
            key={activePower.id}
            powerId={activePower.id}
            primaryColor={activeStyle.color}
            onUploadFlagFile={onUploadArtFile}
            uploadsEnabled={uploadsEnabled}
            onFlagAssigned={(ref) =>
              onCommitDraft((prev) => ({
                ...prev,
                style: {
                  ...prev.style,
                  powers: {
                    ...prev.style.powers,
                    [activePower.id]: {
                      ...prev.style.powers[activePower.id],
                      flag: ref,
                    },
                  },
                },
              }))
            }
          />

          <StartingUnitsCard
            draft={draft}
            activePower={activePower}
            onCommitDraft={onCommitDraft}
          />
        </>
      )}
    </div>
  );
}
