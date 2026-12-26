import {
  type Dispatch,
  type SetStateAction,
  useEffect,
  useRef,
  useState,
} from 'react';
import { apiFetch } from '../lib/api';
import type {
  AuthUser,
  MultiplayerGameSummary,
  Power,
  SearchGameHit,
  SearchUserHit,
} from '../types/diplomacy';
import { initialProfileUsername } from '../utils/gameRoute';
import { myPowerIn } from '../utils/heroGame';
import { isBoardView, type ViewMode } from '../utils/viewMode';
import type { PasscodeRequest } from './useGameRoute';
import { readWatchRefusal } from './useSpectate';

export interface SearchAndProfileOptions {
  viewMode: ViewMode;
  setViewMode: Dispatch<SetStateAction<ViewMode>>;
  authUser: AuthUser | null;
  matchPasscodes: Record<string, string>;
  confirmIfDirty: (action: string) => Promise<boolean>;
  closeAdminTools: () => void;
  enterSeat: (gameId: string, power: Power) => Promise<void>;
  watchGame: (gameId: string) => Promise<void>;
  openGameOverModal: () => void;
  triggerToast: (msg: string) => void;
}

/**
 * Coordinates the global search modal (`Cmd+K` / `Ctrl+K`, off the board only), navigation to `/profile`,
 * `/users/:username` and the other pages off the board (`/new` among them), and opening games from search
 * hits or profile history.
 */
export function useSearchAndProfile({
  viewMode,
  setViewMode,
  authUser,
  matchPasscodes,
  confirmIfDirty,
  closeAdminTools,
  enterSeat,
  watchGame,
  openGameOverModal,
  triggerToast,
}: SearchAndProfileOptions) {
  const [searchModalOpen, setSearchModalOpen] = useState(false);
  const [profileUsername, setProfileUsername] = useState<string | null>(
    initialProfileUsername,
  );
  const [profileRefreshKey, setProfileRefreshKey] = useState(0);
  const [searchPasscodeRequest, setSearchPasscodeRequest] =
    useState<PasscodeRequest | null>(null);
  // The map the new game page opens on: one picked in Map Studio, or null for the usual.
  const [newGameMapId, setNewGameMapId] = useState<string | null>(null);

  const openSearchRef = useRef(() => {});
  // Search lives off the board: in a game or sandbox the shortcut does nothing.
  const onBoard = isBoardView(viewMode);
  openSearchRef.current = () => {
    if (!onBoard) setSearchModalOpen((open) => !open);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        (e.metaKey || e.ctrlKey) &&
        !e.altKey &&
        e.key.toLowerCase() === 'k'
      ) {
        e.preventDefault();
        openSearchRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const openProfile = async (username: string | null): Promise<boolean> => {
    if (!(await confirmIfDirty('open this profile'))) return false;
    closeAdminTools();
    setProfileUsername(username);
    setViewMode('profile');
    return true;
  };

  const openSettings = async (): Promise<boolean> => {
    if (!(await confirmIfDirty('open account settings'))) return false;
    closeAdminTools();
    setViewMode('settings');
    return true;
  };

  const [displayReturnView, setDisplayReturnView] = useState<
    'sandbox' | 'multiplayer' | null
  >(null);

  const openDisplay = async (): Promise<boolean> => {
    if (!(await confirmIfDirty('open display settings'))) return false;
    closeAdminTools();
    setDisplayReturnView(isBoardView(viewMode) ? viewMode : null);
    setViewMode('display');
    return true;
  };

  const returnFromDisplay = () => {
    if (!displayReturnView) return;
    setViewMode(displayReturnView);
    setDisplayReturnView(null);
  };

  const openNotifications = async (): Promise<boolean> => {
    if (!(await confirmIfDirty('open your notifications'))) return false;
    closeAdminTools();
    setViewMode('notifications');
    return true;
  };

  const openStats = async (): Promise<boolean> => {
    if (!(await confirmIfDirty('open the statistics'))) return false;
    closeAdminTools();
    setViewMode('stats');
    return true;
  };

  const openPrivacy = async (): Promise<boolean> => {
    if (!(await confirmIfDirty('open the privacy policy'))) return false;
    closeAdminTools();
    setViewMode('privacy');
    return true;
  };

  const openNewGame = async (mapId: string | null = null): Promise<boolean> => {
    if (!(await confirmIfDirty('host a new game'))) return false;
    closeAdminTools();
    setNewGameMapId(mapId);
    setViewMode('newGame');
    return true;
  };

  const openTerms = async (): Promise<boolean> => {
    if (!(await confirmIfDirty('open the terms of service'))) return false;
    closeAdminTools();
    setViewMode('terms');
    return true;
  };

  const openGameById = async (
    gameId: string,
    options?: { openStats?: boolean },
  ) => {
    if (!(await confirmIfDirty('open this campaign'))) return;
    closeAdminTools();
    let summary: MultiplayerGameSummary;
    try {
      const res = await apiFetch(`/games/${encodeURIComponent(gameId)}`);
      if (!res.ok) {
        triggerToast(await readWatchRefusal(res));
        return;
      }
      summary = await res.json();
    } catch {
      triggerToast('Could not reach the server to open this campaign.');
      return;
    }

    const seat = myPowerIn(summary, authUser);
    if (seat) {
      await enterSeat(gameId, seat);
      if (options?.openStats) openGameOverModal();
      return;
    }
    if (summary.has_passcode && !matchPasscodes[gameId]) {
      setSearchPasscodeRequest({ gameId });
      setViewMode('lobby');
      return;
    }
    await watchGame(gameId);
    if (options?.openStats) openGameOverModal();
  };

  const handleSelectSearchGame = async (hit: SearchGameHit) => {
    if (!(await confirmIfDirty('open this campaign'))) return;
    closeAdminTools();
    if (hit.is_participant && hit.my_power) {
      await enterSeat(hit.game_id, hit.my_power);
      return;
    }
    if (hit.has_passcode && !matchPasscodes[hit.game_id]) {
      setSearchPasscodeRequest({ gameId: hit.game_id });
      setViewMode('lobby');
      return;
    }
    await watchGame(hit.game_id);
  };

  const handleSelectSearchUser = (hit: SearchUserHit) => {
    void openProfile(hit.is_self ? null : hit.username);
  };

  const handleHostNewGameFromProfile = () => {
    void openNewGame();
  };

  return {
    searchModalOpen,
    setSearchModalOpen,
    profileUsername,
    profileRefreshKey,
    bumpProfileRefresh: () => setProfileRefreshKey((n) => n + 1),
    searchPasscodeRequest,
    clearSearchPasscodeRequest: () => setSearchPasscodeRequest(null),
    newGameMapId,
    openProfile,
    openSettings,
    openDisplay,
    displayReturnView,
    returnFromDisplay,
    openNotifications,
    openStats,
    openPrivacy,
    openNewGame,
    openTerms,
    /** The pages `useGameRoute` opens from the address bar and Back/Forward. */
    routeOpeners: {
      openProfile,
      openSettings,
      openDisplay,
      openNotifications,
      openStats,
      openPrivacy,
      openNewGame: () => openNewGame(),
      openTerms,
    },
    openGameById,
    handleSelectSearchGame,
    handleSelectSearchUser,
    handleHostNewGameFromProfile,
    routeProps: {
      profileUsername,
      openProfile,
      openSettings,
      openStats,
      openPrivacy,
      openNewGame: () => openNewGame(),
      openTerms,
    },
  };
}
