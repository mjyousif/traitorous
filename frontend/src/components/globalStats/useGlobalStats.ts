import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api';
import type { GlobalStatsResponse } from '../../types/globalStats';

export type GlobalStatsState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: GlobalStatsResponse };

/** Loads the public Statistics page for one map; `retry` loads it again. */
export function useGlobalStats(mapId: string) {
  const [state, setState] = useState<GlobalStatsState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  // `attempt` is never read in the body: it is what makes Retry run the effect again.
  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    (async () => {
      try {
        const res = await apiFetch('/stats/global', {
          query: { map_id: mapId },
        });
        if (cancelled) return;
        if (!res.ok) {
          setState({
            status: 'error',
            message:
              res.status === 503
                ? 'Statistics are unavailable right now. Try again shortly.'
                : 'Could not load the statistics.',
          });
          return;
        }
        const data = (await res.json()) as GlobalStatsResponse;
        if (!cancelled) setState({ status: 'ready', data });
      } catch {
        if (!cancelled) {
          setState({
            status: 'error',
            message: 'Could not reach the server to load the statistics.',
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [mapId, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { state, retry };
}
