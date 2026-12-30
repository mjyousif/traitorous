import type { Dispatch, SetStateAction } from 'react';
import type { OrderPendingState } from '../hooks/useMatchActions';
import type { SpectatorControls } from '../hooks/useSpectate';
import type { TurnHistory } from '../hooks/useTurnHistory';
import type {
  GameState,
  MultiplayerGameSummary,
  Order,
  PhaseTimer,
  Power,
  ProvinceInfo,
  SimulationResult,
  TurnHistoryEntry,
  TurnRecord,
} from '../types/diplomacy';
import type { DisplayPrefs } from '../utils/displayPrefs';
import type { SheetSnap } from '../utils/sheetHelpers';
import type { DirectEditMapHandlers } from './GameMap';
import type { AdminParticipantsSettings } from './macro/AdminParticipantsSidebar';
import type { AdminTurnClockSettings } from './macro/AdminTurnClockSidebar';

export interface GameWorkspaceProps {
  viewMode: 'sandbox' | 'multiplayer';
  isCompact: boolean;
  gameState: GameState;
  provinces: Record<string, ProvinceInfo>;
  activeGameSummary: MultiplayerGameSummary | null;
  playerPower: Power;
  /** The seat this player holds in a multiplayer match. */
  lockedPower: Power | null;
  /** From `useWorkspaceLayout`. */
  leftSidebarCollapsed: boolean;
  setLeftSidebarCollapsed: Dispatch<SetStateAction<boolean>>;
  rightSidebarCollapsed: boolean;
  setRightSidebarCollapsed: Dispatch<SetStateAction<boolean>>;
  leftSidebarWidth?: number;
  setLeftSidebarWidth?: Dispatch<SetStateAction<number>>;
  rightSidebarWidth?: number;
  setRightSidebarWidth?: Dispatch<SetStateAction<number>>;
  /** The window just crossed a breakpoint, so the sidebars jump to their widths (#820). */
  layoutShifting?: boolean;
  sheetSnap: SheetSnap;
  setSheetSnap: Dispatch<SetStateAction<SheetSnap>>;
  toolsDrawerOpen: boolean;
  closeToolsDrawer: () => void;
  handleDockedBarChange: (visible: boolean) => void;
  /** The turn selector, and the past turn on the map (null for the live turn). */
  turnHistory: TurnHistory;
  historyTurn: TurnRecord | null;
  viewedEntry: TurnHistoryEntry | null;
  displayPrefs: DisplayPrefs;
  onToggleUiSpacing?: () => void;
  selectedUnitId: string | null;
  setSelectedUnitId: Dispatch<SetStateAction<string | null>>;
  hoveredUnitId: string | null;
  setHoveredUnitId: Dispatch<SetStateAction<string | null>>;
  highlightedProvinces: string[];
  setHighlightedProvinces: Dispatch<SetStateAction<string[]>>;
  simulationResult: SimulationResult | null;
  /** From `useSandboxSession`. */
  sandboxMode: boolean;
  togglingSandbox?: boolean;
  sandboxGameId: string | null;
  showSimulationOverlay: boolean;
  setShowSimulationOverlay: Dispatch<SetStateAction<boolean>>;
  matchTimer: PhaseTimer | null;
  handleToggleSandboxMode: () => void;
  handleClearForeignPreMoves: () => void;
  handleLoadScenario: (scenarioId: string) => void;
  handleOpenSaveSandboxModal: () => void;
  sandboxBranch?: {
    onReset: () => void;
    resetting: boolean;
    onRewind: (snapshotIndex: number) => void;
    rewinding: boolean;
  };
  /** From `useMatchActions` and `useGameSync`. */
  handleUpdateOrder: (order: Order) => void;
  handleClearAllOrders: () => void;
  handleFinalizeClick: (force?: boolean) => void;
  handleUnfinalizeClick: () => void;
  handleAdjudicateTurn: () => void;
  orderPending?: OrderPendingState;
  postTimerAction: (
    action: 'start' | 'vote' | 'extend' | 'pause' | 'ready',
    body?: Record<string, unknown>,
  ) => void;
  handleTimerExpired: () => void;
  /** From `useSpectate`: picks the power on screen (only locally while watching). */
  handleSelectPower: (power: Power) => void;
  /** Set while watching the match without a seat: nothing on the board can be ordered. */
  spectator?: SpectatorControls;
  /** The host's tools. */
  directEditActive: boolean;
  directEdit?: DirectEditMapHandlers;
  turnClockSettings?: AdminTurnClockSettings;
  playerManagementSettings?: AdminParticipantsSettings;
  /** Opens the Admin Turn & Clock sidebar (`TurnControlTab`). */
  onOpenAdminTools?: () => void;
}
