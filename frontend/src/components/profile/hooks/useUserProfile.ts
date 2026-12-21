import { useEffect, useState } from 'react';
import { apiUrl, readErrorDetail } from '../../../lib/api';
import { authedFetch } from '../../../lib/supabase';
import type {
  CareerStats,
  UserGamesResponse,
  UserProfileResponse,
} from '../../../types/diplomacy';

export interface UseUserProfileOptions {
  enabled: boolean;
  username: string | null;
  authUserId: string | null;
  refreshKey?: number;
  pageSize?: number;
}

function userBasePath(username: string | null): string {
  return username === null
    ? '/users/me'
    : `/users/${encodeURIComponent(username)}`;
}

export function useUserProfile({
  enabled,
  username,
  authUserId,
  refreshKey = 0,
  pageSize = 10,
}: UseUserProfileOptions) {
  const [page, setPage] = useState(1);
  const [lastTarget, setLastTarget] = useState<string | null>(username);
  const [lastAuthUserId, setLastAuthUserId] = useState<string | null>(
    authUserId,
  );

  const [profile, setProfile] = useState<UserProfileResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorStatus, setErrorStatus] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [stats, setStats] = useState<CareerStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsError, setStatsError] = useState<string | null>(null);

  const [games, setGames] = useState<UserGamesResponse | null>(null);
  const [gamesLoading, setGamesLoading] = useState(false);
  const [gamesError, setGamesError] = useState<string | null>(null);

  if (lastTarget !== username || lastAuthUserId !== authUserId) {
    setLastTarget(username);
    setLastAuthUserId(authUserId);
    setPage(1);
    setGames(null);
    setGamesError(null);
  }

  const [reloadTick, setReloadTick] = useState(0);
  const [statsTick, setStatsTick] = useState(0);
  const [gamesTick, setGamesTick] = useState(0);

  const basePath = userBasePath(username);

  useEffect(() => {
    if (!enabled) return;

    const controller = new AbortController();
    setProfile(null);
    setLoading(true);
    setErrorStatus(null);
    setErrorMessage(null);

    authedFetch(apiUrl(`${basePath}/profile`), { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) {
          const detail = await readErrorDetail(
            res,
            `Failed to load profile (${res.status}).`,
          );
          if (!controller.signal.aborted) {
            setProfile(null);
            setErrorStatus(res.status);
            setErrorMessage(detail);
            setLoading(false);
          }
          return;
        }
        const data: UserProfileResponse = await res.json();
        if (!controller.signal.aborted) {
          setProfile(data);
          setLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setProfile(null);
        setErrorStatus(0);
        setErrorMessage(
          err instanceof Error ? err.message : 'Could not reach server.',
        );
        setLoading(false);
      });

    return () => controller.abort();
  }, [enabled, basePath, authUserId, refreshKey, reloadTick]);

  useEffect(() => {
    if (!enabled) return;

    const controller = new AbortController();
    setStats(null);
    setStatsLoading(true);
    setStatsError(null);

    authedFetch(apiUrl(`${basePath}/stats`), { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) {
          const detail = await readErrorDetail(
            res,
            `Failed to load career statistics (${res.status}).`,
          );
          if (!controller.signal.aborted) {
            setStats(null);
            setStatsError(detail);
            setStatsLoading(false);
          }
          return;
        }
        const data: CareerStats = await res.json();
        if (!controller.signal.aborted) {
          setStats(data);
          setStatsLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setStats(null);
        setStatsError(
          err instanceof Error ? err.message : 'Could not reach server.',
        );
        setStatsLoading(false);
      });

    return () => controller.abort();
  }, [enabled, basePath, authUserId, refreshKey, reloadTick, statsTick]);

  useEffect(() => {
    if (!enabled) return;

    const controller = new AbortController();
    setGamesLoading(true);
    setGamesError(null);

    const params = new URLSearchParams({
      page: String(page),
      page_size: String(pageSize),
    });

    authedFetch(`${apiUrl(`${basePath}/games`)}?${params.toString()}`, {
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) {
          const detail = await readErrorDetail(
            res,
            `Failed to load game history (${res.status}).`,
          );
          if (!controller.signal.aborted) {
            setGamesError(detail);
            setGamesLoading(false);
          }
          return;
        }
        const data: UserGamesResponse = await res.json();
        if (!controller.signal.aborted) {
          setGames(data);
          setGamesLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setGamesError(
          err instanceof Error ? err.message : 'Could not reach server.',
        );
        setGamesLoading(false);
      });

    return () => controller.abort();
  }, [
    enabled,
    basePath,
    page,
    pageSize,
    authUserId,
    refreshKey,
    reloadTick,
    gamesTick,
  ]);

  return {
    profile,
    loading,
    errorStatus,
    errorMessage,
    stats,
    statsLoading,
    statsError,
    games,
    gamesLoading,
    gamesError,
    page,
    setPage,
    retry: () => setReloadTick((n) => n + 1),
    retryStats: () => setStatsTick((n) => n + 1),
    retryGames: () => setGamesTick((n) => n + 1),
  };
}
