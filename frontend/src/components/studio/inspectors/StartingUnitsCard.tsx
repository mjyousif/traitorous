import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import type { PowerIdentity } from '../../../types/mapPack';
import type { StudioDraft } from '../../../utils/studio/studioTypes';
import { IconButton } from '../../ui/IconButton';
import {
  IconSelectDropdown,
  type IconSelectOption,
} from '../../ui/IconSelectDropdown';
import styles from './StudioInspector.module.css';

export interface StartingUnitsCardProps {
  draft: StudioDraft;
  activePower: PowerIdentity;
  onCommitDraft: (
    updater: (prev: StudioDraft) => StudioDraft,
    options?: { recordUndo?: boolean; syncEdges?: boolean },
  ) => void;
}

const UNIT_TYPE_OPTIONS: IconSelectOption<'A' | 'F'>[] = [
  { value: 'A', label: 'Army' },
  { value: 'F', label: 'Fleet' },
];

export function StartingUnitsCard({
  draft,
  activePower,
  onCommitDraft,
}: StartingUnitsCardProps) {
  const [adding, setAdding] = useState(false);
  const [unitType, setUnitType] = useState<'A' | 'F'>('A');
  const [unitProv, setUnitProv] = useState('');

  const units = draft.nodes.startingUnits.filter(
    (u) => u.power === activePower.id,
  );
  const hasProvinces = Object.keys(draft.nodes.provinces).length > 0;

  const eligibleProvinces = Object.values(draft.nodes.provinces)
    .filter((p) => {
      if (p.type === 'IMPASSABLE') return false;
      if (unitType === 'A' && p.type === 'SEA') return false;
      if (unitType === 'F' && p.type === 'LAND') return false;
      return !draft.nodes.startingUnits.some((u) => u.province === p.id);
    })
    .sort((a, b) => a.id.localeCompare(b.id));

  const chosenProv = eligibleProvinces.find((p) => p.id === unitProv);

  const commitUnit = (provId: string, coast: string | null) => {
    const id = `${activePower.id.slice(0, 3)}_${unitType}_${provId}${coast ? `_${coast}` : ''}`;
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
            province: provId,
            coast,
          },
        ],
      },
    }));
    setUnitProv('');
    setAdding(false);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <div className={styles.edgesHeaderRow}>
        <h4 className={styles.edgesSubhead}>
          Starting Units ({units.length})
        </h4>
        <IconButton
          tone="neutral"
          size="xs"
          aria-label="Add starting unit"
          title={
            !hasProvinces
              ? 'Draw provinces in Step 3 first'
              : 'Add starting unit'
          }
          disabled={!hasProvinces || adding}
          onClick={() => {
            setUnitProv('');
            setAdding(true);
          }}
        >
          <Plus size={13} aria-hidden="true" />
        </IconButton>
      </div>

      {!hasProvinces && (
        <p className={styles.mutedHint}>
          Draw provinces in Step 3 to place starting units.
        </p>
      )}

      {(adding || units.length > 0) && (
        <table className={styles.edgesTable}>
          <tbody>
            {adding && (
              <tr>
                <td className={styles.edgesTableNameCell}>
                  <IconSelectDropdown
                    value={unitProv || null}
                    placeholder="Province…"
                    ariaLabel="Starting unit province"
                    options={eligibleProvinces.map((p) => ({
                      value: p.id,
                      label: `${p.name} (${p.id})`,
                    }))}
                    onChange={(pid) => {
                      if (!pid) return;
                      const target = eligibleProvinces.find(
                        (p) => p.id === pid,
                      );
                      if (
                        unitType === 'F' &&
                        target &&
                        target.coasts.length > 0
                      ) {
                        setUnitProv(pid);
                        return;
                      }
                      commitUnit(pid, null);
                    }}
                  />
                </td>
                <td className={styles.edgesTableModeCell}>
                  <IconSelectDropdown<'A' | 'F'>
                    value={unitType}
                    ariaLabel="Unit type"
                    options={UNIT_TYPE_OPTIONS}
                    onChange={(val) => {
                      if (!val) return;
                      setUnitType(val);
                      setUnitProv('');
                    }}
                  />
                </td>
                <td className={styles.edgesTableActionCell}>
                  <div className={styles.edgesTableActions}>
                    <IconButton
                      size="xs"
                      tone="neutral"
                      emphasis="ghost"
                      aria-label="Cancel starting unit"
                      title="Cancel"
                      onClick={() => {
                        setUnitProv('');
                        setAdding(false);
                      }}
                    >
                      <X size={13} aria-hidden="true" />
                    </IconButton>
                  </div>
                </td>
              </tr>
            )}

            {units.map((u) => {
              const provName = draft.nodes.provinces[u.province]?.name;
              const label = provName
                ? `${provName} (${u.province}${u.coast ? `/${u.coast}` : ''})`
                : `${u.province}${u.coast ? `/${u.coast}` : ''}`;
              return (
                <tr key={u.id}>
                  <td className={styles.edgesTableNameCell}>{label}</td>
                  <td className={styles.edgesTableModeCell}>
                    <span className={styles.mutedHint}>
                      {u.unitType === 'A' ? 'Army' : 'Fleet'}
                    </span>
                  </td>
                  <td className={styles.edgesTableActionCell}>
                    <div className={styles.edgesTableActions}>
                      <IconButton
                        size="xs"
                        tone="neutral"
                        emphasis="ghost"
                        aria-label={`Remove ${u.id}`}
                        title={`Remove ${u.id}`}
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
                        <X size={13} aria-hidden="true" />
                      </IconButton>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {adding && unitType === 'F' && chosenProv && chosenProv.coasts.length > 0 && (
        <IconSelectDropdown
          value={null}
          placeholder="Select coast…"
          ariaLabel="Unit split coast"
          options={chosenProv.coasts.map((c) => ({ value: c, label: c }))}
          onChange={(coast) => {
            if (coast) commitUnit(chosenProv.id, coast);
          }}
        />
      )}
    </div>
  );
}
