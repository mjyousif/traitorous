import { useEffect, useState } from 'react';
import { apiUrl } from '../../../lib/api';
import { authedFetch } from '../../../lib/supabase';
import type {
  GlobalSearchResponse,
  SearchType,
} from '../../../types/diplomacy';

export const SEARCH_DEBOUNCE_MS = 250;

export interface UseGlobalSearchOptions {
  open: boolean;
  limit?: number;
}

export function useGlobalSearch({ open, limit = 5 }: UseGlobalSearchOptions) {
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<SearchType>('all');
  const [results, setResults] = useState<GlobalSearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setResults(null);
      setLoading(false);
      setError(null);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError(null);

    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({
          q: trimmed,
          type: scope,
          limit: String(limit),
        });
        const res = await authedFetch(
          `${apiUrl('/search')}?${params.toString()}`,
          {
            signal: controller.signal,
          },
        );
        if (!res.ok) {
          throw new Error(`Search failed (${res.status})`);
        }
        const data: GlobalSearchResponse = await res.json();
        if (!controller.signal.aborted) {
          setResults(data);
          setLoading(false);
        }
      } catch (err: unknown) {
        if (controller.signal.aborted) return;
        setError(
          err instanceof Error ? err.message : 'Unable to search right now.',
        );
        setLoading(false);
      }
    }, SEARCH_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [open, query, scope, limit]);

  const reset = () => {
    setQuery('');
    setScope('all');
    setResults(null);
    setLoading(false);
    setError(null);
  };

  return {
    query,
    setQuery,
    scope,
    setScope,
    results,
    loading,
    error,
    reset,
  };
}
