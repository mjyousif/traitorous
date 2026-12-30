import { useCallback, useState } from 'react';
import type { Point } from '../../../types/mapPack';
import {
  buildSilhouetteExport,
  classifyPointInLandMask,
  nextSilhouetteNodeId,
  polygonCentroid,
} from '../../../utils/studio/worldCrop/silhouetteGeometry';
import type {
  CroppedSilhouette,
  SilhouetteNode,
  SilhouetteNodeType,
} from '../../../utils/studio/worldCrop/types';

const MAX_WC_HISTORY = 30;

function triggerDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/**
 * Encapsulates node authoring state, undo/redo, and export actions for the
 * World Crop silhouette workspace. Edges are derived from rendered borders
 * when continuing into Studio.
 */
export function useWorldCropAuthoring(
  activeSilhouette: CroppedSilhouette | null,
  triggerToast: (msg: string) => void,
) {
  const [nodes, setNodes] = useState<SilhouetteNode[]>([]);
  const [undoStack, setUndoStack] = useState<SilhouetteNode[][]>([]);
  const [redoStack, setRedoStack] = useState<SilhouetteNode[][]>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  const pushSnapshot = useCallback((snapNodes: SilhouetteNode[]) => {
    setUndoStack((stack) => [...stack.slice(-(MAX_WC_HISTORY - 1)), snapNodes]);
    setRedoStack([]);
  }, []);

  const undo = useCallback(() => {
    setUndoStack((stack) => {
      if (stack.length === 0) return stack;
      const prevSnap = stack[stack.length - 1];
      setRedoStack((r) => [nodes, ...r.slice(0, MAX_WC_HISTORY - 1)]);
      setNodes(prevSnap);
      return stack.slice(0, -1);
    });
  }, [nodes]);

  const redo = useCallback(() => {
    setRedoStack((stack) => {
      if (stack.length === 0) return stack;
      const [nextSnap, ...rest] = stack;
      setUndoStack((u) => [...u.slice(-(MAX_WC_HISTORY - 1)), nodes]);
      setNodes(nextSnap);
      return rest;
    });
  }, [nodes]);

  const resetAuthoring = () => {
    setNodes([]);
    setUndoStack([]);
    setRedoStack([]);
    setSelectedNodeId(null);
  };

  const replaceNodes = (nextNodes: SilhouetteNode[]) => {
    setNodes(nextNodes);
    setUndoStack([]);
    setRedoStack([]);
    setSelectedNodeId(null);
  };

  const handlePlaceNode = (pt: Point) => {
    if (!activeSilhouette) return;
    pushSnapshot(nodes);
    const classified = classifyPointInLandMask(
      pt,
      activeSilhouette.landPolygons,
    );
    const id = nextSilhouetteNodeId(nodes);
    const newNode: SilhouetteNode = {
      id,
      x: pt.x,
      y: pt.y,
      type: classified,
      is_supply_center: false,
    };
    setNodes((prev) => [...prev, newNode]);
    setSelectedNodeId(id);
    triggerToast(`Placed ${id} (${classified}).`);
  };

  const handleMoveNode = (
    id: string,
    pt: Point,
    finalize: boolean,
    origin?: Point,
  ) => {
    if (!activeSilhouette) return;
    if (finalize && origin && (origin.x !== pt.x || origin.y !== pt.y)) {
      const snapshotNodes = nodes.map((n) => {
        if (n.id !== id) return n;
        const nextType = n.manualTypeOverride
          ? n.type
          : classifyPointInLandMask(origin, activeSilhouette.landPolygons);
        return {
          ...n,
          x: origin.x,
          y: origin.y,
          type: nextType,
          is_supply_center: nextType === 'land' ? n.is_supply_center : false,
        };
      });
      pushSnapshot(snapshotNodes);
    }

    setNodes((prev) =>
      prev.map((n) => {
        if (n.id !== id) return n;
        const nextType = n.manualTypeOverride
          ? n.type
          : classifyPointInLandMask(pt, activeSilhouette.landPolygons);
        return {
          ...n,
          x: pt.x,
          y: pt.y,
          type: nextType,
          is_supply_center: nextType === 'land' ? n.is_supply_center : false,
        };
      }),
    );
  };

  const handleDeleteNode = (id: string) => {
    pushSnapshot(nodes);
    setNodes((prev) => prev.filter((n) => n.id !== id));
    if (selectedNodeId === id) setSelectedNodeId(null);
  };

  const handleUpdateNodeType = (id: string, type: SilhouetteNodeType) => {
    pushSnapshot(nodes);
    setNodes((prev) =>
      prev.map((n) =>
        n.id === id
          ? {
              ...n,
              type,
              manualTypeOverride: true,
              is_supply_center: type === 'land' ? n.is_supply_center : false,
            }
          : n,
      ),
    );
  };

  const handleToggleSupplyCenter = (id: string) => {
    pushSnapshot(nodes);
    setNodes((prev) =>
      prev.map((n) =>
        n.id === id && n.type === 'land'
          ? { ...n, is_supply_center: !n.is_supply_center }
          : n,
      ),
    );
  };

  const handleRenameNode = (oldId: string, rawNext: string) => {
    const nextId = rawNext.trim().toUpperCase();
    if (!nextId || nextId === oldId) return;
    if (nodes.some((n) => n.id === nextId)) {
      triggerToast(`Node ID '${nextId}' is already in use.`);
      return;
    }
    pushSnapshot(nodes);
    setNodes((prev) =>
      prev.map((n) => (n.id === oldId ? { ...n, id: nextId } : n)),
    );
    if (selectedNodeId === oldId) setSelectedNodeId(nextId);
  };

  const handleAcceptImpassableHints = () => {
    if (!activeSilhouette || activeSilhouette.impassableHints.length === 0) {
      return;
    }
    const existing = [...nodes];
    let added = 0;
    for (const hint of activeSilhouette.impassableHints) {
      const c = polygonCentroid(hint.outer);
      const cx = Math.round(c.x);
      const cy = Math.round(c.y);
      const duplicate = existing.some(
        (n) => n.type === 'impassable' && Math.hypot(n.x - cx, n.y - cy) <= 12,
      );
      if (duplicate) continue;
      const id = nextSilhouetteNodeId(existing);
      existing.push({
        id,
        x: cx,
        y: cy,
        type: 'impassable',
        is_supply_center: false,
        manualTypeOverride: true,
      });
      added++;
    }
    if (added === 0) {
      triggerToast('All impassable hints are already placed.');
      return;
    }
    pushSnapshot(nodes);
    setNodes(existing);
    triggerToast(`Added ${added} impassable node(s) from barrier hints.`);
  };

  const handleExportJson = () => {
    if (!activeSilhouette) return;
    const payload = buildSilhouetteExport(activeSilhouette, nodes, []);
    triggerDownload(
      'silhouette-map.json',
      JSON.stringify(payload, null, 2),
      'application/json',
    );
    triggerToast('Downloaded silhouette-map.json.');
  };

  const handleExportSvg = () => {
    if (!activeSilhouette) return;
    triggerDownload(
      'coastline-silhouette.svg',
      activeSilhouette.svgCoastline,
      'image/svg+xml',
    );
    triggerToast('Downloaded coastline-silhouette.svg.');
  };

  const handleCopyJson = () => {
    if (!activeSilhouette) return;
    const payload = buildSilhouetteExport(activeSilhouette, nodes, []);
    void navigator.clipboard?.writeText(JSON.stringify(payload, null, 2));
    triggerToast('Copied silhouette JSON contract to clipboard.');
  };

  return {
    nodes,
    canUndo: undoStack.length > 0,
    canRedo: redoStack.length > 0,
    undo,
    redo,
    selectedNodeId,
    setSelectedNodeId,
    resetAuthoring,
    replaceNodes,
    handlePlaceNode,
    handleMoveNode,
    handleDeleteNode,
    handleUpdateNodeType,
    handleToggleSupplyCenter,
    handleRenameNode,
    handleAcceptImpassableHints,
    handleExportJson,
    handleExportSvg,
    handleCopyJson,
  };
}
