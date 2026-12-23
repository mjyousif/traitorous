import { ChevronDown, ChevronUp } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import type { Point } from '../../../types/mapPack';
import { segmentsCross } from '../../../utils/studio/planarGraph';
import {
  buildCroppedSilhouette,
  buildSilhouetteExport,
  classifyPointInLandMask,
  nextSilhouetteNodeId,
  polygonCentroid,
} from '../../../utils/studio/worldCrop/silhouetteGeometry';
import {
  type CroppedSilhouette,
  DEFAULT_BBOX,
  type GeoBBox,
  type GeoProjectionKind,
  type NaturalEarthResolution,
  type SilhouetteEdge,
  type SilhouetteNode,
  type SilhouetteNodeType,
} from '../../../utils/studio/worldCrop/types';
import { Button } from '../../ui/Button';
import {
  edgePairKey,
  type ReferenceUnderlays,
  SilhouetteAuthorCanvas,
  type SilhouetteAuthorTool,
} from './SilhouetteAuthorCanvas';
import { useNaturalEarthData } from './useNaturalEarthData';
import { WorldCropInspector } from './WorldCropInspector';
import styles from './WorldCropWorkspace.module.css';
import {
  type WorldInteractionMode,
  WorldSelectorCanvas,
} from './WorldSelectorCanvas';

export interface WorldCropHandoffPayload {
  silhouette: CroppedSilhouette;
  nodes: SilhouetteNode[];
  edges: SilhouetteEdge[];
}

export interface WorldCropWorkspaceProps {
  triggerToast: (msg: string) => void;
  onHandoffToStudio?: (payload: WorldCropHandoffPayload) => void;
}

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
 * Decoupled Natural Earth Region Cropper & Silhouette-First Map Maker prototype.
 * Never mutates the live game client or backend adjudicator.
 */
export function WorldCropWorkspace({
  triggerToast,
  onHandoffToStudio,
}: WorldCropWorkspaceProps) {
  const [phase, setPhase] = useState<'select' | 'author'>('select');
  const [interactionMode, setInteractionMode] =
    useState<WorldInteractionMode>('pan');
  const [resolution, setResolution] = useState<NaturalEarthResolution>('110m');
  const [projection, setProjection] = useState<GeoProjectionKind>('albers');
  const [bbox, setBBox] = useState<GeoBBox>(DEFAULT_BBOX);
  const [maxVertices, setMaxVertices] = useState(3600);
  const [silhouette, setSilhouette] = useState<CroppedSilhouette | null>(null);

  const [tool, setTool] = useState<SilhouetteAuthorTool>('place-node');
  const [underlays, setUnderlays] = useState<ReferenceUnderlays>({
    rivers: true,
    borders: true,
    glaciated: false,
    voronoi: false,
  });

  const [nodes, setNodes] = useState<SilhouetteNode[]>([]);
  const [edges, setEdges] = useState<SilhouetteEdge[]>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [edgeSourceId, setEdgeSourceId] = useState<string | null>(null);
  const [crossingFlashKeys, setCrossingFlashKeys] = useState<string[]>([]);
  const [mobileCollapsed, setMobileCollapsed] = useState(false);

  const data = useNaturalEarthData({
    resolution,
    loadRivers: phase === 'author' || underlays.rivers,
    loadBorders: phase === 'author' || underlays.borders,
    loadGlaciated: phase === 'author' || underlays.glaciated,
  });

  const flashCrossing = useCallback(
    (keys: string[], message: string) => {
      setCrossingFlashKeys(keys);
      triggerToast(message);
      window.setTimeout(() => setCrossingFlashKeys([]), 900);
    },
    [triggerToast],
  );

  const handleGenerateSilhouette = () => {
    if (!data.land) return;
    if (bbox.maxLon <= bbox.minLon || bbox.maxLat <= bbox.minLat) {
      triggerToast('Bounding box max values must exceed min values.');
      return;
    }
    const built = buildCroppedSilhouette({
      bbox,
      projection,
      resolution,
      landData: data.land,
      riversData: data.rivers,
      bordersData: data.borders,
      glaciatedData: data.glaciated,
      maxVertices,
    });
    setSilhouette(built);
    setNodes([]);
    setEdges([]);
    setSelectedNodeId(null);
    setEdgeSourceId(null);
    setPhase('author');
    triggerToast(
      `Generated ${built.vertexCount}-vertex coastline silhouette (${built.landPolygons.length} land polygons).`,
    );
  };

  // Re-clip reference underlays if they finished loading after generating.
  const activeSilhouette = useMemo(() => {
    if (!silhouette || !data.land) return silhouette;
    if (
      (data.rivers && silhouette.riverLines.length === 0) ||
      (data.borders && silhouette.borderLines.length === 0) ||
      (data.glaciated && silhouette.impassableHints.length === 0)
    ) {
      return buildCroppedSilhouette({
        bbox: silhouette.bbox,
        projection: silhouette.projection,
        resolution: silhouette.resolution,
        landData: data.land,
        riversData: data.rivers,
        bordersData: data.borders,
        glaciatedData: data.glaciated,
        viewBox: silhouette.viewBox,
        maxVertices,
      });
    }
    return silhouette;
  }, [
    silhouette,
    data.land,
    data.rivers,
    data.borders,
    data.glaciated,
    maxVertices,
  ]);

  const handlePlaceNode = (pt: Point) => {
    if (!activeSilhouette) return;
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

  const handleMoveNode = (id: string, pt: Point, finalize: boolean) => {
    if (!activeSilhouette) return;
    setNodes((prev) => {
      const node = prev.find((n) => n.id === id);
      if (!node) return prev;
      if (finalize) {
        const byId = new Map(prev.map((n) => [n.id, n]));
        const movedPos = { x: pt.x, y: pt.y };
        const incident = edges.filter(([a, b]) => a === id || b === id);
        for (const [a, b] of incident) {
          const otherId = a === id ? b : a;
          const other = byId.get(otherId);
          if (!other) continue;
          for (const [ea, eb] of edges) {
            if (ea === id || eb === id || ea === otherId || eb === otherId) {
              continue;
            }
            const p1 = byId.get(ea);
            const p2 = byId.get(eb);
            if (p1 && p2 && segmentsCross(movedPos, other, p1, p2)) {
              flashCrossing(
                [edgePairKey(a, b), edgePairKey(ea, eb)],
                'Move would create crossing adjacency edges.',
              );
              return prev;
            }
          }
        }
      }
      const nextType = node.manualTypeOverride
        ? node.type
        : classifyPointInLandMask(pt, activeSilhouette.landPolygons);
      return prev.map((n) =>
        n.id === id
          ? {
              ...n,
              x: pt.x,
              y: pt.y,
              type: nextType,
              is_supply_center:
                nextType === 'land' ? n.is_supply_center : false,
            }
          : n,
      );
    });
  };

  const handleEdgeNodeClick = (nodeId: string) => {
    if (!edgeSourceId) {
      setEdgeSourceId(nodeId);
      setSelectedNodeId(nodeId);
      return;
    }
    if (edgeSourceId === nodeId) {
      setEdgeSourceId(null);
      return;
    }
    const key = edgePairKey(edgeSourceId, nodeId);
    if (edges.some(([a, b]) => edgePairKey(a, b) === key)) {
      triggerToast(`Edge ${edgeSourceId}–${nodeId} already exists.`);
      setEdgeSourceId(null);
      return;
    }
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const pu = byId.get(edgeSourceId);
    const pv = byId.get(nodeId);
    if (pu && pv) {
      const crossings: string[] = [];
      for (const [ea, eb] of edges) {
        if (
          ea === edgeSourceId ||
          eb === edgeSourceId ||
          ea === nodeId ||
          eb === nodeId
        ) {
          continue;
        }
        const p1 = byId.get(ea);
        const p2 = byId.get(eb);
        if (p1 && p2 && segmentsCross(pu, pv, p1, p2)) {
          crossings.push(edgePairKey(ea, eb));
        }
      }
      if (crossings.length > 0) {
        flashCrossing(
          crossings,
          `Blocked crossing edge ${edgeSourceId}–${nodeId}.`,
        );
        setEdgeSourceId(null);
        return;
      }
    }
    setEdges((prev) => [...prev, [edgeSourceId, nodeId]]);
    setEdgeSourceId(null);
    triggerToast(`Connected ${edgeSourceId}–${nodeId}.`);
  };

  const handleDeleteNode = (id: string) => {
    setNodes((prev) => prev.filter((n) => n.id !== id));
    setEdges((prev) => prev.filter(([a, b]) => a !== id && b !== id));
    if (selectedNodeId === id) setSelectedNodeId(null);
    if (edgeSourceId === id) setEdgeSourceId(null);
  };

  const handleDeleteEdge = (index: number) => {
    setEdges((prev) => prev.filter((_, i) => i !== index));
  };

  const handleUpdateNodeType = (id: string, type: SilhouetteNodeType) => {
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
    setNodes((prev) =>
      prev.map((n) =>
        n.id === id && n.type === 'land'
          ? { ...n, is_supply_center: !n.is_supply_center }
          : n,
      ),
    );
  };

  const handleRenameNode = (oldId: string, rawNext: string) => {
    const nextId = rawNext.trim();
    if (!nextId || nextId === oldId) return;
    if (nodes.some((n) => n.id === nextId)) {
      triggerToast(`Node ID '${nextId}' is already in use.`);
      return;
    }
    setNodes((prev) =>
      prev.map((n) => (n.id === oldId ? { ...n, id: nextId } : n)),
    );
    setEdges((prev) =>
      prev.map(([a, b]) => [
        a === oldId ? nextId : a,
        b === oldId ? nextId : b,
      ]),
    );
    if (selectedNodeId === oldId) setSelectedNodeId(nextId);
    if (edgeSourceId === oldId) setEdgeSourceId(nextId);
  };

  const handleAcceptImpassableHints = () => {
    if (!activeSilhouette || activeSilhouette.impassableHints.length === 0) {
      return;
    }
    const existing = [...nodes];
    let added = 0;
    for (const hint of activeSilhouette.impassableHints) {
      const c = polygonCentroid(hint.outer);
      const id = nextSilhouetteNodeId(existing);
      existing.push({
        id,
        x: Math.round(c.x),
        y: Math.round(c.y),
        type: 'impassable',
        is_supply_center: false,
        manualTypeOverride: true,
      });
      added++;
    }
    setNodes(existing);
    triggerToast(`Added ${added} impassable node(s) from glaciated hints.`);
  };

  const handleExportJson = () => {
    if (!activeSilhouette) return;
    const payload = buildSilhouetteExport(activeSilhouette, nodes, edges);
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
    const payload = buildSilhouetteExport(activeSilhouette, nodes, edges);
    void navigator.clipboard?.writeText(JSON.stringify(payload, null, 2));
    triggerToast('Copied silhouette JSON contract to clipboard.');
  };

  const selectedNode = nodes.find((n) => n.id === selectedNodeId) ?? null;

  return (
    <div className={styles.workspace} data-testid="world-crop-workspace">
      {phase === 'select' || !activeSilhouette ? (
        <WorldSelectorCanvas
          landData={data.land}
          resolution={resolution}
          loading={data.loading}
          error={data.error}
          interactionMode={interactionMode}
          bbox={bbox}
          onChangeBBox={setBBox}
        />
      ) : (
        <SilhouetteAuthorCanvas
          silhouette={activeSilhouette}
          nodes={nodes}
          edges={edges}
          tool={tool}
          selectedNodeId={selectedNodeId}
          edgeSourceId={edgeSourceId}
          crossingFlashEdgeKeys={crossingFlashKeys}
          underlays={underlays}
          onSelectNode={setSelectedNodeId}
          onPlaceNode={handlePlaceNode}
          onMoveNode={handleMoveNode}
          onEdgeNodeClick={handleEdgeNodeClick}
          onDeleteNode={handleDeleteNode}
          onDeleteEdge={handleDeleteEdge}
        />
      )}

      <aside
        className={styles.inspectorSidebar}
        data-collapsed={mobileCollapsed}
      >
        <div className={styles.inspectorHeader}>
          <span>
            {phase === 'select'
              ? 'World Region Cropper'
              : 'Silhouette Authoring'}
          </span>
          <Button
            size="sm"
            variant="ghost"
            className={styles.mobileToggle}
            onClick={() => setMobileCollapsed((v) => !v)}
          >
            {mobileCollapsed ? (
              <ChevronUp size={14} />
            ) : (
              <ChevronDown size={14} />
            )}
          </Button>
        </div>

        {!mobileCollapsed && (
          <WorldCropInspector
            phase={phase}
            interactionMode={interactionMode}
            onChangeInteractionMode={setInteractionMode}
            resolution={resolution}
            onChangeResolution={setResolution}
            projection={projection}
            onChangeProjection={setProjection}
            bbox={bbox}
            onChangeBBox={setBBox}
            maxVertices={maxVertices}
            onChangeMaxVertices={setMaxVertices}
            canGenerate={Boolean(data.land)}
            loading={data.loading}
            onGenerateSilhouette={handleGenerateSilhouette}
            silhouette={activeSilhouette}
            tool={tool}
            onChangeTool={(next) => {
              setTool(next);
              setEdgeSourceId(null);
            }}
            underlays={underlays}
            onToggleUnderlay={(key) =>
              setUnderlays((prev) => ({ ...prev, [key]: !prev[key] }))
            }
            onAcceptImpassableHints={handleAcceptImpassableHints}
            nodes={nodes}
            edges={edges}
            selectedNode={selectedNode}
            onUpdateNodeType={handleUpdateNodeType}
            onToggleSupplyCenter={handleToggleSupplyCenter}
            onRenameNode={handleRenameNode}
            onDeleteNode={handleDeleteNode}
            onBackToWorldMap={() => setPhase('select')}
            onDownloadJson={handleExportJson}
            onDownloadSvg={handleExportSvg}
            onCopyJson={handleCopyJson}
            canSendToStudio={Boolean(activeSilhouette) && nodes.length >= 2}
            onSendToStudio={
              onHandoffToStudio && activeSilhouette
                ? () =>
                    onHandoffToStudio({
                      silhouette: activeSilhouette,
                      nodes,
                      edges,
                    })
                : undefined
            }
          />
        )}
      </aside>
    </div>
  );
}
