import { useEffect, useState } from 'react';
import { apiUrl, readErrorDetail } from '../../../lib/api';
import { authedFetch } from '../../../lib/supabase';
import type { UserProfileResponse } from '../../../types/diplomacy';

export interface UseUserProfileOptions {
  enabled: boolean;
  username: string | null;
  authUserId: string | null;
  refreshKey?: number;
  pageSize?: number;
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
  if (lastTarget !== username) {
    setLastTarget(username);
    setPage(1);
  }

  const [profile, setProfile] = useState<UserProfileResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorStatus, setErrorStatus] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    if (!enabled) return;

    const controller = new AbortController();
    setLoading(true);
    setErrorStatus(null);
    setErrorMessage(null);

    const path =
      username === null
        ? '/users/me/profile'
        : `/users/${encodeURIComponent(username)}/profile`;
    const params = new URLSearchParams({
      page: String(page),
      page_size: String(pageSize),
    });

    authedFetch(`${apiUrl(path)}?${params.toString()}`, {
      signal: controller.signal,
    })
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
  }, [enabled, username, page, pageSize, authUserId, refreshKey, reloadTick]);

  return {
    profile,
    loading,
    errorStatus,
    errorMessage,
    page,
    setPage,
    retry: () => setReloadTick((n) => n + 1),
  };
}
