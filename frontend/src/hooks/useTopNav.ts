import { useState } from 'react';
import type {
  JoinMode,
  LobbyHomeTab,
  TopNavTab,
} from '../components/header/LobbyNavTabs';
import { initialLobbyTab } from '../utils/gameRoute';
import type { ViewMode } from '../utils/viewMode';

export function useTopNav(
  viewMode: ViewMode,
  mapStudioEnabled: boolean,
  searchProfile: {
    openProfile: (username: string | null) => Promise<unknown>;
    openStats: () => Promise<unknown>;
    openNewGame?: () => unknown;
  },
  studioNav: { openStudio: (mapId: string | null) => Promise<unknown> },
  exits: { handleBackToLobby: () => Promise<unknown> },
  onNavigate?: () => void,
) {
  const [lobbyTab, setLobbyTab] = useState<LobbyHomeTab>(initialLobbyTab);
  const [joinMode, setJoinMode] = useState<JoinMode>('public');

  const topNavTab: TopNavTab | null =
    viewMode === 'lobby'
      ? lobbyTab
      : viewMode === 'newGame'
        ? 'host'
        : viewMode === 'profile'
          ? 'profile'
          : viewMode === 'stats'
            ? 'stats'
            : viewMode === 'studio'
              ? 'studio'
              : null;

  const selectTopNavTab = (tab: TopNavTab) => {
    onNavigate?.();
    if (tab === 'host') {
      void searchProfile.openNewGame?.();
      return;
    }
    if (tab === 'profile') {
      void searchProfile.openProfile(null);
      return;
    }
    if (tab === 'stats') {
      void searchProfile.openStats();
      return;
    }
    if (tab === 'studio') {
      if (mapStudioEnabled) void studioNav.openStudio(null);
      return;
    }
    setLobbyTab(tab);
    if (viewMode !== 'lobby') {
      void exits.handleBackToLobby();
    }
  };

  const resetToGames = () => {
    onNavigate?.();
    setLobbyTab('games');
    void exits.handleBackToLobby();
  };

  return {
    lobbyTab,
    setLobbyTab,
    joinMode,
    setJoinMode,
    topNavTab,
    selectTopNavTab,
    resetToGames,
    headerProps: {
      topNavTab,
      onSelectTopNavTab: selectTopNavTab,
      handleBackToLobby: resetToGames,
    },
    contentProps: {
      lobbyTab,
      onLobbyTabChange: setLobbyTab,
      joinMode,
      onJoinModeChange: setJoinMode,
    },
    routeProps: {
      lobbyTab,
      onLobbyTabRoute: setLobbyTab,
    },
  };
}
