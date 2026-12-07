import type { Dispatch, ReactNode, SetStateAction } from 'react';
import type { AuthModalTab } from '../hooks/useAuthSession';
import type { DisplayPrefsSaveState } from '../hooks/useDisplayPrefs';
import { getPowerMeta } from '../map/mapPackStore';
import type {
  AdminActionLogEntry,
  AuthUser,
  GameState,
  MultiplayerGameSummary,
  Power,
  ProvinceInfo,
  SearchGameHit,
  SearchUserHit,
  ValidationIssue,
} from '../types/diplomacy';
import type { DisplayPrefs } from '../utils/displayPrefs';
import type { ViewMode } from '../utils/viewMode';
import { AdminActionWarningModal } from './admin/AdminActionWarningModal';
import { AccountModal } from './auth/AccountModal';
import { AuthModal } from './auth/AuthModal';
import { GameOverModal } from './game/GameOverModal';
import { SanityCheckModal } from './game/SanityCheckModal';
import { SurrenderModal } from './game/SurrenderModal';
import { DisplaySettingsModal } from './header/DisplaySettingsModal';
import { SearchCommandModal } from './search/SearchCommandModal';
import { SaveSandboxModal } from './tools/SaveSandboxModal';

export interface AppModalsProps {
  gameState: GameState | null;
  playerPower: Power;
  /** The Sanity Check modal, from `useMatchActions`. */
  sanityModalOpen: boolean;
  setSanityModalOpen: Dispatch<SetStateAction<boolean>>;
  sanityModalIssues: ValidationIssue[];
  finalizingOrders?: boolean;
  handleFinalizeClick: (force?: boolean) => void;
  setSelectedUnitId: Dispatch<SetStateAction<string | null>>;
  setHighlightedProvinces: Dispatch<SetStateAction<string[]>>;
  /** The Surrender & Leave modal, from `useSeatActions`. */
  surrenderModalOpen: boolean;
  setSurrenderModalOpen: Dispatch<SetStateAction<boolean>>;
  surrenderModalGame: MultiplayerGameSummary | null;
  surrenderModalPower: Power | null;
  handleSurrenderPower: (
    gameId: string,
    power: Power,
    leave: boolean,
  ) => Promise<void>;
  handleLeaveGame: (gameId: string, power: Power) => Promise<void>;
  /** The Save Sandbox modal, from `useSandboxSession`. */
  saveSandboxModalOpen: boolean;
  setSaveSandboxModalOpen: Dispatch<SetStateAction<boolean>>;
  savingSandbox: boolean;
  canIncludeHypotheticalMoves?: boolean;
  handleSaveSandboxToAccount: (
    customName: string,
    includeHypothetical?: boolean,
  ) => void;
  /** Admin action warning modal for participants. */
  unacknowledgedAdminEntries?: AdminActionLogEntry[];
  onAcknowledgeAdminEntries?: () => Promise<void>;
  acknowledgingAdminEntries?: boolean;
  /** The sign-in modal, from `useAuthSession`. */
  authUser: AuthUser | null;
  setAuthUser: (user: AuthUser | null) => void;
  authModalOpen: boolean;
  setAuthModalOpen: Dispatch<SetStateAction<boolean>>;
  authModalTab: AuthModalTab;
  authModalReason: string | null;
  accountModalOpen?: boolean;
  setAccountModalOpen?: Dispatch<SetStateAction<boolean>>;
  fetchGamesList: () => Promise<void>;
  triggerToast: (msg: string) => void;
  /** From `useConfirm`. */
  confirmModal: ReactNode;
  /** Game Over Modal, from `useGameOverModal`. */
  viewMode?: ViewMode;
  provinces?: Record<string, ProvinceInfo>;
  activeGameSummary?: MultiplayerGameSummary | null;
  gamePasscode?: string | null;
  gameOverModalOpen?: boolean;
  onCloseGameOverModal?: () => void;
  onReturnToLobby?: () => void;
  /** Global Search command modal. */
  searchModalOpen?: boolean;
  onCloseSearchModal?: () => void;
  onSelectSearchGame?: (hit: SearchGameHit) => void;
  onSelectSearchUser?: (hit: SearchUserHit) => void;
  onProfileUpdated?: () => void;
  /** Display Settings modal. */
  displaySettingsOpen?: boolean;
  onCloseDisplaySettings?: () => void;
  displayPrefs?: DisplayPrefs;
  displayPrefsSaveState?: DisplayPrefsSaveState;
  onChangeDisplayPrefs?: (change: Partial<DisplayPrefs>) => void;
}

/**
 * The app's modals, on the lobby and the board alike: the finalize Sanity Check, Surrender &
 * Leave, Save Sandbox, admin action warning, sign-in, and the confirm prompt.
 */
export function AppModals({
  gameState,
  playerPower,
  sanityModalOpen,
  setSanityModalOpen,
  sanityModalIssues,
  finalizingOrders = false,
  handleFinalizeClick,
  setSelectedUnitId,
  setHighlightedProvinces,
  surrenderModalOpen,
  setSurrenderModalOpen,
  surrenderModalGame,
  surrenderModalPower,
  handleSurrenderPower,
  handleLeaveGame,
  saveSandboxModalOpen,
  setSaveSandboxModalOpen,
  savingSandbox,
  canIncludeHypotheticalMoves = false,
  handleSaveSandboxToAccount,
  unacknowledgedAdminEntries = [],
  onAcknowledgeAdminEntries,
  acknowledgingAdminEntries = false,
  authUser,
  setAuthUser,
  authModalOpen,
  setAuthModalOpen,
  authModalTab,
  authModalReason,
  accountModalOpen = false,
  setAccountModalOpen,
  fetchGamesList,
  triggerToast,
  confirmModal,
  viewMode = 'lobby',
  provinces = {},
  activeGameSummary = null,
  gamePasscode = null,
  gameOverModalOpen = false,
  onCloseGameOverModal,
  onReturnToLobby,
  searchModalOpen = false,
  onCloseSearchModal,
  onSelectSearchGame,
  onSelectSearchUser,
  onProfileUpdated,
  displaySettingsOpen = false,
  onCloseDisplaySettings,
  displayPrefs,
  displayPrefsSaveState = 'device',
  onChangeDisplayPrefs,
}: AppModalsProps) {
  return (
    <>
      {/* "ARE YOU SURE?" FINALIZE SANITY CHECK MODAL */}
      <SanityCheckModal
        isOpen={sanityModalOpen}
        power={playerPower}
        issues={sanityModalIssues}
        finalizing={finalizingOrders}
        onClose={() => setSanityModalOpen(false)}
        onInspectIssue={(issue) => {
          setSanityModalOpen(false);
          if (issue.unit_ids.length > 0) {
            setSelectedUnitId(issue.unit_ids[0]);
          }
          setHighlightedProvinces(issue.provinces);
        }}
        onConfirmFinalizeAnyway={() => handleFinalizeClick(true)}
      />

      {/* SURRENDER & LEAVE MODAL */}
      <SurrenderModal
        isOpen={surrenderModalOpen}
        onClose={() => setSurrenderModalOpen(false)}
        game={surrenderModalGame}
        power={surrenderModalPower}
        onSurrender={handleSurrenderPower}
        onLeave={handleLeaveGame}
      />

      {/* SAVE SANDBOX MODAL */}
      <SaveSandboxModal
        isOpen={saveSandboxModalOpen}
        defaultName={
          authUser
            ? `${authUser.displayName}'s ${
                gameState?.season || 'Spring'
              } ${gameState?.year || 1901} Study (${
                getPowerMeta(playerPower).shortName
              })`
            : 'Tactical Sandbox Study'
        }
        saving={savingSandbox}
        hasHypotheticalMoves={canIncludeHypotheticalMoves}
        onSave={handleSaveSandboxToAccount}
        onCancel={() => setSaveSandboxModalOpen(false)}
      />

      {/* ADMIN ACTION WARNING MODAL */}
      {onAcknowledgeAdminEntries && (
        <AdminActionWarningModal
          isOpen={unacknowledgedAdminEntries.length > 0}
          entries={unacknowledgedAdminEntries}
          onAcknowledge={onAcknowledgeAdminEntries}
          loading={acknowledgingAdminEntries}
        />
      )}

      {/* SUPABASE AUTHENTICATION MODAL */}
      <AuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        initialTab={authModalTab}
        reasonBanner={authModalReason}
        onSuccess={(u, msg) => {
          setAuthUser(u);
          if (msg) triggerToast(msg);
          fetchGamesList();
        }}
      />
      {gameState && onCloseGameOverModal && onReturnToLobby && (
        <GameOverModal
          isOpen={gameOverModalOpen}
          gameState={gameState}
          provinces={provinces}
          summary={activeGameSummary}
          authUser={authUser}
          viewMode={viewMode}
          onInspectBoard={onCloseGameOverModal}
          onReturnToLobby={onReturnToLobby}
          passcode={gamePasscode}
        />
      )}
      <AccountModal
        isOpen={accountModalOpen}
        user={authUser}
        onClose={() => setAccountModalOpen?.(false)}
        onUpdated={(u, msg) => {
          setAuthUser(u);
          if (msg) triggerToast(msg);
          fetchGamesList();
          onProfileUpdated?.();
        }}
      />
      {onCloseSearchModal && onSelectSearchGame && onSelectSearchUser && (
        <SearchCommandModal
          isOpen={searchModalOpen}
          onClose={onCloseSearchModal}
          onSelectGame={onSelectSearchGame}
          onSelectUser={onSelectSearchUser}
        />
      )}
      {displayPrefs && onChangeDisplayPrefs && onCloseDisplaySettings && (
        <DisplaySettingsModal
          isOpen={displaySettingsOpen}
          prefs={displayPrefs}
          saveState={displayPrefsSaveState}
          onChange={onChangeDisplayPrefs}
          onClose={onCloseDisplaySettings}
        />
      )}
      {confirmModal}
    </>
  );
}
