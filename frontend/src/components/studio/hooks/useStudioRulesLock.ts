import { useCallback, useMemo, useState } from 'react';
import {
  computeDraftRulesKey,
  forkDraftAsNewVersion,
} from '../../../utils/studio/studioRulesHash';
import type {
  StudioDraft,
  StudioMapListResponse,
} from '../../../utils/studio/studioTypes';

export function useStudioRulesLock(
  draft: StudioDraft,
  library: StudioMapListResponse,
  onForked: (forked: StudioDraft) => void,
) {
  const [baselineRulesKey, setBaselineRulesKey] = useState<string | null>(null);

  const syncBaselineFromDraft = useCallback((next: StudioDraft) => {
    setBaselineRulesKey(
      next.meta.rulesLocked ? computeDraftRulesKey(next) : null,
    );
  }, []);

  const clearBaseline = useCallback(() => setBaselineRulesKey(null), []);

  const rulesChanged = useMemo(
    () =>
      Boolean(
        draft.meta.rulesLocked &&
          baselineRulesKey &&
          computeDraftRulesKey(draft) !== baselineRulesKey,
      ),
    [baselineRulesKey, draft],
  );

  const isBlockedByLock = useCallback(
    (target: StudioDraft): boolean =>
      Boolean(
        !target.isNewUnsaved &&
          target.meta.rulesLocked &&
          baselineRulesKey &&
          computeDraftRulesKey(target) !== baselineRulesKey,
      ),
    [baselineRulesKey],
  );

  const forkAsNewVersion = useCallback(() => {
    const existingIds = new Set(
      [...library.myMaps, ...library.templates].map((m) => m.id),
    );
    setBaselineRulesKey(null);
    onForked(forkDraftAsNewVersion(draft, existingIds));
  }, [draft, library.myMaps, library.templates, onForked]);

  return {
    rulesChanged,
    syncBaselineFromDraft,
    clearBaseline,
    isBlockedByLock,
    forkAsNewVersion,
  };
}
