import type React from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { ConfirmOptions } from '../components/modal/ConfirmModal';
import { signOutUser } from '../lib/supabase';
import { getAllPowers } from '../map/mapPackStore';
import type { AuthUser, MultiplayerGameSummary } from '../types/diplomacy';
import { myPowerIn } from '../utils/heroGame';
import type { ViewMode } from '../utils/viewMode';
import type { useSeatActions } from './useSeatActions';

export interface BoardExitsOptions {
  viewMode: ViewMode;
  setViewMode: Dispatch<SetStateAction<ViewMode>>;
  authUser: AuthUser | null;
  seats: ReturnType<typeof useSeatActions>;
  /** Clears cached match passcodes and active board/seat state on sign-out or deletion. */
  clearSession: () => void;
  /** Optional sandbox state setters cleared alongside the session. */
  clearSandbox?: () => void;
  /** Asks before throwing away Edit Board changes still staged; false when the player stays. */
  confirmIfDirty: (action: string) => Promise<boolean>;
  confirm: (
    options: ConfirmOptions,
    event?: { shiftKey?: boolean } | null,
  ) => Promise<boolean>;
  closeAdminTools: () => void;
  triggerToast: (msg: string) => void;
  goLive: () => void;
  clearLastHypotheticalBranch?: () => void;
  handleLoadScenario: (scenario: string) => Promise<void>;
  fetchGamesList: () => void;
}

/**
 * The ways off the board on show: sign out, back to the lobby, into the Solo Sandbox, to another game
 * or the previous one, and resetting or deleting a sandbox. Each asks first while Edit Board
 * changes are still staged, and closes the admin tools.
 */
export function useBoardExits({
  viewMode,
  setViewMode,
  authUser,
  seats,
  clearSession,
  clearSandbox,
  confirmIfDirty,
  confirm,
  closeAdminTools,
  triggerToast,
  goLive,
  clearLastHypotheticalBranch,
  handleLoadScenario,
  fetchGamesList,
}: BoardExitsOptions) {
  /** Back to the lobby, keeping any seat. False when the player chose to stay. */
  const handleBackToLobby = async (): Promise<boolean> => {
    if (!(await confirmIfDirty('return to the lobby'))) return false;
    seats.rememberCurrentGame();
    setViewMode('lobby');
    fetchGamesList();
    return true;
  };
  /** Signs out, which also drops a multiplayer, sandbox, or settings view to the lobby. */
  const handleSignOut = async () => {
    if (!(await confirmIfDirty('sign out'))) return;
    closeAdminTools();
    seats.clearPreviousGame();
    clearLastHypotheticalBranch?.();
    await signOutUser();
    clearSession();
    clearSandbox?.();
    if (
      viewMode === 'multiplayer' ||
      viewMode === 'sandbox' ||
      viewMode === 'settings' ||
      viewMode === 'notifications'
    ) {
      setViewMode('lobby');
    }
    triggerToast('Signed out — now in Guest Mode.');
  };
  /** After the account is deleted: sign out what is left and go back to the lobby. */
  const handleAccountDeleted = async () => {
    seats.clearPreviousGame();
    clearLastHypotheticalBranch?.();
    await signOutUser();
    clearSession();
    clearSandbox?.();
    setViewMode('lobby');
    triggerToast('Your account has been deleted.');
  };
  const guardedResetSandbox = async (event?: React.MouseEvent) => {
    if (!(await confirmIfDirty('reset the sandbox'))) return;
    const ok = await confirm(
      {
        title: 'Reset Sandbox?',
        message:
          'Reset this sandbox to Standard Spring 1901? All current orders and board changes will be lost.',
        confirmLabel: 'Reset Sandbox',
      },
      event,
    );
    if (!ok) return;
    goLive();
    closeAdminTools();
    await handleLoadScenario('standard_1901');
  };
  const guardedDeleteSandbox = async (event?: React.MouseEvent) => {
    if (!(await confirmIfDirty('delete this sandbox'))) return;
    closeAdminTools();
    await seats.handleDeleteSandbox(event);
  };
  const guardedSwitchToGame = async (game: MultiplayerGameSummary) => {
    if (!(await confirmIfDirty('switch games'))) return;
    closeAdminTools();
    const power =
      myPowerIn(game, authUser) ?? getAllPowers(game.map_id)[0] ?? 'FRANCE';
    await seats.handleJoinOrEnterMultiplayerGame(game.game_id, power);
  };
  const guardedReturnToPreviousGame = seats.previousGame
    ? async () => {
        if (!(await confirmIfDirty('return to the previous game'))) return;
        closeAdminTools();
        await seats.handleReturnToPreviousGame();
      }
    : undefined;

  return {
    handleBackToLobby,
    handleSignOut,
    handleAccountDeleted,
    guardedResetSandbox,
    guardedDeleteSandbox,
    guardedSwitchToGame,
    guardedReturnToPreviousGame,
  };
}
