import { useId, useMemo } from 'react';
import { useMatchRules } from '../../../hooks/useMatchRules';
import { useMapPack } from '../../../map/mapPackStore';
import type {
  Power,
  ProvinceInfo,
  Unit,
  UnitMoveOptions,
  ValidationIssue,
} from '../../../types/diplomacy';
import { canPlaceUnitTypeInProvince } from '../../../utils/adminHelpers';
import { displayedOwner } from '../../../utils/displayedOwner';
import type { LandOwners } from '../hooks/useLandOwners';
import type { MapInteractionMode } from '../hooks/useMapInteraction';
import { PowerHatchPatternDefs } from './PowerHatchPatternDefs';
import { ProvincePolygon } from './ProvincePolygon';
import styles from './ProvincesLayer.module.css';
import { getModeTargetHighlights } from './targetHighlight';

interface ProvincesLayerProps {
  provinces: Record<string, ProvinceInfo>;
  ownership: Record<string, Power>;
  /** The owners the board's picture shows (`useLandPaint`); null when it paints none. */
  paintedOwners?: LandOwners | null;
  /** The land keeps the look it has until its new picture is up (`useLandPaint`). */
  awaitsPicture?: boolean;
  /** Plain tints that stood in for a late picture fade out as it comes in. */
  tintsLeave?: boolean;
  isAdjustmentPhase: boolean;
  directEditActive?: boolean;
  relocatingUnit?: Unit | null;
  /** Home centers with a build slot drawn this winter. */
  buildHomes: Record<string, Power>;
  selectedUnit: Unit | null;
  selectedUnitOptions?: UnitMoveOptions | null;
  selectedBuildProv: string | null;
  /** Where the selected unit can go, with the coasts a fleet can land on. */
  reachableMap: Record<string, string[]>;
  interactionMode: MapInteractionMode;
  units?: Unit[];
  /** A Hold is the unit's chosen order, so no convoy destination is lit. */
  holdActive?: boolean;
  pendingAuxOrigin?: string | null;
  hoveredProv: string | null;
  highlightedProvinces: string[];
  issuesByProvince: Record<string, ValidationIssue[]>;
  territoryPatternByProv?: Record<string, string>;
  onClickProvince: (provId: string, explicitCoast?: string | null) => void;
  onHoverProvince: (provId: string | null) => void;
}

/** Every province as a clickable polygon, lit where the selected unit can go or target. */
export function ProvincesLayer({
  provinces,
  ownership,
  paintedOwners = null,
  awaitsPicture = false,
  tintsLeave = false,
  isAdjustmentPhase,
  directEditActive = false,
  relocatingUnit = null,
  buildHomes,
  selectedUnit,
  selectedUnitOptions = null,
  selectedBuildProv,
  reachableMap,
  interactionMode,
  units = [],
  holdActive = false,
  pendingAuxOrigin = null,
  hoveredProv,
  highlightedProvinces,
  issuesByProvince,
  territoryPatternByProv,
  onClickProvince,
  onHoverProvince,
}: ProvincesLayerProps) {
  const modeTargets = useMemo(
    () =>
      directEditActive
        ? {
            green: new Set<string>(),
            blue: new Set<string>(),
            outline: new Set<string>(),
          }
        : getModeTargetHighlights({
            interactionMode,
            selectedUnit,
            selectedUnitOptions,
            pendingAuxOrigin,
            reachableMap,
            provinces,
            units,
            holdActive,
          }),
    [
      directEditActive,
      interactionMode,
      selectedUnit,
      selectedUnitOptions,
      pendingAuxOrigin,
      reachableMap,
      provinces,
      units,
      holdActive,
    ],
  );

  const { allProvinceGeometries, art, impassableShapes, manifest, style } =
    useMapPack();
  const seaClipMaskId = useId();
  const useNativeBorders = style.theme.renderNativeBorders ?? !art.foreground;
  // The look's background already shows the sea, and land nobody holds, as they are.
  const landIsPainted = Boolean(style.theme.landPaint && art.background);
  const hasOwnershipData = Object.keys(ownership).length > 0;
  const { inactive } = useMatchRules();

  const renderProvince = (geom: (typeof allProvinceGeometries)[number]) => {
    const pInfo = provinces[geom.id];
    if (!pInfo || pInfo.type === 'IMPASSABLE') return null;

    const isSea = pInfo.type === 'SEA';
    const owner = displayedOwner(
      geom.id,
      pInfo,
      ownership,
      hasOwnershipData,
      inactive,
    );
    const isBuildableHome = Boolean(
      !directEditActive && isAdjustmentPhase && buildHomes[geom.id],
    );
    const isDirectMove = Boolean(
      !directEditActive &&
        selectedUnit &&
        reachableMap[geom.id] &&
        interactionMode === 'MOVE',
    );
    const isGreen = modeTargets.green.has(geom.id) || isBuildableHome;
    const isBlue = !isGreen && modeTargets.blue.has(geom.id);
    const isOutline = !isGreen && !isBlue && modeTargets.outline.has(geom.id);
    const isReachable = isGreen || isBlue || isOutline;
    const reachableColor: 'green' | 'blue' | 'outline' = isOutline
      ? 'outline'
      : isBlue
        ? 'blue'
        : 'green';
    const allowedCoastsStr = isDirectMove
      ? (reachableMap[geom.id] || []).join(',')
      : '';
    const showFleetCoasts = Boolean(
      isDirectMove && selectedUnit?.unit_type === 'F',
    );
    const isHovered = hoveredProv === geom.id;
    const isHighlighted =
      highlightedProvinces.includes(geom.id) || selectedBuildProv === geom.id;
    const hasWarning = Boolean(issuesByProvince[geom.id]?.length);
    const movingUnit = directEditActive
      ? relocatingUnit
      : interactionMode === 'MOVE'
        ? selectedUnit
        : null;
    const isMoveIncompatible = movingUnit
      ? !canPlaceUnitTypeInProvince(movingUnit.unit_type, pInfo.type) ||
        Boolean(
          directEditActive &&
            units.some((u) => !u.is_dislodged && u.province === geom.id),
        )
      : false;
    const isMoveCompatible = Boolean(
      directEditActive && relocatingUnit && !isMoveIncompatible,
    );
    const suppressIncompatibleHover = Boolean(
      directEditActive && relocatingUnit && isMoveIncompatible,
    );

    return (
      <ProvincePolygon
        key={geom.id}
        geom={geom}
        isSea={isSea}
        owner={owner}
        isPainted={
          landIsPainted &&
          (isSea ||
            awaitsPicture ||
            (paintedOwners?.[geom.id] ?? null) === owner)
        }
        isReachable={isReachable}
        reachableColor={reachableColor}
        allowedCoastsStr={allowedCoastsStr}
        showFleetCoasts={showFleetCoasts}
        isHovered={isHovered && !suppressIncompatibleHover}
        isHighlighted={isHighlighted}
        hasWarning={hasWarning}
        isMoveIncompatible={isMoveIncompatible}
        isMoveCompatible={isMoveCompatible}
        changePatternId={territoryPatternByProv?.[geom.id]}
        useNativeBorders={useNativeBorders}
        onClickProvince={onClickProvince}
        onHoverProvince={onHoverProvince}
      />
    );
  };

  const seaGeometries = allProvinceGeometries.filter(
    (g) => provinces[g.id]?.type === 'SEA',
  );
  const landGeometries = allProvinceGeometries.filter((g) => {
    const t = provinces[g.id]?.type;
    return Boolean(t && t !== 'SEA' && t !== 'IMPASSABLE');
  });
  const maskLandGeometries = allProvinceGeometries.filter((g) => {
    const t = provinces[g.id]?.type;
    return Boolean(t && t !== 'SEA');
  });
  const vb = manifest.viewBox;

  return (
    <g
      className={styles.interactiveProvincesLayer}
      data-tints={tintsLeave ? 'leaving' : undefined}
    >
      <defs>
        <mask id={seaClipMaskId}>
          <rect
            x={vb.x}
            y={vb.y}
            width={vb.width}
            height={vb.height}
            fill="#fff"
          />
          {maskLandGeometries.map((g) => (
            <path key={g.id} d={g.path} fill="#000" />
          ))}
          {impassableShapes.map((s) =>
            s.kind === 'polygon' ? (
              <polygon
                key={s.id}
                points={s.geometry}
                transform={s.transform}
                fill="#000"
              />
            ) : (
              <path
                key={s.id}
                d={s.geometry}
                transform={s.transform}
                fill="#000"
              />
            ),
          )}
        </mask>
      </defs>
      <PowerHatchPatternDefs />
      <g mask={`url(#${seaClipMaskId})`}>{seaGeometries.map(renderProvince)}</g>
      {landGeometries.map(renderProvince)}
    </g>
  );
}
