import { useState } from 'react';
import type { PowerIdentity } from '../../../types/mapPack';
import { updateProvinceInDraft } from '../../../utils/studio/studioDraftMutations';
import type { StudioDraft } from '../../../utils/studio/studioTypes';
import { Button } from '../../ui/Button';
import styles from './StudioInspector.module.css';

export interface HomeSupplyCentersCardProps {
  draft: StudioDraft;
  activePower: PowerIdentity;
  selectedProvinceId?: string | null;
  onCommitDraft: (
    updater: (prev: StudioDraft) => StudioDraft,
    options?: { recordUndo?: boolean; syncEdges?: boolean },
  ) => void;
}

function candidateRank(p: StudioDraft['nodes']['provinces'][string]): number {
  if (p.isSupplyCenter && !p.homePower) return 0;
  if (!p.isSupplyCenter) return 1;
  return 2;
}

export function HomeSupplyCentersCard({
  draft,
  activePower,
  selectedProvinceId,
  onCommitDraft,
}: HomeSupplyCentersCardProps) {
  const [pickedProv, setPickedProv] = useState('');

  const ownedScs = Object.values(draft.nodes.provinces)
    .filter((p) => p.isSupplyCenter && p.homePower === activePower.id)
    .sort((a, b) => a.id.localeCompare(b.id));

  const candidates = Object.values(draft.nodes.provinces)
    .filter(
      (p) =>
        p.type !== 'SEA' &&
        p.type !== 'IMPASSABLE' &&
        !(p.isSupplyCenter && p.homePower === activePower.id),
    )
    .sort((a, b) => {
      const rankDiff = candidateRank(a) - candidateRank(b);
      if (rankDiff !== 0) return rankDiff;
      return a.id.localeCompare(b.id);
    });

  const canAssignSelected = Boolean(
    selectedProvinceId && candidates.some((p) => p.id === selectedProvinceId),
  );

  const assignHomeSc = (pid: string) => {
    onCommitDraft((prev) => {
      const pos = prev.nodePositions[pid] ?? { x: 100, y: 100 };
      const pStyle = prev.style.provinces[pid];
      return {
        ...updateProvinceInDraft(prev, pid, {
          isSupplyCenter: true,
          homePower: activePower.id,
        }),
        style: {
          ...prev.style,
          provinces: {
            ...prev.style.provinces,
            [pid]: {
              ...(pStyle ?? { unit: [pos.x, pos.y] }),
              star: pStyle?.star ?? [pos.x - 16, pos.y - 16],
            },
          },
        },
      };
    });
  };

  const unassignHomeSc = (pid: string) => {
    onCommitDraft((prev) =>
      updateProvinceInDraft(prev, pid, { homePower: null }),
    );
  };

  return (
    <div className={styles.sectionCard} data-testid="studio-home-sc-card">
      <h3 className={styles.sectionTitle}>
        Home Supply Centers ({activePower.shortName}: {ownedScs.length})
      </h3>

      {ownedScs.map((p) => (
        <div key={p.id} className={styles.edgeRow}>
          <span className={styles.edgeLabel}>
            {p.id} &mdash; {p.name}
          </span>
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Remove ${p.id} from ${activePower.name}`}
            onClick={() => unassignHomeSc(p.id)}
          >
            &times;
          </Button>
        </div>
      ))}

      {canAssignSelected && selectedProvinceId && (
        <Button
          size="sm"
          variant="secondary"
          fullWidth
          data-testid="studio-assign-selected-home-sc"
          onClick={() => assignHomeSc(selectedProvinceId)}
        >
          Mark Selected ({selectedProvinceId}) as Home SC
        </Button>
      )}

      <div className={styles.row2}>
        <select
          aria-label="Home supply center province"
          data-testid="studio-home-sc-select"
          className={styles.selectInput}
          value={pickedProv}
          onChange={(e) => setPickedProv(e.target.value)}
        >
          <option value="">Select province...</option>
          {candidates.map((p) => (
            <option key={p.id} value={p.id}>
              {p.id} &mdash; {p.name}
              {p.isSupplyCenter
                ? p.homePower
                  ? ` (currently ${p.homePower})`
                  : ' (SC)'
                : ''}
            </option>
          ))}
        </select>
        <Button
          size="sm"
          variant="secondary"
          data-testid="studio-add-home-sc-btn"
          disabled={!pickedProv}
          onClick={() => {
            if (!pickedProv) return;
            assignHomeSc(pickedProv);
            setPickedProv('');
          }}
        >
          Add Home SC
        </Button>
      </div>
    </div>
  );
}
