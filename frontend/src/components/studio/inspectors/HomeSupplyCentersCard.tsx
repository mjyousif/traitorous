import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import type { PowerIdentity } from '../../../types/mapPack';
import { updateProvinceInDraft } from '../../../utils/studio/studioDraftMutations';
import type { StudioDraft } from '../../../utils/studio/studioTypes';
import { Button } from '../../ui/Button';
import { IconButton } from '../../ui/IconButton';
import { IconSelectDropdown } from '../../ui/IconSelectDropdown';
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
  const [adding, setAdding] = useState(false);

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

  const hasProvinces = Object.keys(draft.nodes.provinces).length > 0;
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
    setAdding(false);
  };

  const unassignHomeSc = (pid: string) => {
    onCommitDraft((prev) =>
      updateProvinceInDraft(prev, pid, { homePower: null }),
    );
  };

  return (
    <div
      style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}
      data-testid="studio-home-sc-card"
    >
      <div className={styles.edgesHeaderRow}>
        <h4 className={styles.edgesSubhead}>
          Home Supply Centers ({ownedScs.length})
        </h4>
        <IconButton
          tone="neutral"
          size="xs"
          aria-label="Add home supply center"
          title={
            candidates.length === 0
              ? 'Draw land provinces in Step 3 first'
              : 'Add home supply center'
          }
          disabled={candidates.length === 0 || adding}
          onClick={() => setAdding(true)}
        >
          <Plus size={13} aria-hidden="true" />
        </IconButton>
      </div>

      {!hasProvinces && (
        <p className={styles.mutedHint}>
          Draw provinces in Step 3 to assign home supply centers.
        </p>
      )}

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

      {(adding || ownedScs.length > 0) && (
        <table className={styles.edgesTable}>
          <tbody>
            {adding && (
              <tr>
                <td className={styles.edgesTableNameCell}>
                  <IconSelectDropdown
                    testId="studio-home-sc-select"
                    value={null}
                    placeholder="Select province…"
                    ariaLabel="Home supply center province"
                    options={candidates.map((p) => ({
                      value: p.id,
                      label: `${p.name} (${p.id})${
                        p.isSupplyCenter
                          ? p.homePower
                            ? ` · ${p.homePower}`
                            : ' · SC'
                          : ''
                      }`,
                    }))}
                    onChange={(pid) => {
                      if (pid) assignHomeSc(pid);
                    }}
                  />
                </td>
                <td className={styles.edgesTableActionCell}>
                  <div className={styles.edgesTableActions}>
                    <IconButton
                      size="xs"
                      tone="neutral"
                      emphasis="ghost"
                      aria-label="Cancel home supply center"
                      title="Cancel"
                      onClick={() => setAdding(false)}
                    >
                      <X size={13} aria-hidden="true" />
                    </IconButton>
                  </div>
                </td>
              </tr>
            )}

            {ownedScs.map((p) => (
              <tr key={p.id}>
                <td className={styles.edgesTableNameCell}>
                  {p.name} ({p.id})
                </td>
                <td className={styles.edgesTableActionCell}>
                  <div className={styles.edgesTableActions}>
                    <IconButton
                      size="xs"
                      tone="neutral"
                      emphasis="ghost"
                      aria-label={`Remove ${p.id} from ${activePower.name}`}
                      title={`Remove ${p.id}`}
                      onClick={() => unassignHomeSc(p.id)}
                    >
                      <X size={13} aria-hidden="true" />
                    </IconButton>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
