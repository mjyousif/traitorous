import type React from 'react';
import type { OrderPendingState } from '../../hooks/useMatchActions';
import type { SpectatorControls } from '../../hooks/useSpectate';
import type {
  GameParticipant,
  Order,
  Power,
  ProvinceInfo,
  SimulationResult,
  TurnRecord,
  Unit,
  UnitMoveOptions,
  ValidationIssue,
} from '../../types/diplomacy';
import type { UnitLoss } from '../../types/unitLoss';
import type { CameraPosition, UiSpacing } from '../../utils/displayPrefs';
import type { HistoryActionType } from '../../utils/historyHelpers';
import type { SheetSnap } from '../../utils/sheetHelpers';
import type { BoardUnitMark } from '../../utils/themePieces';
import type { DirectEditMapHandlers } from '../GameMap';
import type { AdminParticipantsSettings } from './AdminParticipantsSidebar';
import type { AdminTurnClockSettings } from './AdminTurnClockSidebar';
import type { DrawSectionProps } from './DrawSection';
import type { HistoryHighlightFocus } from './HistoryTurnPanel';
import type { SuggestionDraftSidebarData } from './SuggestionDraftSidebar';

export interface MacroSidebarProps {
  provinces: Record<string, ProvinceInfo>;
  units: Unit[];
  orders: Record<string, Order>;
  ownership: Record<string, Power>;
  activePower: Power;
  finalizedPowers: Power[];
  sandboxMode: boolean;
  selectedUnitId: string | null;
  hoveredUnitId: string | null;
  issues: ValidationIssue[];
  simulationResult: SimulationResult | null;
  showSimulationOverlay: boolean;
  phase?: string;
  season?: string;
  /** With the season and phase, says whether this is the first turn, which offers openings. */
  year?: number;
  builds?: Record<Power, { count: number; homes: string[] }> | null;
  retreats?: Record<Power, Record<string, string[]>> | null;
  unitOptions?: Record<string, UnitMoveOptions> | null;
  /** What the last turn took from each power without its say (`GameState.unit_losses`). */
  unitLosses?: UnitLoss[];
  isMultiplayer?: boolean;
  gameOver?: boolean;
  onOpenAdminTools?: () => void;
  adminOverrideActive?: boolean;
  onSelectPower?: (power: Power) => void;
  onToggleSandboxMode?: () => void;
  togglingSandbox?: boolean;
  onSelectUnit: (unitId: string | null) => void;
  onHoverUnit: (unitId: string | null) => void;
  onHighlightProvinces: (provinces: string[]) => void;
  onUpdateOrder: (order: Order) => void;
  onClearAllOrders: () => void;
  onClearForeignPreMoves?: () => void;
  onFinalizeClick: () => void;
  onUnfinalizeClick: () => void;
  onSimulatePreMoves?: () => void;
  onAdjudicateTurn: () => void;
  /** In-flight flags for Clear All, Finalize/Unfinalize, and Resolve Phase. */
  orderPending?: OrderPendingState;
  onLoadScenario?: (scenarioId: string) => void;
  onSaveSandboxClick?: () => void;
  surrenderedPowers?: Power[];
  participants?: Record<string, GameParticipant>;
  // Collapsible Props
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  /** Desktop zoom controls position; when 'top-right', the collapse toggle lives in MapCameraBar. */
  cameraPosition?: CameraPosition;
  /**
   * 'panel' is the desktop sidebar. 'sheet' is the phone's pull-up order sheet, which shows the
   * power, Clear All and Finalize at its peek and the unit cards when pulled up.
   */
  variant?: 'panel' | 'sheet';
  sheetSnap?: SheetSnap;
  onSheetSnapChange?: (snap: SheetSnap) => void;
  /** Set when inspecting a resolved past turn record; replaces live controls with the turn log. */
  historyTurn?: TurnRecord | null;
  /** Selected nation filters for the past turn log. Empty shows all nations. */
  historyPowers?: readonly Power[];
  /** Selected movement action filters for a past Movement turn. Empty shows all actions. */
  historyActions?: readonly HistoryActionType[];
  /** Unit icon display setting so the history log matches the map's pieces. */
  unitMark?: BoardUnitMark;
  /** UI spacing preference from Display Settings ('compact' | 'normal'). Order cards are compact only when it is 'compact'. */
  uiSpacing?: UiSpacing;
  onToggleUiSpacing?: () => void;
  selectedHistoryOrderId?: string | null;
  onSelectHistoryPowers?: (powers: Power[]) => void;
  onSelectHistoryActions?: (actions: HistoryActionType[]) => void;
  onHoverHistoryOrder?: (focus: HistoryHighlightFocus | null) => void;
  onTogglePinHistoryOrder?: (focus: HistoryHighlightFocus) => void;
  /**
   * Set while the map shows a past turn or move suggestion. For move suggestions (no
   * `historyTurn`), the live orders stay dimmed and inert under a bar back to live.
   */
  historyLabel?: string | null;
  /** True when the viewed history entry is an admin board edit. */
  historyIsAdmin?: boolean;
  onReturnToLive?: () => void;
  onRewindToTurn?: () => void;
  rewindingTurn?: boolean;
  onResetSandbox?: () => void;
  resettingSandbox?: boolean;
  /** Repurposes the right sidebar into the Edit Board Inspector. */
  directEditActive?: boolean;
  directEdit?: DirectEditMapHandlers;
  /** Repurposes the right sidebar into the Turn and Clock Settings panel. */
  turnClockSettings?: AdminTurnClockSettings;
  /** Repurposes the right sidebar into the Player Management panel. */
  playerManagementSettings?: AdminParticipantsSettings;
  /** Repurposes the right sidebar into the Press suggestion draft panel while writing one. */
  suggestionDraft?: SuggestionDraftSidebarData;
  /** Phone sheet only: opens the full-width Press sheet from the peek bar. */
  onOpenPress?: () => void;
  /** Ref for the phone Press button so closing the Press sheet restores focus to it. */
  pressToggleRef?: React.Ref<HTMLButtonElement>;
  /** Watching without a seat: the units of `activePower` are listed with nothing to order. */
  spectator?: SpectatorControls;
  /** Draws in a live multiplayer match (`useDrawPanel`). Left out, there is no draw control. */
  draw?: DrawSectionProps;
  /** Controlled open state for the Draw right-sidebar view (e.g. opened from PressDrawCard). */
  drawOpen?: boolean;
  onDrawOpenChange?: (open: boolean) => void;
}
