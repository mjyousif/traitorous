import type React from 'react';
import type {
  Order,
  Power,
  ProvinceInfo,
  SimulationResult,
  Unit,
  UnitMoveOptions,
  UnitType,
  ValidationIssue,
} from '../../types/diplomacy';
import type { StagedChangeEntry } from '../../utils/adminHelpers';
import type { CameraPosition, ScrollAction } from '../../utils/displayPrefs';
import type { HistoryActionType } from '../../utils/historyHelpers';
import type { BoardPieceStyle, BoardUnitMark } from '../../utils/themePieces';

export interface GameMapHandle {
  scaleZoom: (factor: number) => void;
  resetCamera: () => void;
  getZoom: () => number;
}

export interface DirectEditMapHandlers {
  inspectedProvince: string | null;
  setInspectedProvince: (prov: string | null) => void;
  relocatingUnitId: string | null;
  setRelocatingUnitId: (unitId: string | null) => void;
  stagedChanges?: StagedChangeEntry[];
  diffLines?: string[];
  committing?: boolean;
  discardChanges?: () => void;
  /** Asks for confirmation, then discards every staged (unapplied) board edit. */
  clearStagedChanges?: () => void | Promise<void>;
  onUndoStagedChange?: (changeId: string) => void;
  applyChanges?: () => void | Promise<boolean>;
  handleToggleDirectEdit?: () => void | Promise<void>;
  onStageRelocateUnit: (
    unitId: string,
    targetProv: string,
    targetCoast?: string | null,
  ) => boolean;
  onStageSpawnOrUpdateUnit: (
    province: string,
    power: Power,
    unitType: UnitType,
    coast?: string | null,
  ) => boolean;
  onStageDestroyUnit: (unitId: string) => void;
  onStageOwnership: (province: string, power: Power | null) => void;
  onStageUnitOrder: (order: Order) => void;
}

export interface GameMapProps {
  provinces: Record<string, ProvinceInfo>;
  units: Unit[];
  orders: Record<string, Order>;
  ownership: Record<string, Power>;
  activePower: Power;
  sandboxMode: boolean;
  /** A solo or saved sandbox: every power's pieces and build slots can be picked up. */
  commandAllPowers?: boolean;
  /** Optional override for live order visibility: true draws all powers, false draws only activePower. */
  showAllMoves?: boolean;
  directEditActive?: boolean;
  directEdit?: DirectEditMapHandlers;
  selectedUnitId: string | null;
  /** The selected unit was picked on the sidebar, whose card already has its controls: show no menu. */
  suppressUnitMenu?: boolean;
  hoveredUnitId: string | null;
  highlightedProvinces: string[];
  issues: ValidationIssue[];
  simulationResult: SimulationResult | null;
  showSimulationOverlay: boolean;
  phase?: string;
  season?: string;
  builds?: Record<Power, { count: number; homes: string[] }> | null;
  retreats?: Record<Power, Record<string, string[]>> | null;
  unitOptions?: Record<string, UnitMoveOptions> | null;
  onSelectUnit: (unitId: string | null) => void;
  onHoverUnit: (unitId: string | null) => void;
  onUpdateOrder: (order: Order) => void;
  onClearSimulationOverlay: () => void;
  onAdjudicateTurn: () => void;
  onZoomChange?: (zoomPercent: number) => void;
  /** This player's own display choice. It changes nothing for anyone else. */
  pieceStyle: BoardPieceStyle;
  unitMark: BoardUnitMark;
  /** Where desktop map zoom controls sit, and sidebar states for rail merging. */
  cameraPosition?: CameraPosition;
  /** What a two-finger scroll over the map does (Display Settings). */
  scrollAction?: ScrollAction;
  leftSidebarCollapsed?: boolean;
  rightSidebarCollapsed?: boolean;
  onToggleLeftSidebar?: () => void;
  onToggleRightSidebar?: () => void;
  /** Full territory names or upper-case abbreviations on the map. */
  overlay?: React.ReactNode;
  /** Phone layout: raises zoom ceiling, frames player's units, and puts zoom buttons on the map. */
  compact?: boolean;
  /** A phone sheet or drawer covers the map, so nothing on it takes focus or taps. */
  covered?: boolean;
  /** Phone only: notifies App when the docked unit bar appears/hides so the sheet lowers. */
  onDockedBarChange?: (visible: boolean) => void;
  /** Past turn from the turn selector: read-only, all powers drawn with resolution status. */
  historyView?: boolean;
  /** History only: draw only these powers' orders. Empty or omitted draws everyone's. */
  historyPowers?: readonly Power[];
  /** History only (Movement phase): draw only these action types. Empty draws all types. */
  historyActions?: readonly HistoryActionType[];
  /** A move suggestion from press is on the map in place of the player's orders. */
  suggestion?: SuggestionMapMode | null;
}

/** How the map shows a move suggestion (`hooks/useSuggestion`). Received suggestions have `editablePowers: null`. */
export interface SuggestionMapMode {
  editablePowers: Power[] | null;
  unitIds: ReadonlySet<string>;
}
