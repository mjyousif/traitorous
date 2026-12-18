import { type Dispatch, type SetStateAction, useState } from 'react';
import type { ConfirmOptions } from '../components/modal/ConfirmModal';
import { apiFetch, readErrorDetail } from '../lib/api';
import { getAllPowers, getPowerMeta } from '../map/mapPackStore';
import type {
  AuthUser,
  GameState,
  MultiplayerGameSummary,
  Power,
  ProvinceInfo,
} from '../types/diplomacy';
import { defaultCampaignName } from '../utils/campaignName';
import { myPowerIn } from '../utils/heroGame';
import { createGameBody, type NewGameDraft } from '../utils/newGameDraft';
import { isBoardView, type ViewMode } from '../utils/viewMode';
import { drawPending } from '../utils/waitingRoom';
import { confirmAndDeleteLocalSandbox } from './seatActionHelpers';
import type { AuthModalTab } from './useAuthSession';

export interface SeatActionsOptions {
  viewMode: ViewMode;
  setViewMode: Dispatch<SetStateAction<ViewMode>>;
  /** From `useGameSession`. */
  activeGameId: string;
  setActiveGameId: Dispatch<SetStateAction<string>>;
  activeGameSummary: MultiplayerGameSummary | null;
  setActiveGameSummary: Dispatch<SetStateAction<MultiplayerGameSummary | null>>;
  lockedPower: Power | null;
  setLockedPower: Dispatch<SetStateAction<Power | null>>;
  setProvinces: Dispatch<SetStateAction<Record<string, ProvinceInfo>>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
  /** Bumped before a board arrives from another game, so an older reply is dropped. */
  boardRequestSeq: { current: number };
  applyServerState: (st: GameState) => void;
  fetchGamesList: () => Promise<void>;
  /** From `useAuthSession`. */
  authUser: AuthUser | null;
  openAuthPrompt: (reason?: string, tab?: AuthModalTab) => void;
  /** From `useSandboxSession`. */
  sandboxMode?: boolean;
  sandboxGameId?: string | null;
  draftGameId?: string;
  setSandboxGameId?: Dispatch<SetStateAction<string | null>>;
  setSandboxMode: Dispatch<SetStateAction<boolean>>;
  setShowSimulationOverlay: Dispatch<SetStateAction<boolean>>;
  clearLastHypotheticalBranch?: () => void;
  requireRealBoard: (action: string) => boolean;
  /** The passcodes typed for private matches during this visit. */
  matchPasscodes?: Record<string, string>;
  setMatchPasscodes: Dispatch<SetStateAction<Record<string, string>>>;
  confirm: (
    options: ConfirmOptions,
    event?: { shiftKey?: boolean } | null,
  ) => Promise<boolean>;
  triggerToast: (msg: string) => void;
  setSelectedUnitId: Dispatch<SetStateAction<string | null>>;
}

/**
 * Taking and giving up a seat: open the Solo Sandbox, create a match, join one, surrender
 * (through the Surrender & Leave modal) or leave, and pick the power to command on a
 * sandbox board. Joining or creating needs an account, so a guest gets the sign-in prompt.
 */
export function useSeatActions({
  viewMode,
  setViewMode,
  activeGameId,
  setActiveGameId,
  activeGameSummary,
  setActiveGameSummary,
  lockedPower,
  setLockedPower,
  setProvinces,
  setLoading: _setLoading,
  boardRequestSeq,
  applyServerState,
  fetchGamesList,
  authUser,
  openAuthPrompt,
  sandboxMode = false,
  sandboxGameId = null,
  draftGameId,
  setSandboxGameId,
  setSandboxMode,
  setShowSimulationOverlay,
  clearLastHypotheticalBranch,
  requireRealBoard,
  matchPasscodes,
  setMatchPasscodes,
  confirm,
  triggerToast,
  setSelectedUnitId,
}: SeatActionsOptions) {
  // Surrender & Leave Modal State
  const [surrenderModalOpen, setSurrenderModalOpen] = useState<boolean>(false);
  const [surrenderModalGame, setSurrenderModalGame] =
    useState<MultiplayerGameSummary | null>(null);
  const [surrenderModalPower, setSurrenderModalPower] = useState<Power | null>(
    null,
  );
  const [previousGame, setPreviousGame] = useState<{
    summary: MultiplayerGameSummary;
    power: Power;
  } | null>(null);

  const rememberCurrentGame = () => {
    // A spectator holds no seat to come back to.
    const watching = viewMode === 'multiplayer' && !lockedPower;
    if (
      isBoardView(viewMode) &&
      !watching &&
      activeGameSummary &&
      !activeGameSummary.is_draft
    ) {
      setPreviousGame({
        summary: activeGameSummary,
        power:
          lockedPower ??
          myPowerIn(activeGameSummary, authUser) ??
          getAllPowers(activeGameSummary.map_id)[0] ??
          'FRANCE',
      });
    }
  };

  const clearPreviousGame = () => setPreviousGame(null);

  /**
   * Creates a match from the new game page's draft and takes its host into its waiting room,
   * where the invite card holds its link (and a private game's passcode). Throws with the
   * server's reason when the match cannot be created, for the page to show.
   */
  const handleCreateMultiplayerGame = async (
    draft: NewGameDraft,
  ): Promise<MultiplayerGameSummary | undefined> => {
    if (!authUser) {
      openAuthPrompt(
        'Sign in or create an account to host a new multiplayer game.',
        'signup',
      );
      return;
    }
    const res = await apiFetch('/games', {
      method: 'POST',
      json: createGameBody(
        draft,
        authUser,
        defaultCampaignName(authUser.displayName),
      ),
    });
    if (!res.ok) {
      throw new Error(await readErrorDetail(res, 'Could not create the game.'));
    }
    const summary: MultiplayerGameSummary = await res.json();
    await enterWithoutSeat(
      summary.game_id,
      summary.is_private ? draft.passcode.trim() : undefined,
    );
    triggerToast(
      `Created "${summary.name}". Pick your country, invite your players, then start.`,
    );
    return summary;
  };

  /**
   * Opens a match's waiting room without claiming a seat: the host of a new game, who picks a
   * country there like everyone else. The passcode is kept for the invite card.
   */
  const enterWithoutSeat = async (gameId: string, passcode?: string) => {
    const res = await apiFetch('/game', {
      query: { game_id: gameId },
      passcode,
    });
    if (!res.ok) {
      throw new Error(await readErrorDetail(res, 'Could not open the game.'));
    }
    const data = await res.json();
    boardRequestSeq.current++;
    if (passcode) {
      setMatchPasscodes((prev) => ({ ...prev, [gameId]: passcode }));
    }
    setActiveGameId(gameId);
    setActiveGameSummary(data.summary);
    applyServerState(data.state);
    setProvinces(data.provinces);
    setSelectedUnitId(null);
    setLockedPower(null);
    clearLastHypotheticalBranch?.();
    setViewMode('multiplayer');
    await fetchGamesList();
  };

  const handleJoinOrEnterMultiplayerGame = async (
    gameId: string,
    power: Power,
    passcode?: string,
  ) => {
    if (!authUser) {
      openAuthPrompt(
        activeGameSummary?.game_id === gameId && drawPending(activeGameSummary)
          ? 'Sign in to sign up for this game.'
          : `Sign in to claim ${getPowerMeta(power).shortName} and play multiplayer.`,
        'signin',
      );
      return;
    }
    try {
      const res = await apiFetch(`/games/${encodeURIComponent(gameId)}/join`, {
        method: 'POST',
        json: {
          power,
          user_id: authUser.id,
          display_name: authUser.displayName,
          passcode: passcode?.trim() || null,
        },
      });
      if (!res.ok) {
        const msg = await readErrorDetail(
          res,
          'Unable to join power in this match.',
        );
        triggerToast(msg);
        throw new Error(msg);
      }
      const data = await res.json();
      boardRequestSeq.current++;
      const typedPasscode = passcode?.trim();
      if (typedPasscode) {
        setMatchPasscodes((prev) => ({ ...prev, [gameId]: typedPasscode }));
      }
      if (sandboxGameId && gameId !== activeGameId) {
        apiFetch('/sandbox/exit', {
          method: 'POST',
          query: { game_id: sandboxGameId },
          json: { power },
        }).catch(() => {});
      }
      setActiveGameId(gameId);
      setActiveGameSummary(data.summary);
      applyServerState(data.state);
      setProvinces(data.provinces);
      setSelectedUnitId(null);
      setSandboxGameId?.(null);
      setSandboxMode(false);
      setShowSimulationOverlay(false);
      clearLastHypotheticalBranch?.();

      if (data.summary?.is_sandbox) {
        setLockedPower(null);
        setViewMode('sandbox');
      } else {
        // The seat the server gave: in a draw's pool it picks the place itself (#318).
        setLockedPower(
          (data.summary && myPowerIn(data.summary, authUser)) ?? power,
        );
        setViewMode('multiplayer');
      }
      if (!data.summary?.is_draft) {
        setPreviousGame(null);
      }
      await fetchGamesList();
    } catch (e) {
      console.error(e);
      throw e;
    }
  };

  const handleOpenSurrenderModal = (
    game: MultiplayerGameSummary,
    power: Power,
  ) => {
    if (!requireRealBoard('surrender')) return;
    // A game still in its waiting room has nothing to surrender: release the seat at once.
    if (game.status === 'pregame' && !game.is_sandbox)
      return handleReleaseSeat(game.game_id, power);
    setSurrenderModalGame(game);
    setSurrenderModalPower(power);
    setSurrenderModalOpen(true);
  };

  const handleSurrenderPower = async (
    gameId: string,
    power: Power,
    leave: boolean,
  ) => {
    if (!authUser) {
      openAuthPrompt(
        'Please sign in to manage your sovereign position.',
        'signin',
      );
      return;
    }
    try {
      const res = await apiFetch(
        `/games/${encodeURIComponent(gameId)}/surrender`,
        {
          method: 'POST',
          json: {
            power,
            user_id: authUser.id,
          },
        },
      );
      if (!res.ok) {
        triggerToast(
          await readErrorDetail(res, 'Could not process surrender action.'),
        );
        return;
      }
      const data = await res.json();
      setPreviousGame((prev) =>
        prev?.summary.game_id === gameId ? null : prev,
      );
      if (activeGameId === gameId) {
        setSandboxGameId?.(null);
        setSandboxMode(false);
        setShowSimulationOverlay(false);
        clearLastHypotheticalBranch?.();
      }
      if (leave) {
        if (activeGameId === gameId) {
          setViewMode('lobby');
          setLockedPower(null);
          setActiveGameSummary(null);
        }
        triggerToast(
          `Surrendered command of ${getPowerMeta(power).shortName} and left match.`,
        );
      } else {
        setLockedPower(null);
        applyServerState(data.state);
        if (data.summary) setActiveGameSummary(data.summary);
        triggerToast(
          `Command of ${getPowerMeta(power).shortName} surrendered. Units stand in Civil Disorder.`,
        );
      }
      await fetchGamesList();
    } catch (e) {
      console.error(e);
    }
  };

  const _leaveLikeAction = async (
    gameId: string,
    path: string,
    body: Record<string, unknown> | null,
    method: 'POST' | 'DELETE',
    fallbackError: string,
    successToast: string,
  ) => {
    if (!authUser) {
      openAuthPrompt('Please sign in to manage this campaign.', 'signin');
      return;
    }
    try {
      const res = await apiFetch(path, {
        method,
        ...(body ? { json: body } : {}),
      });
      if (!res.ok) {
        triggerToast(await readErrorDetail(res, fallbackError));
        return;
      }
      setPreviousGame((prev) =>
        prev?.summary.game_id === gameId ? null : prev,
      );
      if (activeGameId === gameId) {
        clearLastHypotheticalBranch?.();
        setViewMode('lobby');
        setLockedPower(null);
        setActiveGameSummary(null);
      }
      triggerToast(successToast);
      await fetchGamesList();
    } catch (e) {
      console.error(e);
    }
  };

  const handleReleaseSeat = async (gameId: string, power: Power) => {
    await _leaveLikeAction(
      gameId,
      `/games/${encodeURIComponent(gameId)}/release-seat`,
      { power, user_id: authUser?.id ?? '' },
      'POST',
      'Could not release seat.',
      'Released seat.',
    );
  };

  const handleHideGame = async (gameId: string, power: Power) => {
    await _leaveLikeAction(
      gameId,
      `/games/${encodeURIComponent(gameId)}/hide`,
      { power, user_id: authUser?.id ?? '' },
      'POST',
      'Could not hide finished game.',
      'Removed finished game from My Games.',
    );
  };

  const handleDeleteSavedSandbox = async (gameId: string) => {
    await _leaveLikeAction(
      gameId,
      `/games/${encodeURIComponent(gameId)}`,
      null,
      'DELETE',
      'Could not delete saved sandbox.',
      'Deleted saved sandbox.',
    );
  };

  const handleSelectPower = async (power: Power) => {
    // In multiplayer mode (outside Hypothetical Mode), country is locked to the player's claimed power
    if (viewMode === 'multiplayer' && lockedPower && !sandboxMode) {
      if (power !== lockedPower) {
        triggerToast(
          `Country locked: You are playing as ${getPowerMeta(lockedPower).shortName} in this multiplayer campaign.`,
        );
      }
      return;
    }
    const targetGameId =
      sandboxMode && draftGameId ? draftGameId : activeGameId;
    try {
      const res = await apiFetch('/power', {
        method: 'POST',
        query: { game_id: targetGameId },
        json: { power },
      });
      if (res.ok) {
        const st: GameState = await res.json();
        applyServerState(st);
        setSelectedUnitId(null);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleReturnToPreviousGame = async () => {
    if (!previousGame) return;
    await handleJoinOrEnterMultiplayerGame(
      previousGame.summary.game_id,
      previousGame.power,
      matchPasscodes?.[previousGame.summary.game_id],
    );
  };

  const handleDeleteSandbox = async (event?: React.MouseEvent) => {
    if (activeGameSummary && !activeGameSummary.is_draft) {
      handleOpenSurrenderModal(
        activeGameSummary,
        lockedPower ?? getAllPowers(activeGameSummary.map_id)[0] ?? 'FRANCE',
      );
      return;
    }
    if (!requireRealBoard('delete this sandbox')) return;
    if (!(await confirmAndDeleteLocalSandbox({ activeGameId, confirm, event })))
      return;
    clearLastHypotheticalBranch?.();
    setViewMode('lobby');
    setLockedPower(null);
    setActiveGameSummary(null);
    triggerToast('Deleted local Solo Sandbox.');
    await fetchGamesList();
  };

  return {
    surrenderModalOpen,
    setSurrenderModalOpen,
    surrenderModalGame,
    surrenderModalPower,
    previousGame,
    rememberCurrentGame,
    clearPreviousGame,
    handleReturnToPreviousGame,
    handleDeleteSandbox,
    handleCreateMultiplayerGame,
    handleJoinOrEnterMultiplayerGame,
    handleOpenSurrenderModal,
    handleSurrenderPower,
    handleReleaseSeat,
    handleHideGame,
    handleDeleteSavedSandbox,
    handleSelectPower,
  };
}
