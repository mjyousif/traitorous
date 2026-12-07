import type {
  GameParticipant,
  Power,
  Unit,
  ValidationIssue,
} from '../../types/diplomacy';
import type { CameraPosition, StandingsSort } from '../../utils/displayPrefs';
import type { DrawSectionProps } from './DrawSection';
import type { PressSectionProps } from './PressSection';

export interface ToolsSidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  /** Desktop zoom controls position; when 'top-left', the collapse toggle lives in MapCameraBar. */
  cameraPosition?: CameraPosition;
  /** How Great Powers are ordered in the standings list (Display Settings preference). */
  standingsSort?: StandingsSort;
  // Powers & Sovereignty
  activePower: Power;
  onSelectPower: (power: Power) => void;
  /** Supply centers only, for the standings (see `supplyCenterOwners`). */
  ownership: Record<string, Power>;
  units: Unit[];
  finalizedPowers: Power[];
  /** Powers readied up to resume a paused turn clock. */
  readyPowers?: Power[];
  surrenderedPowers?: Power[];
  issues: ValidationIssue[];
  isMultiplayer?: boolean;
  participants?: Record<string, GameParticipant>;
  /** When in sandbox or hypothetical mode, whether the map renders orders for all powers or only activePower. */
  showAllMoves?: boolean;
  onChangeShowAllMoves?: (showAll: boolean) => void;
  // Sandbox & Hypothetical Mode
  sandboxMode: boolean;
  togglingSandbox?: boolean;
  viewingHistory?: boolean;
  /** Absent while watching without a seat: Hypothetical Mode needs a seat. */
  onToggleSandboxMode?: () => void;
  onClearForeignPreMoves: () => void;
  foreignModifiedOrdersCount: number;
  onLoadScenario?: (scenarioId: string) => void;
  onSaveSandboxClick?: () => void;
  adminOverrideActive?: boolean;
  /**
   * 'panel' is the desktop sidebar with its rail. 'drawer' is the phone's slide-over, opened from
   * the top bar's ≡ button: always expanded, with a backdrop, and without the zoom section,
   * because a phone's zoom buttons sit on the map.
   */
  variant?: 'panel' | 'drawer';
  /** Drawer only: whether it is showing. */
  open?: boolean;
  /** Drawer only: closes it (backdrop tap, Escape or the close button). */
  onClose?: () => void;
  /**
   * Standings only: the seat the player may send private press from. Each other country's row
   * then gets a letter button that picks it as a recipient.
   */
  pressPower?: Power;
  /** Press (chat) for a seated player of a multiplayer match. Left out, there is no section. */
  press?: Omit<PressSectionProps, 'visible' | 'variant'>;
  /** Phone drawer only: launches the dedicated full-width Press sheet. */
  onOpenPress?: () => void;
  /** Draws in a live multiplayer match (`useDrawPanel`). Left out, there is no section. */
  draw?: DrawSectionProps;
}
