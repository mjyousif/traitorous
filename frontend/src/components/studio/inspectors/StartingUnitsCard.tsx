import { useState } from 'react';
import type { PowerIdentity } from '../../../types/mapPack';
import type { StudioDraft } from '../../../utils/studio/studioTypes';
import { Button } from '../../ui/Button';
import styles from './StudioInspector.module.css';

export interface StartingUnitsCardProps {
  draft: StudioDraft;
  activePower: PowerIdentity;
  onCommitDraft: (
    updater: (prev: StudioDraft) => StudioDraft,
    options?: { recordUndo?: boolean; syncEdges?: boolean },
  ) => void;
}

export function StartingUnitsCard({
  draft,
  activePower,
  onCommitDraft,
}: StartingUnitsCardProps) {
  const [unitProv, setUnitProv] = useState('');
  const [unitType, setUnitType] = useState<'A' | 'F'>('A');
  const [unitCoast, setUnitCoast] = useState('');

  const eligibleProvinces = Object.values(draft.nodes.provinces)
    .filter((p) => {
      if (p.type === 'IMPASSABLE') return false;
      if (unitType === 'A' && p.type === 'SEA') return false;
      if (unitType === 'F' && p.type === 'LAND') return false;
      return !draft.nodes.startingUnits.some((u) => u.province === p.id);
    })
    .sort((a, b) => a.id.localeCompare(b.id));

  const chosenProv = eligibleProvinces.find((p) => p.id === unitProv);

  return (
    <div className={styles.sectionCard}>
      <h3 className={styles.sectionTitle}>
        Starting Units ({activePower.shortName})
      </h3>
      {draft.nodes.startingUnits
        .filter((u) => u.power === activePower.id)
        .map((u) => (
          <div key={u.id} className={styles.edgeRow}>
            <span className={styles.edgeLabel}>
              {u.unitType} {u.province}
              {u.coast ? `/${u.coast}` : ''}
            </span>
            <button
              type="button"
              className={styles.chipRemove}
              onClick={() =>
                onCommitDraft((prev) => ({
                  ...prev,
                  nodes: {
                    ...prev.nodes,
                    startingUnits: prev.nodes.startingUnits.filter(
                      (x) => x.id !== u.id,
                    ),
                  },
                }))
              }
            >
              ×
            </button>
          </div>
        ))}

      <div className={styles.row3}>
        <select
          aria-label="Unit type"
          className={styles.edgeSelect}
          value={unitType}
          onChange={(e) => {
            setUnitType(e.target.value as 'A' | 'F');
            setUnitProv('');
          }}
        >
          <option value="A">Army</option>
          <option value="F">Fleet</option>
        </select>
        <select
          aria-label="Starting unit province"
          className={styles.edgeSelect}
          value={unitProv}
          onChange={(e) => {
            setUnitProv(e.target.value);
            setUnitCoast('');
          }}
        >
          <option value="">Province…</option>
          {eligibleProvinces.map((p) => (
            <option key={p.id} value={p.id}>
              {p.id} ({p.name})
            </option>
          ))}
        </select>
        <Button
          size="sm"
          variant="secondary"
          disabled={
            !chosenProv ||
            (unitType === 'F' && chosenProv.coasts.length > 0 && !unitCoast)
          }
          onClick={() => {
            if (!chosenProv) return;
            const coast =
              unitType === 'F' && chosenProv.coasts.length > 0
                ? unitCoast
                : null;
            const id = `${activePower.id.slice(0, 3)}_${unitType}_${chosenProv.id}${coast ? `_${coast}` : ''}`;
            onCommitDraft((prev) => ({
              ...prev,
              nodes: {
                ...prev.nodes,
                startingUnits: [
                  ...prev.nodes.startingUnits,
                  {
                    id,
                    power: activePower.id,
                    unitType,
                    province: chosenProv.id,
                    coast,
                  },
                ],
              },
            }));
            setUnitProv('');
            setUnitCoast('');
          }}
        >
          + Unit
        </Button>
      </div>
      {unitType === 'F' && chosenProv && chosenProv.coasts.length > 0 && (
        <select
          aria-label="Unit split coast"
          className={styles.edgeSelect}
          value={unitCoast}
          onChange={(e) => setUnitCoast(e.target.value)}
        >
          <option value="">Select Coast…</option>
          {chosenProv.coasts.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
