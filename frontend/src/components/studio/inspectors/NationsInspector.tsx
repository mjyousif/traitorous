import { Flag, Plus, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import type { FlagDesign, LoadedMapPack } from '../../../types/mapPack';
import { cx } from '../../../utils/cx';
import { makePowerId } from '../../../utils/studio/mapNaming';
import type {
  MapValidationReport,
  StudioDraft,
} from '../../../utils/studio/studioTypes';
import historyStyles from '../../macro/HistoryTurnPanel.module.css';
import adminStyles from '../../map/hud/AdminTileInspector.module.css';
import floatingStyles from '../../map/hud/FloatingMenu.module.css';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { CollapsibleSection } from '../../ui/CollapsibleSection';
import fieldStyles from '../../ui/FormField.module.css';
import { IconButton } from '../../ui/IconButton';
import scrollbarStyles from '../../ui/Scrollbars.module.css';
import { DraftFlagPreview } from './DraftFlagPreview';
import { FlagDesignerCard } from './FlagDesignerCard';
import { RulesLockBanner } from './RulesLockBanner';
import styles from './StudioInspector.module.css';

export interface NationsInspectorProps {
  draft: StudioDraft;
  liveMapPack: LoadedMapPack;
  clientReport?: MapValidationReport;
  selectedProvinceId?: string | null;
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
  rulesChanged,
  onForkVersion,
}: NationsInspectorProps) {
  const [selectedPowerId, setSelectedPowerId] = useState<string>('');
  const [creating, setCreating] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftShortId, setDraftShortId] = useState('');
  const [editId, setEditId] = useState('');
  const [draftColor, setDraftColor] = useState(PALETTE_PRESETS[0]);
  const [draftFlagDesign, setDraftFlagDesign] = useState<FlagDesign | null>(
    null,
  );

  const activePower = selectedPowerId
    ? draft.nodes.powers.find((p) => p.id === selectedPowerId)
    : undefined;
  const activeStyle = activePower
    ? draft.style.powers[activePower.id]
    : undefined;
  const activePowerErrors =
    activePower && clientReport
      ? clientReport.errors.filter((e) => e.powerId === activePower.id)
      : [];

  const openCreateCard = () => {
    const nextColor =
      PALETTE_PRESETS[draft.nodes.powers.length % PALETTE_PRESETS.length];
    setSelectedPowerId('');
    setDraftName('');
    setDraftShortId('');
    setDraftColor(nextColor);
    setDraftFlagDesign({
      pattern: 'vertical-tricolor',
      primaryColor: nextColor,
      secondaryColor: '#f8fafc',
      tertiaryColor: '#1e293b',
      emblem: 'star',
      emblemColor: '#fbbf24',
    });
    setCreating(true);
  };

  const handleCreatePower = () => {
    const cleanName = draftName.trim();
    if (!cleanName) return;
    const taken = new Set([
      ...draft.nodes.powers.map((p) => p.id),
      ...Object.keys(draft.nodes.provinces),
    ]);
    const cleanShort = draftShortId
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 3);
    const candidate =
      cleanShort.length === 3 && !taken.has(cleanShort)
        ? cleanShort
        : makePowerId(cleanName, taken);
    onCommitDraft((prev) => ({
      ...prev,
      nodes: {
        ...prev.nodes,
        powers: [
          ...prev.nodes.powers,
          {
            id: candidate,
            name: cleanName,
            shortName: cleanShort || candidate.slice(0, 3),
            adjective: cleanName,
          },
        ],
      },
      style: {
        ...prev.style,
        powers: {
          ...prev.style.powers,
          [candidate]: {
            color: draftColor,
            ...(draftFlagDesign ? { flagDesign: draftFlagDesign } : {}),
          },
        },
      },
    }));
    setCreating(false);
    setSelectedPowerId('');
    setEditId('');
  };

  const handleRenamePowerId = (oldId: string, rawNext: string) => {
    const clean = rawNext
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 3);
    if (!clean || clean === oldId) {
      setEditId(oldId);
      return;
    }
    const taken = new Set([
      ...draft.nodes.powers.map((p) => p.id),
      ...Object.keys(draft.nodes.provinces),
    ]);
    if (clean.length !== 3 || taken.has(clean)) {
      setEditId(oldId);
      return;
    }
    onCommitDraft((prev) => {
      const nextStyles = { ...prev.style.powers };
      if (nextStyles[oldId]) {
        nextStyles[clean] = nextStyles[oldId];
        delete nextStyles[oldId];
      }
      return {
        ...prev,
        nodes: {
          powers: prev.nodes.powers.map((p) =>
            p.id === oldId ? { ...p, id: clean, shortName: clean } : p,
          ),
          provinces: Object.fromEntries(
            Object.entries(prev.nodes.provinces).map(([id, prov]) => [
              id,
              prov.homePower === oldId ? { ...prov, homePower: clean } : prov,
            ]),
          ),
          startingUnits: prev.nodes.startingUnits.map((u) =>
            u.power === oldId ? { ...u, power: clean } : u,
          ),
        },
        style: { ...prev.style, powers: nextStyles },
      };
    });
    setSelectedPowerId(clean);
    setEditId(clean);
  };

  const handleRemovePower = (pid: string) => {
    if (selectedPowerId === pid) setSelectedPowerId('');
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
      className={cx(historyStyles.historyScrollPanel, scrollbarStyles.thin)}
      data-testid="studio-nations-inspector"
    >
      <RulesLockBanner
        rulesLocked={draft.meta.rulesLocked}
        rulesChanged={rulesChanged}
        onForkVersion={onForkVersion}
      />

      <CollapsibleSection
        title={`Nations (${draft.nodes.powers.length})`}
        icon={
          <span className={styles.sectionTitleIcon} aria-hidden="true">
            <Flag size={14} />
          </span>
        }
        badge={
          <IconButton
            size="xs"
            tone="neutral"
            data-testid="studio-new-nation-btn"
            aria-label="Create nation"
            title="Create nation"
            disabled={creating}
            onClick={openCreateCard}
          >
            <Plus size={13} aria-hidden="true" />
          </IconButton>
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
      >
        {creating ? (
          <div
            className={`${adminStyles.adminTileInspector} ${styles.step2Controls}`}
            data-testid="studio-create-nation-card"
          >
            <div className={adminStyles.adminInspectorCardHeader}>
              <div className={floatingStyles.floatingUnitTitle}>
                <span
                  className={floatingStyles.tacticalPowerDot}
                  style={{ backgroundColor: draftColor }}
                />
                <strong>New Nation</strong>
              </div>
              <button
                type="button"
                className={floatingStyles.floatingCloseBtn}
                aria-label="Cancel new nation"
                title="Cancel"
                onClick={() => setCreating(false)}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>

            <div className={adminStyles.adminInspectorBody}>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'minmax(0, 1fr) 78px 36px',
                  gap: '10px',
                  alignItems: 'end',
                }}
              >
                <div className={fieldStyles.field}>
                  <label htmlFor="studio-new-nation-name">Name</label>
                  <input
                    id="studio-new-nation-name"
                    placeholder="Carthage"
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && draftName.trim()) {
                        e.preventDefault();
                        handleCreatePower();
                      }
                    }}
                  />
                </div>
                <div className={fieldStyles.field}>
                  <label htmlFor="studio-new-nation-short">3-Char ID</label>
                  <input
                    id="studio-new-nation-short"
                    maxLength={3}
                    placeholder="CAR"
                    value={draftShortId}
                    onChange={(e) =>
                      setDraftShortId(
                        e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''),
                      )
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && draftName.trim()) {
                        e.preventDefault();
                        handleCreatePower();
                      }
                    }}
                  />
                </div>
                <div className={fieldStyles.field}>
                  <label htmlFor="studio-new-nation-color">Color</label>
                  <input
                    id="studio-new-nation-color"
                    type="color"
                    className={styles.colorInput}
                    style={{ width: '36px', height: '36px' }}
                    aria-label="Nation color"
                    title="Nation color"
                    value={draftColor}
                    onChange={(e) => setDraftColor(e.target.value)}
                  />
                </div>
              </div>

              <FlagDesignerCard
                key={`new-${draft.nodes.powers.length}`}
                applied={draftFlagDesign}
                primaryColor={draftColor}
                onChange={setDraftFlagDesign}
                onApply={setDraftFlagDesign}
              />

              <Button
                size="md"
                variant="secondary"
                fullWidth
                disabled={!draftName.trim()}
                style={{ marginTop: '6px' }}
                onClick={handleCreatePower}
              >
                <Plus size={14} aria-hidden="true" />
                Create Nation
              </Button>
            </div>
          </div>
        ) : activePower && activeStyle ? (
          <div
            className={`${adminStyles.adminTileInspector} ${styles.step2Controls}`}
          >
            <div className={adminStyles.adminInspectorCardHeader}>
              <div className={floatingStyles.floatingUnitTitle}>
                <span
                  className={floatingStyles.tacticalPowerDot}
                  style={{ backgroundColor: activeStyle.color }}
                />
                <strong>
                  {activePower.name} ({activePower.id})
                </strong>
              </div>
              <div
                style={{ display: 'flex', alignItems: 'center', gap: '4px' }}
              >
                <IconButton
                  size="xs"
                  tone="danger"
                  aria-label={`Delete ${activePower.name}`}
                  title={`Delete ${activePower.name}`}
                  onClick={() => handleRemovePower(activePower.id)}
                >
                  <Trash2 size={13} aria-hidden="true" />
                </IconButton>
                <button
                  type="button"
                  className={floatingStyles.floatingCloseBtn}
                  aria-label="Back to nations list"
                  title="Close"
                  onClick={() => setSelectedPowerId('')}
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className={adminStyles.adminInspectorBody}>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'minmax(0, 1fr) 78px 36px',
                  gap: '10px',
                  alignItems: 'end',
                }}
              >
                <div className={fieldStyles.field}>
                  <label>Name</label>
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
                                    adjective: e.target.value,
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
                  <label>3-Char ID</label>
                  <input
                    maxLength={3}
                    value={editId}
                    onChange={(e) =>
                      setEditId(
                        e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''),
                      )
                    }
                    onBlur={() => handleRenamePowerId(activePower.id, editId)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        e.currentTarget.blur();
                      }
                    }}
                  />
                </div>
                <div className={fieldStyles.field}>
                  <label htmlFor={`studio-nation-color-${activePower.id}`}>
                    Color
                  </label>
                  <input
                    id={`studio-nation-color-${activePower.id}`}
                    type="color"
                    className={styles.colorInput}
                    style={{ width: '36px', height: '36px' }}
                    aria-label="Nation color"
                    title="Nation color"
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

              <FlagDesignerCard
                key={activePower.id}
                applied={activeStyle.flagDesign}
                primaryColor={activeStyle.color}
                onApply={(flagDesign) =>
                  onCommitDraft((prev) => ({
                    ...prev,
                    style: {
                      ...prev.style,
                      powers: {
                        ...prev.style.powers,
                        [activePower.id]: {
                          ...prev.style.powers[activePower.id],
                          flag: undefined,
                          flagDesign,
                        },
                      },
                    },
                  }))
                }
              />
            </div>
          </div>
        ) : (
          <div className={cx(styles.sectionCardInner, styles.step2Controls)}>
            {draft.nodes.powers.length === 0 ? (
              <p className={styles.mutedHint}>
                No nations yet. Create the playable countries for this map —
                you'll be able to assign them to provinces in Step 3.
              </p>
            ) : (
              <div className={historyStyles.historyEntries}>
                {draft.nodes.powers.map((pwr) => (
                  <Card key={pwr.id} density="list">
                    <button
                      type="button"
                      className={historyStyles.historyEntryBtn}
                      onClick={() => {
                      setSelectedPowerId(pwr.id);
                      setEditId(pwr.id.slice(0, 3));
                    }}
                    >
                      <div className={historyStyles.historyEntryTop}>
                        <span className={historyStyles.historyEntryUnit}>
                          <DraftFlagPreview
                            flag={liveMapPack.flags[pwr.id]}
                            color={
                              draft.style.powers[pwr.id]?.color ?? '#64748b'
                            }
                            shortName={pwr.shortName}
                          />
                          <span>
                            {pwr.name} ({pwr.shortName || pwr.id})
                          </span>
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
