import { useState } from 'react';
import {
  edgeMatchesPair,
  findNextUnusedCoastPair,
} from '../../../utils/studio/planarGraph';
import type {
  StudioDraft,
  StudioEdgeMode,
} from '../../../utils/studio/studioTypes';
import { Button } from '../../ui/Button';
import styles from './StudioInspector.module.css';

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
  onConnectEdge,
  onCommitDraft,
}: NodeEdgesSectionProps) {
  const [connectTarget, setConnectTarget] = useState('');
  const prov = draft.nodes.provinces[provinceId];
  const connectedEdges = draft.edges
    .filter((e) => e.from === provinceId || e.to === provinceId)
    .sort((a, b) => {
      const peerA = a.from === provinceId ? a.to : a.from;
      const peerB = b.from === provinceId ? b.to : b.from;
      return peerA.localeCompare(peerB) || a.id.localeCompare(b.id);
    });
  const otherProvinces = Object.keys(draft.nodes.provinces)
    .map((id) => {
      if (id === provinceId) return null;
      const alreadyLinked = draft.edges.some((e) =>
        edgeMatchesPair(e, provinceId, id),
      );
      if (!alreadyLinked) return { id, isExtraCoast: false };
      const [a, b] = provinceId < id ? [provinceId, id] : [id, provinceId];
      const hasUnusedCoast =
        findNextUnusedCoastPair(
          draft.nodes.provinces[a],
          draft.nodes.provinces[b],
          draft.edges,
        ) !== null;
      return hasUnusedCoast ? { id, isExtraCoast: true } : null;
    })
    .filter((entry): entry is { id: string; isExtraCoast: boolean } =>
      Boolean(entry),
    )
    .sort((a, b) => a.id.localeCompare(b.id));

  const isImpassable = prov?.type === 'IMPASSABLE';

  return (
    <div className={styles.sectionCard}>
      <h3 className={styles.sectionTitle}>
        Adjacency Edges ({connectedEdges.length})
      </h3>
      {isImpassable && (
        <p className={styles.mutedHint}>
          Edges on impassable provinces shape borders only and do not allow unit
          movement.
        </p>
      )}
      {otherProvinces.length > 0 && (
        <div className={styles.row2}>
          <select
            aria-label="Connect province"
            className={styles.edgeSelect}
            value={connectTarget}
            onChange={(e) => setConnectTarget(e.target.value)}
          >
            <option value="">Connect to…</option>
            {otherProvinces.map(({ id: pid, isExtraCoast }) => (
              <option key={pid} value={pid}>
                {pid} — {draft.nodes.provinces[pid].name}
                {isExtraCoast ? ' (+ coast link)' : ''}
              </option>
            ))}
          </select>
          <Button
            size="sm"
            variant="secondary"
            disabled={!connectTarget}
            onClick={() => {
              if (connectTarget) {
                onConnectEdge(provinceId, connectTarget);
                setConnectTarget('');
              }
            }}
          >
            Add Edge
          </Button>
        </div>
      )}

      {connectedEdges.map((edge) => {
        const peer = edge.from === provinceId ? edge.to : edge.from;
        const peerProv = draft.nodes.provinces[peer];
        const peerImpassable = peerProv?.type === 'IMPASSABLE';
        const lockedBorderOnly = isImpassable || peerImpassable;
        const isFromSelf = edge.from === provinceId;
        const selfCoastField = isFromSelf ? 'fromCoast' : 'toCoast';
        const peerCoastField = isFromSelf ? 'toCoast' : 'fromCoast';
        const selfCoastVal = isFromSelf ? edge.fromCoast : edge.toCoast;
        const peerCoastVal = isFromSelf ? edge.toCoast : edge.fromCoast;
        const showCoastPickers =
          !lockedBorderOnly &&
          (edge.mode === 'fleet' || edge.mode === 'both') &&
          ((prov?.coasts.length ?? 0) > 0 ||
            (peerProv?.coasts.length ?? 0) > 0);
        const effSelfCoast =
          (prov?.coasts.length ?? 0) > 0
            ? selfCoastVal && prov.coasts.includes(selfCoastVal)
              ? selfCoastVal
              : prov.coasts[0]
            : '';
        const effPeerCoast =
          (peerProv?.coasts.length ?? 0) > 0
            ? peerCoastVal && peerProv.coasts.includes(peerCoastVal)
              ? peerCoastVal
              : peerProv.coasts[0]
            : '';
        const siblingPairs = new Set<string>();
        if (showCoastPickers) {
          for (const other of connectedEdges) {
            if (other.id === edge.id) continue;
            if (other.mode !== 'fleet' && other.mode !== 'both') continue;
            const otherPeer = other.from === provinceId ? other.to : other.from;
            if (otherPeer !== peer) continue;
            const otherSelfRaw =
              other.from === provinceId ? other.fromCoast : other.toCoast;
            const otherPeerRaw =
              other.from === provinceId ? other.toCoast : other.fromCoast;
            const oSelf =
              (prov?.coasts.length ?? 0) > 0
                ? otherSelfRaw && prov.coasts.includes(otherSelfRaw)
                  ? otherSelfRaw
                  : prov.coasts[0]
                : '';
            const oPeer =
              (peerProv?.coasts.length ?? 0) > 0
                ? otherPeerRaw && peerProv.coasts.includes(otherPeerRaw)
                  ? otherPeerRaw
                  : peerProv.coasts[0]
                : '';
            siblingPairs.add(`${oSelf}|${oPeer}`);
          }
        }
        return (
          <div key={edge.id} className={styles.edgeRow}>
            <span className={styles.edgeLabel}>
              {provinceId} ↔ {peer}
            </span>
            {showCoastPickers && (prov?.coasts.length ?? 0) > 0 && (
              <select
                aria-label={`${provinceId} coast for ${edge.id}`}
                className={styles.edgeSelect}
                value={effSelfCoast}
                onChange={(e) => {
                  const coast = e.target.value || undefined;
                  onCommitDraft(
                    (prev) => ({
                      ...prev,
                      edges: prev.edges.map((item) =>
                        item.id === edge.id
                          ? { ...item, [selfCoastField]: coast }
                          : item,
                      ),
                    }),
                    { syncEdges: true },
                  );
                }}
              >
                {prov.coasts.map((c) => (
                  <option
                    key={c}
                    value={c}
                    disabled={
                      c !== effSelfCoast &&
                      siblingPairs.has(`${c}|${effPeerCoast}`)
                    }
                  >
                    {provinceId}/{c}
                  </option>
                ))}
              </select>
            )}
            {showCoastPickers && (peerProv?.coasts.length ?? 0) > 0 && (
              <select
                aria-label={`${peer} coast for ${edge.id}`}
                className={styles.edgeSelect}
                value={effPeerCoast}
                onChange={(e) => {
                  const coast = e.target.value || undefined;
                  onCommitDraft(
                    (prev) => ({
                      ...prev,
                      edges: prev.edges.map((item) =>
                        item.id === edge.id
                          ? { ...item, [peerCoastField]: coast }
                          : item,
                      ),
                    }),
                    { syncEdges: true },
                  );
                }}
              >
                {peerProv?.coasts.map((c) => (
                  <option
                    key={c}
                    value={c}
                    disabled={
                      c !== effPeerCoast &&
                      siblingPairs.has(`${effSelfCoast}|${c}`)
                    }
                  >
                    {peer}/{c}
                  </option>
                ))}
              </select>
            )}
            <select
              aria-label={`Edge mode ${edge.id}`}
              className={styles.edgeSelect}
              value={lockedBorderOnly ? 'border' : edge.mode}
              disabled={lockedBorderOnly}
              onChange={(e) => {
                const mode = e.target.value as StudioEdgeMode;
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
            >
              {lockedBorderOnly ? (
                <option value="border">Border only</option>
              ) : (
                <>
                  <option value="army">Army</option>
                  <option value="fleet">Fleet</option>
                  <option value="both">Army + Fleet</option>
                  <option value="border">Border only</option>
                </>
              )}
            </select>
            <button
              type="button"
              className={styles.chipRemove}
              aria-label={`Delete edge ${edge.id}`}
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
              ×
            </button>
          </div>
        );
      })}
    </div>
  );
}
