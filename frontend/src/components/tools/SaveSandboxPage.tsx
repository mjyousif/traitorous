import { ArrowLeft, Save } from 'lucide-react';
import type React from 'react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { DEFAULT_MAP_ID, fetchMapManifests } from '../../map/mapPackLoader';
import { getPowerMeta, useMapPackById } from '../../map/mapPackStore';
import type { Power } from '../../types/diplomacy';
import type { MapManifest } from '../../types/mapPack';
import { cx } from '../../utils/cx';
import { startingBoard } from '../../utils/startingBoard';
import { LobbyPageShell } from '../lobby/LobbyPageShell';
import { MiniMap } from '../lobby/MiniMap';
import previewStyles from '../newGame/NewGamePreview.module.css';
import { Button } from '../ui/Button';
import fieldStyles from '../ui/FormField.module.css';
import { IconSelectDropdown } from '../ui/IconSelectDropdown';
import { PowerFlag } from '../ui/PowerFlag';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import { Spinner } from '../ui/Spinner';
import styles from './SaveSandboxPage.module.css';

export interface SaveSandboxPageProps {
  isOpen: boolean;
  defaultName: string;
  saving: boolean;
  isNewSandbox?: boolean;
  mapStudioEnabled?: boolean;
  hasHypotheticalMoves?: boolean;
  onSave: (
    name: string,
    includeHypothetical?: boolean,
    options?: { mapId?: string; inactivePowers?: Power[] },
  ) => void;
  onCancel: () => void;
}

/**
 * Full-page two-pane New / Save Sandbox view using `LobbyPageShell` and
 * Host Game's "At a glance" preview pane.
 */
export const SaveSandboxPage: React.FC<SaveSandboxPageProps> = ({
  isOpen,
  defaultName,
  saving,
  isNewSandbox = false,
  mapStudioEnabled = false,
  hasHypotheticalMoves = false,
  onSave,
  onCancel,
}) => {
  const formId = useId();
  const mapSelectId = useId();
  const [name, setName] = useState(defaultName);
  const [includeHypothetical, setIncludeHypothetical] = useState(true);
  const [maps, setMaps] = useState<MapManifest[]>([]);
  const [selectedMapId, setSelectedMapId] = useState(DEFAULT_MAP_ID);
  const [inactivePowers, setInactivePowers] = useState<Power[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  // Only opening the page resets it: `defaultName` follows the live match's turn, so it can change
  // while the player is typing.
  useEffect(() => {
    if (isOpen) {
      setName(defaultName);
      setIncludeHypothetical(true);
      setSelectedMapId(DEFAULT_MAP_ID);
      setInactivePowers([]);
      inputRef.current?.select();
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !isNewSandbox || !mapStudioEnabled) {
      setMaps([]);
      return;
    }
    let canceled = false;
    void fetchMapManifests()
      .then((list) => {
        if (!canceled) setMaps(list);
      })
      .catch(() => {
        // Offline or refused: the default map stays available.
      });
    return () => {
      canceled = true;
    };
  }, [isOpen, isNewSandbox, mapStudioEnabled]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !saving) {
        event.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, saving, onCancel]);

  const effectiveMapId =
    mapStudioEnabled &&
    (maps.length === 0 || maps.some((m) => m.id === selectedMapId))
      ? selectedMapId
      : DEFAULT_MAP_ID;
  const pack = useMapPackById(effectiveMapId);
  const allPowers = pack?.allPowers ?? [];
  const activeInactive = useMemo(
    () =>
      allPowers.length === 0
        ? []
        : inactivePowers.filter((p) => allPowers.includes(p)),
    [allPowers, inactivePowers],
  );
  const activeCount = allPowers.length - activeInactive.length;
  const tooFewCountries =
    isNewSandbox && allPowers.length > 0 && activeCount < 2;
  const board = useMemo(
    () => (pack ? startingBoard(pack.nodes, activeInactive, false) : null),
    [pack, activeInactive],
  );

  if (!isOpen) return null;

  const togglePower = (power: Power) => {
    setInactivePowers((prev) =>
      prev.includes(power) ? prev.filter((p) => p !== power) : [...prev, power],
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName || saving || tooFewCountries) return;
    if (isNewSandbox) {
      onSave(cleanName, true, {
        mapId: effectiveMapId,
        inactivePowers: activeInactive,
      });
    } else if (hasHypotheticalMoves) {
      onSave(cleanName, includeHypothetical);
    } else {
      onSave(cleanName);
    }
  };

  return (
    <main
      className={cx(styles.page, scrollbarStyles.thin)}
      data-testid="save-sandbox-modal"
      aria-labelledby="save-sandbox-page-title"
    >
      <LobbyPageShell
        title={isNewSandbox ? 'New Sandbox' : 'Save Sandbox'}
        headerActions={
          <div className={styles.headerActions}>
            <Button
              variant="secondary"
              data-testid="btn-cancel-save-sandbox"
              onClick={onCancel}
              disabled={saving}
            >
              <ArrowLeft size={15} aria-hidden="true" />
              <span>Cancel</span>
            </Button>
            <Button
              type="submit"
              form={formId}
              variant="primary"
              data-testid="btn-confirm-save-sandbox"
              disabled={saving || !name.trim() || tooFewCountries}
            >
              {saving ? (
                <Spinner size={14} />
              ) : (
                <Save size={14} aria-hidden="true" />
              )}
              <span>
                {saving
                  ? 'Saving...'
                  : isNewSandbox
                    ? 'Create Sandbox'
                    : 'Save Sandbox'}
              </span>
            </Button>
          </div>
        }
      >
        <div className={styles.twoPane}>
          <form id={formId} onSubmit={handleSubmit} className={styles.formPane}>
            {!isNewSandbox && (
              <p className={styles.hint}>
                Creates a separate copy on your account without affecting the
                live match.
              </p>
            )}

            <div className={fieldStyles.field}>
              <label htmlFor="save-sandbox-name-input">Sandbox Name</label>
              <input
                id="save-sandbox-name-input"
                data-testid="input-sandbox-name"
                ref={inputRef}
                type="text"
                placeholder="Sandbox name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={80}
                required
                autoFocus
                disabled={saving}
              />
            </div>

            {isNewSandbox && mapStudioEnabled && maps.length > 1 && (
              <div className={fieldStyles.field}>
                <label htmlFor={mapSelectId}>Map</label>
                <IconSelectDropdown
                  id={mapSelectId}
                  testId="sandbox-map-select"
                  ariaLabel="Map"
                  value={effectiveMapId}
                  classNames={{ trigger: styles.dropdownTrigger }}
                  options={maps.map((m) => ({
                    value: m.id,
                    label: `${m.name} (${m.startSeason} ${m.startYear})`,
                  }))}
                  onChange={(next) => {
                    if (next) {
                      setSelectedMapId(next);
                      setInactivePowers([]);
                    }
                  }}
                />
              </div>
            )}

            {isNewSandbox && (
              <div className={styles.countriesSection}>
                <h2 className={styles.sectionTitle}>Countries in play</h2>
                <p className={styles.hint}>
                  Unchecked countries start cleared of units and ownership.
                </p>

                <div className={styles.powerList}>
                  {allPowers.map((power) => {
                    const meta =
                      pack?.powerMeta[power] ??
                      getPowerMeta(power, effectiveMapId);
                    const checked = !activeInactive.includes(power);
                    return (
                      <label key={power} className={styles.powerRow}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => togglePower(power)}
                          disabled={saving}
                          data-testid={`sandbox-power-${power.toLowerCase()}`}
                        />
                        <PowerFlag
                          power={power}
                          mapId={effectiveMapId}
                          width={18}
                          height={12}
                        />
                        <span className={styles.powerName}>
                          {meta.shortName}
                        </span>
                      </label>
                    );
                  })}
                </div>

                {tooFewCountries && (
                  <p className={styles.problem} role="alert">
                    Keep at least 2 countries in play.
                  </p>
                )}
              </div>
            )}

            {!isNewSandbox && hasHypotheticalMoves && (
              <label className={styles.checkboxRow}>
                <input
                  type="checkbox"
                  data-testid="checkbox-include-hypothetical"
                  checked={includeHypothetical}
                  onChange={(e) => setIncludeHypothetical(e.target.checked)}
                  disabled={saving}
                />
                <span>Include hypothetical moves</span>
              </label>
            )}
          </form>

          <aside className={previewStyles.aside} aria-label="Sandbox preview">
            <div
              className={previewStyles.summaryCard}
              data-testid="save-sandbox-preview"
            >
              <h2 className={previewStyles.glanceTitle}>At a glance</h2>
              <div
                className={previewStyles.mapFrame}
                style={
                  pack
                    ? {
                        aspectRatio: `${pack.manifest.viewBox.width} / ${pack.manifest.viewBox.height}`,
                      }
                    : undefined
                }
              >
                <MiniMap
                  mapId={effectiveMapId}
                  board={board}
                  stripedLand
                  label="Starting board"
                />
              </div>
              <dl className={previewStyles.glance}>
                <div className={previewStyles.glanceRow}>
                  <dt>Map</dt>
                  <dd>
                    {pack
                      ? `${pack.manifest.name} · ${pack.manifest.startSeason} ${pack.manifest.startYear}`
                      : '…'}
                  </dd>
                </div>
                {isNewSandbox && (
                  <div className={previewStyles.glanceRow}>
                    <dt>Countries</dt>
                    <dd>
                      {activeCount} / {allPowers.length} in play
                    </dd>
                  </div>
                )}
                <div className={previewStyles.glanceRow}>
                  <dt>Name</dt>
                  <dd>{name.trim() || 'Untitled'}</dd>
                </div>
              </dl>
            </div>
          </aside>
        </div>
      </LobbyPageShell>
    </main>
  );
};
