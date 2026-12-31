import { useEffect, useMemo, useRef, useState } from 'react';
import {
  getActiveMapId,
  findLoadedMapPack,
  setLoadedMapPack,
} from '../../map/mapPackStore';
import type { Power, ProvinceInfo, Unit } from '../../types/diplomacy';
import type { LoadedMapPack } from '../../types/mapPack';
import { countryColors } from '../../utils/countryTones';
import type {
  CameraPosition,
  ScrollAction,
  UnitMark,
} from '../../utils/displayPrefs';
import type { StudioMapPalette } from '../../utils/studio/studioMapPalette';
import type { StudioDraft } from '../../utils/studio/studioTypes';
import { GameMap } from '../GameMap';
import { polygonsToPath } from './StudioReferenceLayers';

export interface StudioLivePreviewProps {
  draft: StudioDraft;
  liveMapPack: LoadedMapPack;
  palette: StudioMapPalette;
  compact: boolean;
  cameraPosition: CameraPosition;
  scrollAction: ScrollAction;
  unitMark?: UnitMark;
  rightSidebarCollapsed: boolean;
  onToggleRightSidebar: () => void;
}

const NOOP = () => {};

/**
 * Renders the exact in-game `GameMap` renderer against a read-only snapshot
 * of the current Studio draft and Display Settings map look palette so
 * authors can verify washes, borders, pins, labels, and unit pieces live.
 */
export function StudioLivePreview({
  draft,
  liveMapPack,
  palette,
  compact,
  cameraPosition,
  scrollAction,
  unitMark = 'icons',
  rightSidebarCollapsed,
  onToggleRightSidebar,
}: StudioLivePreviewProps) {
  const [readyId, setReadyId] = useState<string | null>(null);
  const prevPackRef = useRef<LoadedMapPack | null>(null);

  const previewPack = useMemo<LoadedMapPack>(() => {
    const nextPowerMeta: LoadedMapPack['powerMeta'] = {
      ...liveMapPack.powerMeta,
    };
    for (const pwr of draft.nodes.powers) {
      const rawColor =
        draft.style.powers[pwr.id]?.color ??
        liveMapPack.powerMeta[pwr.id]?.fillColor ??
        '#64748b';
      const toned = countryColors(rawColor, palette.countryTones);
      const existing = liveMapPack.powerMeta[pwr.id];
      nextPowerMeta[pwr.id] = {
        ...existing,
        id: pwr.id,
        name: pwr.name,
        shortName: pwr.shortName,
        adjective: pwr.adjective,
        ...toned,
      };
    }

    const vb = draft.manifest.viewBox;
    const landD = draft.lockedSilhouette
      ? polygonsToPath(draft.lockedSilhouette.landPolygons)
      : '';
    const hasRealBg = Boolean(liveMapPack.art.background);
    const syntheticBg =
      !hasRealBg && landD
        ? {
            kind: 'svg' as const,
            svg: `<rect x="${vb.x}" y="${vb.y}" width="${vb.width}" height="${vb.height}" fill="${palette.ocean}"/><path d="${landD}" fill="${palette.land}" fill-rule="evenodd"/>`,
          }
        : liveMapPack.art.background;

    return {
      ...liveMapPack,
      manifest: {
        ...liveMapPack.manifest,
        id: `__studio_preview_${draft.manifest.id}`,
      },
      art: {
        ...liveMapPack.art,
        background: syntheticBg,
      },
      style: {
        ...liveMapPack.style,
        theme: {
          ...liveMapPack.style.theme,
          parchment: palette.land,
          neutralFill: palette.neutralFill,
          seaFill: palette.seaFill,
          seaBackdrop: palette.ocean,
          voidFill: palette.ocean,
          defaultFillOpacity: palette.defaultFillOpacity,
          borderColor: palette.border,
          countryTones: palette.countryTones ?? undefined,
          territoryWash: palette.territoryWash ?? undefined,
        },
      },
      powerMeta: nextPowerMeta,
    };
  }, [draft, liveMapPack, palette]);

  // Swap the active map pack store while preview is mounted and restore on exit.
  useEffect(() => {
    if (!prevPackRef.current) {
      prevPackRef.current = findLoadedMapPack(getActiveMapId());
    }
    setLoadedMapPack(previewPack);
    setReadyId(previewPack.manifest.id);
    return () => {
      if (prevPackRef.current) {
        setLoadedMapPack(prevPackRef.current);
      }
    };
  }, [previewPack]);

  const { provinces, ownership, units } = useMemo(() => {
    const provMap: Record<string, ProvinceInfo> = {};
    const ownMap: Record<string, Power> = {};
    for (const [pid, p] of Object.entries(draft.nodes.provinces)) {
      provMap[pid] = {
        id: p.id,
        name: p.name,
        type: p.type,
        is_supply_center: p.isSupplyCenter,
        coasts: p.coasts,
        home_power: p.homePower ?? null,
        army_adj: [...p.armyAdj],
        fleet_adj: { ...p.fleetAdj },
      };
      if (p.homePower) {
        ownMap[pid] = p.homePower;
      }
    }
    const unitList: Unit[] = draft.nodes.startingUnits.map((u) => ({
      id: u.id,
      power: u.power,
      unit_type: u.unitType,
      province: u.province,
      coast: u.coast ?? null,
    }));
    return { provinces: provMap, ownership: ownMap, units: unitList };
  }, [draft.nodes]);

  if (readyId !== previewPack.manifest.id) {
    return null;
  }

  return (
    <GameMap
      provinces={provinces}
      units={units}
      orders={{}}
      ownership={ownership}
      activePower={draft.nodes.powers[0]?.id ?? ''}
      sandboxMode={false}
      selectedUnitId={null}
      hoveredUnitId={null}
      highlightedProvinces={[]}
      issues={[]}
      simulationResult={null}
      showSimulationOverlay={false}
      onSelectUnit={NOOP}
      onHoverUnit={NOOP}
      onUpdateOrder={NOOP}
      onClearSimulationOverlay={NOOP}
      onAdjudicateTurn={NOOP}
      pieceStyle="compact"
      unitMark={unitMark}
      compact={compact}
      cameraPosition={cameraPosition}
      scrollAction={scrollAction}
      rightSidebarCollapsed={rightSidebarCollapsed}
      onToggleRightSidebar={onToggleRightSidebar}
      historyView
    />
  );
}
