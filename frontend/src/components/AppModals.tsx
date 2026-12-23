import {
  type Dispatch,
  lazy,
  type ReactNode,
  type SetStateAction,
  Suspense,
} from 'react';
import type { AuthModalTab } from '../hooks/useAuthSession';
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
import { ErrorBoundary } from './ErrorBoundary';

const AdminActionWarningModal = lazy(() =>
  import('./admin/AdminActionWarningModal').then((m) => ({
    default: m.AdminActionWarningModal,
  })),
);
const AuthModal = lazy(() =>
  import('./auth/AuthModal').then((m) => ({
    default: m.AuthModal,
  })),
);
const PasswordRecoveryModal = lazy(() =>
  import('./auth/PasswordRecoveryModal').then((m) => ({
    default: m.PasswordRecoveryModal,
  })),
);
const GameOverModal = lazy(() =>
  import('./game/GameOverModal').then((m) => ({
    default: m.GameOverModal,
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
const DisplaySettingsModal = lazy(() =>
  import('./header/DisplaySettingsModal').then((m) => ({
    default: m.DisplaySettingsModal,
  })),
);
const SearchCommandModal = lazy(() =>
  import('./search/SearchCommandModal').then((m) => ({
    default: m.SearchCommandModal,
  })),
);
const SaveSandboxModal = lazy(() =>
  import('./tools/SaveSandboxModal').then((m) => ({
    default: m.SaveSandboxModal,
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
  passwordRecoveryOpen?: boolean;
  onClosePasswordRecovery?: () => void;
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
  /** Display Settings modal. */
  displaySettingsOpen?: boolean;
  onCloseDisplaySettings?: () => void;
  displayPrefs?: DisplayPrefs;
  onChangeDisplayPrefs?: (change: Partial<DisplayPrefs>) => void;
  aeroThemeEnabled?: boolean;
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
  passwordRecoveryOpen = false,
  onClosePasswordRecovery,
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
  displaySettingsOpen = false,
  onCloseDisplaySettings,
  displayPrefs,
  onChangeDisplayPrefs,
  aeroThemeEnabled = false,
}: AppModalsProps) {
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
            name="SaveSandboxModal"
            variant="modal"
            onReset={() => setSaveSandboxModalOpen(false)}
          >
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

        {/* SUPABASE AUTHENTICATION MODAL */}
        {authModalOpen && (
          <ErrorBoundary
            name="AuthModal"
            variant="modal"
            onReset={() => setAuthModalOpen(false)}
          >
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
              name="GameOverModal"
              variant="modal"
              onReset={onCloseGameOverModal}
            >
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
        {displaySettingsOpen &&
          displayPrefs &&
          onChangeDisplayPrefs &&
          onCloseDisplaySettings && (
            <ErrorBoundary
              name="DisplaySettingsModal"
              variant="modal"
              onReset={onCloseDisplaySettings}
            >
              <DisplaySettingsModal
                isOpen={displaySettingsOpen}
                prefs={displayPrefs}
                aeroThemeEnabled={aeroThemeEnabled}
                onChange={onChangeDisplayPrefs}
                onClose={onCloseDisplaySettings}
              />
            </ErrorBoundary>
          )}
      </Suspense>
      {confirmModal}
    </>
  );
}
