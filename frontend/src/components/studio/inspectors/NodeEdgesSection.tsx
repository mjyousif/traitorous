import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import { edgeMatchesPair } from '../../../utils/studio/planarGraph';
import type {
  StudioDraft,
  StudioEdgeMode,
} from '../../../utils/studio/studioTypes';
import { IconButton } from '../../ui/IconButton';
import {
  IconSelectDropdown,
  type IconSelectOption,
} from '../../ui/IconSelectDropdown';
import styles from './StudioInspector.module.css';

const EDGE_MODE_OPTIONS: IconSelectOption<StudioEdgeMode>[] = [
  { value: 'army', label: 'Army' },
  { value: 'fleet', label: 'Fleet' },
  { value: 'both', label: 'Both' },
  { value: 'border', label: 'Border' },
];

const BORDER_ONLY_OPTIONS: IconSelectOption<StudioEdgeMode>[] = [
  { value: 'border', label: 'Border' },
];

export interface NodeEdgesSectionProps {
  draft: StudioDraft;
  provinceId: string;
  onConnectEdge: (fromId: string, toId: string) => void;
  onCommitDraft: (
    updater: (prev: StudioDraft) => StudioDraft,
    options?: { recordUndo?: boolean; syncEdges?: boolean },
  ) => void;
}

export function NodeEdgesSection({
  draft,
  provinceId,
  onCommitDraft,
}: NodeEdgesSectionProps) {
  const [adding, setAdding] = useState(false);
  const [connectTarget, setConnectTarget] = useState('');
  const [connectMode, setConnectMode] = useState<StudioEdgeMode>('army');
  const prov = draft.nodes.provinces[provinceId];
  const connectedEdges = draft.edges.filter(
    (e) => e.from === provinceId || e.to === provinceId,
  );
  const otherProvinces = Object.keys(draft.nodes.provinces)
    .filter(
      (id) =>
        id !== provinceId &&
        !draft.edges.some((e) => edgeMatchesPair(e, provinceId, id)),
    )
    .sort();

  const isImpassable = prov?.type === 'IMPASSABLE';
  const targetProv = connectTarget
    ? draft.nodes.provinces[connectTarget]
    : undefined;
  const addLockedBorder = isImpassable || targetProv?.type === 'IMPASSABLE';

  const commitNewEdge = (targetId: string, selectedMode: StudioEdgeMode) => {
    if (!targetId) return;
    if (draft.edges.some((e) => edgeMatchesPair(e, provinceId, targetId))) {
      return;
    }
    const target = draft.nodes.provinces[targetId];
    const locked = isImpassable || target?.type === 'IMPASSABLE';
    const [a, b] =
      provinceId < targetId ? [provinceId, targetId] : [targetId, provinceId];
    const mode: StudioEdgeMode = locked ? 'border' : selectedMode;
    onCommitDraft(
      (prev) => ({
        ...prev,
        edges: [...prev.edges, { id: `e_${a}_${b}`, from: a, to: b, mode }],
      }),
      { syncEdges: true },
    );
    setConnectTarget('');
    setAdding(false);
  };

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        paddingTop: '2px',
      }}
    >
      <div className={styles.edgesHeaderRow}>
        <h4 className={styles.edgesSubhead}>
          Adjacency Edges ({connectedEdges.length})
        </h4>
        <IconButton
          tone="neutral"
          size="xs"
          aria-label="Add adjacency edge"
          title={
            otherProvinces.length === 0
              ? 'No other provinces to connect'
              : 'Add edge'
          }
          disabled={otherProvinces.length === 0 || adding}
          onClick={() => {
            setConnectTarget('');
            setConnectMode(isImpassable ? 'border' : 'army');
            setAdding(true);
          }}
        >
          <Plus size={13} aria-hidden="true" />
        </IconButton>
      </div>

      {isImpassable && (
        <p className={styles.mutedHint}>
          Edges on impassable provinces shape borders only and do not allow unit
          movement.
        </p>
      )}

      {(adding || connectedEdges.length > 0) && (
        <table className={styles.edgesTable}>
          <tbody>
            {adding && (
              <tr>
                <td className={styles.edgesTableNameCell}>
                  <IconSelectDropdown
                    value={connectTarget || null}
                    placeholder="Select…"
                    ariaLabel="Connect province"
                    options={otherProvinces.map((pid) => ({
                      value: pid,
                      label: `${draft.nodes.provinces[pid].name} (${pid})`,
                    }))}
                    onChange={(val) => {
                      if (val) commitNewEdge(val, connectMode);
                    }}
                  />
                </td>
                <td className={styles.edgesTableModeCell}>
                  <IconSelectDropdown<StudioEdgeMode>
                    value={addLockedBorder ? 'border' : connectMode}
                    ariaLabel="New edge mode"
                    disabled={addLockedBorder}
                    options={
                      addLockedBorder ? BORDER_ONLY_OPTIONS : EDGE_MODE_OPTIONS
                    }
                    onChange={(val) => {
                      if (val) setConnectMode(val);
                    }}
                  />
                </td>
                <td className={styles.edgesTableActionCell}>
                  <div className={styles.edgesTableActions}>
                    <IconButton
                      size="xs"
                      tone="neutral"
                      emphasis="ghost"
                      aria-label="Cancel new edge"
                      title="Cancel"
                      onClick={() => {
                        setAdding(false);
                        setConnectTarget('');
                      }}
                    >
                      <X size={13} aria-hidden="true" />
                    </IconButton>
                  </div>
                </td>
              </tr>
            )}

            {connectedEdges.map((edge) => {
              const peer = edge.from === provinceId ? edge.to : edge.from;
              const peerProv = draft.nodes.provinces[peer];
              const peerImpassable = peerProv?.type === 'IMPASSABLE';
              const lockedBorderOnly = isImpassable || peerImpassable;
              const label = peerProv?.name ? `${peerProv.name} (${peer})` : peer;
              return (
                <tr key={edge.id}>
                  <td className={styles.edgesTableNameCell} title={label}>
                    {label}
                  </td>
                  <td className={styles.edgesTableModeCell}>
                    <IconSelectDropdown<StudioEdgeMode>
                      value={lockedBorderOnly ? 'border' : edge.mode}
                      ariaLabel={`Edge mode ${edge.id}`}
                      disabled={lockedBorderOnly}
                      options={
                        lockedBorderOnly
                          ? BORDER_ONLY_OPTIONS
                          : EDGE_MODE_OPTIONS
                      }
                      onChange={(mode) => {
                        if (!mode) return;
                        onCommitDraft(
                          (prev) => ({
                            ...prev,
                            edges: prev.edges.map((item) =>
                              item.id === edge.id ? { ...item, mode } : item,
                            ),
                          }),
                          { syncEdges: true },
                        );
                      }}
                    />
                  </td>
                  <td className={styles.edgesTableActionCell}>
                    <div className={styles.edgesTableActions}>
                      <IconButton
                        size="xs"
                        tone="neutral"
                        emphasis="ghost"
                        aria-label={`Delete edge ${edge.id}`}
                        title={`Remove edge ${edge.id}`}
                        onClick={() =>
                          onCommitDraft(
                            (prev) => ({
                              ...prev,
                              edges: prev.edges.filter((x) => x.id !== edge.id),
                            }),
                            { syncEdges: true },
                          )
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
    </div>
  );
}
