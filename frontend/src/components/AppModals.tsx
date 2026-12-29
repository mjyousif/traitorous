import {
  type Dispatch,
  lazy,
  type ReactNode,
  type SetStateAction,
  Suspense,
} from 'react';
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
import type { ViewMode } from '../utils/viewMode';
import { ErrorBoundary } from './ErrorBoundary';

const AdminActionWarningModal = lazy(() =>
  import('./admin/AdminActionWarningModal').then((m) => ({
    default: m.AdminActionWarningModal,
  })),
);
const PasswordRecoveryModal = lazy(() =>
  import('./auth/PasswordRecoveryModal').then((m) => ({
    default: m.PasswordRecoveryModal,
  })),
);
const GameOverPage = lazy(() =>
  import('./game/GameOverPage').then((m) => ({
    default: m.GameOverPage,
  })),
);
const SanityCheckModal = lazy(() =>
  import('./game/SanityCheckModal').then((m) => ({
    default: m.SanityCheckModal,
  })),
);
const SurrenderModal = lazy(() =>
  import('./game/SurrenderModal').then((m) => ({
    default: m.SurrenderModal,
  })),
);
const SearchCommandModal = lazy(() =>
  import('./search/SearchCommandModal').then((m) => ({
    default: m.SearchCommandModal,
  })),
);
const SaveSandboxPage = lazy(() =>
  import('./tools/SaveSandboxPage').then((m) => ({
    default: m.SaveSandboxPage,
  })),
);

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
  handleReleaseSeat: (gameId: string, power: Power) => Promise<void>;
  handleHideGame: (gameId: string, power: Power) => Promise<void>;
  handleDeleteSavedSandbox: (gameId: string) => Promise<void>;
  /** The Save Sandbox page, from `useSandboxSession`. */
  saveSandboxModalOpen: boolean;
  setSaveSandboxModalOpen: Dispatch<SetStateAction<boolean>>;
  saveSandboxFromLobby?: boolean;
  mapStudioEnabled?: boolean;
  savingSandbox: boolean;
  canIncludeHypotheticalMoves?: boolean;
  handleSaveSandboxToAccount: (
    customName: string,
    includeHypothetical?: boolean,
    options?: { mapId?: string; inactivePowers?: Power[] },
  ) => void;
  /** Admin action warning modal for participants. */
  unacknowledgedAdminEntries?: AdminActionLogEntry[];
  onAcknowledgeAdminEntries?: () => Promise<void>;
  acknowledgingAdminEntries?: boolean;
  /** Signed-in user (used for default sandbox naming) and password recovery modal. */
  authUser: AuthUser | null;
  passwordRecoveryOpen?: boolean;
  onClosePasswordRecovery?: () => void;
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
  handleReleaseSeat,
  handleHideGame,
  handleDeleteSavedSandbox,
  saveSandboxModalOpen,
  setSaveSandboxModalOpen,
  saveSandboxFromLobby = false,
  mapStudioEnabled = false,
  savingSandbox,
  canIncludeHypotheticalMoves = false,
  handleSaveSandboxToAccount,
  unacknowledgedAdminEntries = [],
  onAcknowledgeAdminEntries,
  acknowledgingAdminEntries = false,
  authUser,
  passwordRecoveryOpen = false,
  onClosePasswordRecovery,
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
}: AppModalsProps) {
  // A new sandbox from the lobby is a fresh Spring 1901 board with every country, so it takes
  // nothing from the game that was open last.
  const sandboxSubject = saveSandboxFromLobby
    ? 'Spring 1901 Study'
    : `${gameState?.season || 'Spring'} ${gameState?.year || 1901} Study (${
        getPowerMeta(playerPower).shortName
      })`;
  const defaultSandboxName = authUser
    ? `${authUser.displayName}'s ${sandboxSubject}`
    : 'Tactical Sandbox Study';

  return (
    <>
      <Suspense fallback={null}>
        {/* "ARE YOU SURE?" FINALIZE SANITY CHECK MODAL */}
        {sanityModalOpen && (
          <ErrorBoundary
            name="SanityCheckModal"
            variant="modal"
            onReset={() => setSanityModalOpen(false)}
          >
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
          </ErrorBoundary>
        )}

        {/* SURRENDER & LEAVE MODAL */}
        {surrenderModalOpen && (
          <ErrorBoundary
            name="SurrenderModal"
            variant="modal"
            onReset={() => setSurrenderModalOpen(false)}
          >
            <SurrenderModal
              isOpen={surrenderModalOpen}
              onClose={() => setSurrenderModalOpen(false)}
              game={surrenderModalGame}
              power={surrenderModalPower}
              onSurrender={handleSurrenderPower}
              onReleaseSeat={handleReleaseSeat}
              onHideGame={handleHideGame}
              onDeleteSandbox={handleDeleteSavedSandbox}
            />
          </ErrorBoundary>
        )}

        {/* SAVE SANDBOX MODAL */}
        {saveSandboxModalOpen && (
          <ErrorBoundary
            name="SaveSandboxPage"
            variant="modal"
            onReset={() => setSaveSandboxModalOpen(false)}
          >
            <SaveSandboxPage
              isOpen={saveSandboxModalOpen}
              isNewSandbox={saveSandboxFromLobby}
              mapStudioEnabled={mapStudioEnabled}
              defaultName={defaultSandboxName}
              saving={savingSandbox}
              hasHypotheticalMoves={canIncludeHypotheticalMoves}
              onSave={handleSaveSandboxToAccount}
              onCancel={() => setSaveSandboxModalOpen(false)}
            />
          </ErrorBoundary>
        )}

        {/* ADMIN ACTION WARNING MODAL */}
        {onAcknowledgeAdminEntries && unacknowledgedAdminEntries.length > 0 && (
          <ErrorBoundary name="AdminActionWarningModal" variant="modal">
            <AdminActionWarningModal
              isOpen={unacknowledgedAdminEntries.length > 0}
              entries={unacknowledgedAdminEntries}
              onAcknowledge={onAcknowledgeAdminEntries}
              loading={acknowledgingAdminEntries}
            />
          </ErrorBoundary>
        )}

        {passwordRecoveryOpen && onClosePasswordRecovery && (
          <ErrorBoundary
            name="PasswordRecoveryModal"
            variant="modal"
            onReset={onClosePasswordRecovery}
          >
            <PasswordRecoveryModal
              isOpen={passwordRecoveryOpen}
              onClose={onClosePasswordRecovery}
              onSuccess={(msg) => triggerToast(msg)}
            />
          </ErrorBoundary>
        )}
        {gameOverModalOpen &&
          gameState &&
          onCloseGameOverModal &&
          onReturnToLobby && (
            <ErrorBoundary
              name="GameOverPage"
              variant="modal"
              onReset={onCloseGameOverModal}
            >
              <GameOverPage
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
            </ErrorBoundary>
          )}
        {searchModalOpen &&
          onCloseSearchModal &&
          onSelectSearchGame &&
          onSelectSearchUser && (
            <ErrorBoundary
              name="SearchCommandModal"
              variant="modal"
              onReset={onCloseSearchModal}
            >
              <SearchCommandModal
                isOpen={searchModalOpen}
                onClose={onCloseSearchModal}
                onSelectGame={onSelectSearchGame}
                onSelectUser={onSelectSearchUser}
              />
            </ErrorBoundary>
          )}
      </Suspense>
      {confirmModal}
    </>
  );
}
