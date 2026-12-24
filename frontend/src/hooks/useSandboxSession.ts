import {
  type Dispatch,
  type SetStateAction,
  useEffect,
  useRef,
  useState,
} from 'react';
import { apiFetch, readErrorDetail } from '../lib/api';
import type {
  AuthUser,
  GameState,
  MultiplayerGameSummary,
  PhaseTimer,
  Power,
} from '../types/diplomacy';
import { turnLabel } from '../utils/timerHelpers';
import type { ViewMode } from '../utils/viewMode';
import type { AuthModalTab } from './useAuthSession';

export interface SandboxSessionOptions {
  viewMode?: ViewMode;
  setViewMode?: Dispatch<SetStateAction<ViewMode>>;
  activeGameId: string;
  setActiveGameId: Dispatch<SetStateAction<string>>;
  setActiveGameSummary: Dispatch<SetStateAction<MultiplayerGameSummary | null>>;
  gameState: GameState | null;
  playerPower: Power;
  authUser: AuthUser | null;
  openAuthPrompt: (reason?: string, tab?: AuthModalTab) => void;
  triggerToast: (msg: string) => void;
  /** From `useTurnHistory`: back to the live turn. */
  goLive: () => void;
  setLoading?: Dispatch<SetStateAction<boolean>>;
  setSelectedUnitId: Dispatch<SetStateAction<string | null>>;
  /** From `useGameSession`. */
  applyServerState: (st: GameState) => void;
  fetchGame: (gid?: string, targetPower?: Power | null) => Promise<void>;
  fetchGamesList: () => Promise<void>;
}

/**
 * The sandbox tools: Hypothetical Mode (on an ephemeral server-side branch of a multiplayer match,
 * or on the board itself in a solo or saved sandbox), the scenario reset and
 * saving a sandbox to the player's account. It runs no effects: closing the private copy when
 * the player leaves the match board is `useSandboxExit`, which App calls later so it keeps its
 * place after `useGameSync`'s effects.
 */
export function useSandboxSession({
  viewMode,
  setViewMode,
  activeGameId,
  setActiveGameId,
  setActiveGameSummary,
  gameState,
  playerPower,
  authUser,
  openAuthPrompt,
  triggerToast,
  goLive,
  setSelectedUnitId,
  applyServerState,
  fetchGame,
  fetchGamesList,
}: SandboxSessionOptions) {
  const [sandboxMode, setSandboxMode] = useState<boolean>(false);
  // A multiplayer sandbox runs on a private server-side branch of the match under its own game id.
  const [sandboxGameId, setSandboxGameId] = useState<string | null>(null);
  // Live turn label captured before entering Hypothetical Mode so turn-end detection compares against the real match turn.
  const [sandboxOriginTurn, setSandboxOriginTurn] = useState<string | null>(
    null,
  );
  // The private copy has no clock, so this follows the real match while the player is in it.
  const [hypotheticalMatchTimer, setHypotheticalMatchTimer] =
    useState<PhaseTimer | null>(null);
  const [showSimulationOverlay, setShowSimulationOverlay] =
    useState<boolean>(false);
  const [saveSandboxModalOpen, setSaveSandboxModalOpen] =
    useState<boolean>(false);
  // Close the Save / New Sandbox page whenever navigation moves to another view.
  useEffect(() => {
    setSaveSandboxModalOpen(false);
  }, [viewMode]);
  const [saveSandboxFromLobby, setSaveSandboxFromLobby] =
    useState<boolean>(false);
  const [lastHypotheticalBranch, setLastHypotheticalBranch] = useState<{
    gameId: string;
    parentGameId: string;
    originTurn: string;
  } | null>(null);
  const clearLastHypotheticalBranch = () => setLastHypotheticalBranch(null);
  const sandboxBaseOrdersRef = useRef<string | null>(null);
  const [savingSandbox, setSavingSandbox] = useState<boolean>(false);
  const [togglingSandbox, setTogglingSandbox] = useState<boolean>(false);
  const [rewindingSandbox, setRewindingSandbox] = useState<boolean>(false);
  const [resettingSandbox, setResettingSandbox] = useState<boolean>(false);

  // Drafts and previews go to the private copy while there is one.
  const draftGameId = sandboxGameId ?? activeGameId;
  const matchTimer = sandboxGameId
    ? hypotheticalMatchTimer
    : (gameState?.timer ?? null);

  // The board in a private sandbox is hypothetical, so nothing real can be done from it.
  const requireRealBoard = (action: string): boolean => {
    if (!sandboxGameId) return true;
    triggerToast(`Exit Hypothetical Mode to ${action}.`);
    return false;
  };

  const handleOpenSaveSandboxModal = () => {
    if (!authUser) {
      openAuthPrompt(
        'Sign in or create a free account to save this tactical sandbox scenario to your profile.',
        'signup',
      );
      return;
    }
    setSaveSandboxFromLobby(false);
    setSaveSandboxModalOpen(true);
  };

  const handleOpenNewSandboxModal = () => {
    if (!authUser) {
      openAuthPrompt(
        'Sign in or create a free account to create a Saved Sandbox.',
        'signup',
      );
      return;
    }
    setSaveSandboxFromLobby(true);
    setSaveSandboxModalOpen(true);
  };

  const activeHypotheticalGameId =
    !sandboxMode &&
    !saveSandboxFromLobby &&
    lastHypotheticalBranch &&
    gameState &&
    lastHypotheticalBranch.parentGameId === activeGameId &&
    lastHypotheticalBranch.originTurn === turnLabel(gameState)
      ? lastHypotheticalBranch.gameId
      : null;
  const canIncludeHypotheticalMoves = Boolean(activeHypotheticalGameId);

  const handleSaveSandboxToAccount = async (
    customName: string,
    includeHypothetical = true,
    options?: { mapId?: string; inactivePowers?: Power[] },
  ) => {
    if (!authUser) return;
    try {
      setSavingSandbox(true);
      // The lobby's New Sandbox gets a fresh board built by the server, never the shared default board.
      const res = saveSandboxFromLobby
        ? await apiFetch('/games/new-sandbox', {
            method: 'POST',
            json: {
              name: customName,
              display_name: authUser.displayName,
              ...(options?.mapId ? { map_id: options.mapId } : {}),
              ...(options?.inactivePowers?.length
                ? { inactive_powers: options.inactivePowers }
                : {}),
            },
          })
        : await apiFetch('/games/save-sandbox', {
            method: 'POST',
            query: {
              game_id:
                sandboxMode && draftGameId
                  ? draftGameId
                  : includeHypothetical && activeHypotheticalGameId
                    ? activeHypotheticalGameId
                    : activeGameId,
            },
            json: {
              name: customName,
              user_id: authUser.id,
              display_name: authUser.displayName,
            },
          });
      if (!res.ok) {
        triggerToast(await readErrorDetail(res, 'Could not save sandbox.'));
        return;
      }
      const saved: MultiplayerGameSummary = await res.json();
      if (saveSandboxFromLobby) {
        setActiveGameId(saved.game_id);
        setActiveGameSummary(saved);
        setViewMode?.('sandbox');
        await fetchGame(saved.game_id);
      } else if (!sandboxMode && viewMode !== 'multiplayer') {
        setActiveGameId(saved.game_id);
        setActiveGameSummary(saved);
      }
      await fetchGamesList();
      setSaveSandboxFromLobby(false);
      setSaveSandboxModalOpen(false);
      triggerToast(`Saved "${saved.name}" to your account!`);
    } catch (e: any) {
      console.error(e);
      triggerToast('Error saving sandbox to account.');
    } finally {
      setSavingSandbox(false);
    }
  };

  const handleClearForeignPreMoves = async () => {
    if (!gameState) return;
    try {
      const res = await apiFetch('/sandbox/clear-foreign', {
        method: 'POST',
        query: { game_id: draftGameId },
        json: { power: playerPower },
      });
      if (res.ok) {
        const st: GameState = await res.json();
        applyServerState(st);
        triggerToast('Cleared all hypothetical foreign moves.');
      }
    } catch (e) {
      console.error(e);
      triggerToast('Could not clear the foreign moves. Please try again.');
    }
  };

  const handleToggleSandboxMode = async () => {
    if (!gameState || togglingSandbox) return;
    const entering = !sandboxMode;
    if (entering) goLive();
    setTogglingSandbox(true);
    try {
      if (entering) {
        const res = await apiFetch('/sandbox/enter', {
          method: 'POST',
          query: { game_id: activeGameId },
          json: { power: playerPower },
        });
        if (!res.ok) {
          triggerToast(
            await readErrorDetail(res, 'Could not open the sandbox.'),
          );
          return;
        }
        const st: GameState = await res.json();
        setSandboxOriginTurn(turnLabel(gameState));
        sandboxBaseOrdersRef.current = JSON.stringify(st.orders ?? {});
        setLastHypotheticalBranch(null);
        setHypotheticalMatchTimer(gameState.timer ?? null);
        applyServerState(st);
        setSandboxGameId(st.game_id === activeGameId ? null : st.game_id);
        setSandboxMode(true);
        setShowSimulationOverlay(true);
        triggerToast('Entered Hypothetical Mode');
      } else {
        const res = await apiFetch('/sandbox/exit', {
          method: 'POST',
          query: { game_id: draftGameId },
          json: { power: playerPower },
        });
        let turnMovedOn = false;
        if (res.ok) {
          const st: GameState = await res.json();
          turnMovedOn = sandboxOriginTurn
            ? turnLabel(st) !== sandboxOriginTurn
            : false;
          applyServerState(st);
        } else if (sandboxGameId) {
          // The private copy is gone, for example after a server restart: show the real match.
          await fetchGame(activeGameId);
        }
        const hasHypotheticalEdits = Boolean(
          sandboxGameId &&
            !turnMovedOn &&
            sandboxOriginTurn &&
            (turnLabel(gameState) !== sandboxOriginTurn ||
              JSON.stringify(gameState.orders ?? {}) !==
                sandboxBaseOrdersRef.current),
        );
        setLastHypotheticalBranch(
          hasHypotheticalEdits &&
            sandboxGameId &&
            sandboxOriginTurn &&
            activeGameId
            ? {
                gameId: sandboxGameId,
                parentGameId: activeGameId,
                originTurn: sandboxOriginTurn,
              }
            : null,
        );
        sandboxBaseOrdersRef.current = null;
        setSandboxGameId(null);
        setSandboxMode(false);
        setSandboxOriginTurn(null);
        setShowSimulationOverlay(false);
        setSelectedUnitId(null);
        triggerToast(
          sandboxGameId && turnMovedOn
            ? 'The match moved on while in Hypothetical Mode, so the hypothetical branch was cleared.'
            : 'Exited Hypothetical Mode. Your hypothetical scenarios will be deleted when this turn ends.',
        );
      }
    } catch (e) {
      console.error(e);
      triggerToast(
        entering
          ? 'Could not enter Hypothetical Mode. Please try again.'
          : 'Could not exit Hypothetical Mode. Please try again.',
      );
    } finally {
      setTogglingSandbox(false);
    }
  };

  const handleRewindSandbox = async (snapshotIndex: number) => {
    const targetGameId =
      sandboxMode && sandboxGameId
        ? sandboxGameId
        : viewMode === 'sandbox'
          ? activeGameId
          : null;
    if (!targetGameId || rewindingSandbox) return;
    setRewindingSandbox(true);
    try {
      const res = await apiFetch('/sandbox/rewind', {
        method: 'POST',
        query: { game_id: targetGameId },
        json: { snapshot_index: snapshotIndex },
      });
      if (!res.ok) {
        triggerToast(
          await readErrorDetail(res, 'Could not rewind hypothetical turn.'),
        );
        return;
      }
      const st: GameState = await res.json();
      applyServerState(st);
      goLive();
      setSelectedUnitId(null);
      triggerToast(`Editing from ${turnLabel(st)}.`);
    } catch (e) {
      console.error(e);
      triggerToast('Could not rewind hypothetical turn.');
    } finally {
      setRewindingSandbox(false);
    }
  };

  const handleResetSandbox = async () => {
    if (!sandboxMode || !sandboxGameId || resettingSandbox) return;
    setResettingSandbox(true);
    try {
      const res = await apiFetch('/sandbox/reset', {
        method: 'POST',
        query: { game_id: sandboxGameId },
      });
      if (!res.ok) {
        triggerToast(
          await readErrorDetail(res, 'Could not reset hypothetical branch.'),
        );
        return;
      }
      const st: GameState = await res.json();
      sandboxBaseOrdersRef.current = JSON.stringify(st.orders ?? {});
      setLastHypotheticalBranch(null);
      applyServerState(st);
      goLive();
      setSelectedUnitId(null);
      triggerToast('Reset hypothetical branch to the live turn.');
    } catch (e) {
      console.error(e);
      triggerToast('Could not reset hypothetical branch.');
    } finally {
      setResettingSandbox(false);
    }
  };

  const handleLoadScenario = async (scenarioId: string) => {
    try {
      const res = await apiFetch('/scenario', {
        method: 'POST',
        query: { game_id: activeGameId },
        json: {
          scenario_id: scenarioId,
          active_power: playerPower,
        },
      });
      if (res.ok) {
        const st: GameState = await res.json();
        applyServerState(st);
        setLastHypotheticalBranch(null);
        setSandboxGameId(null);
        setSandboxMode(false);
        setSandboxOriginTurn(null);
        setShowSimulationOverlay(false);
        setSelectedUnitId(null);
        triggerToast('Reset to Standard Spring 1901.');
      } else {
        triggerToast(
          await readErrorDetail(res, 'Could not reset the scenario.'),
        );
      }
    } catch (e) {
      console.error(e);
      triggerToast('Could not reset the scenario. Please try again.');
    }
  };

  const clearSandbox = () => {
    setSandboxGameId(null);
    setSandboxMode(false);
    setShowSimulationOverlay(false);
    setSandboxOriginTurn(null);
    setHypotheticalMatchTimer(null);
    setLastHypotheticalBranch(null);
    sandboxBaseOrdersRef.current = null;
    setSelectedUnitId(null);
  };

  return {
    sandboxMode,
    setSandboxMode,
    sandboxGameId,
    setSandboxGameId,
    sandboxOriginTurn,
    setSandboxOriginTurn,
    setHypotheticalMatchTimer,
    showSimulationOverlay,
    setShowSimulationOverlay,
    clearSandbox,
    saveSandboxModalOpen,
    setSaveSandboxModalOpen,
    saveSandboxFromLobby,
    savingSandbox,
    canIncludeHypotheticalMoves,
    clearLastHypotheticalBranch,
    togglingSandbox,
    rewindingSandbox,
    resettingSandbox,
    draftGameId,
    matchTimer,
    requireRealBoard,
    handleOpenSaveSandboxModal,
    handleOpenNewSandboxModal,
    handleSaveSandboxToAccount,
    handleClearForeignPreMoves,
    handleToggleSandboxMode,
    handleRewindSandbox,
    handleResetSandbox,
    handleLoadScenario,
  };
}
