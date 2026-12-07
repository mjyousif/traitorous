import { useEffect, useMemo, useState } from 'react';
import type { GameOptionContext } from '../../../gameOptions/types';
import { DEFAULT_MAP_ID, fetchMapManifests } from '../../../map/mapPackLoader';
import { getAllPowers, useMapPackById } from '../../../map/mapPackStore';
import type {
  AuthUser,
  GameRules,
  MultiplayerGameSummary,
  Power,
} from '../../../types/diplomacy';
import type { MapManifest } from '../../../types/mapPack';
import { defaultCampaignName } from '../../../utils/campaignName';
import {
  defaultDraft,
  draftProblem,
  forgetGameSettings,
  initialDraft,
  type NewGameDraft,
  rememberGameSettings,
  storeDraftInProgress,
} from '../../../utils/newGameDraft';

/** The link and passcode a host is shown once after creating a private game. */
export interface CreatedPrivateGame {
  gameId: string;
  name: string;
  passcode: string;
  power: Power;
}

export interface NewGameDraftOptions {
  user: AuthUser | null;
  /** A map picked in Map Studio, which the page opens on. */
  requestedMapId: string | null;
  mapStudioEnabled: boolean;
  onOpenAuth: (reason?: string, tab?: 'signin' | 'signup') => void;
  /** Creates the match; throws with the server's reason when it cannot. */
  onCreateGame: (
    draft: NewGameDraft,
  ) => Promise<MultiplayerGameSummary | undefined>;
}

/**
 * The new game page's draft: what the host has picked, the maps they may pick from, what is wrong
 * with it, and creating it. The draft starts from one in progress in this tab, else from the
 * last game's settings, else from a classic game, and only what the page offers is ever sent.
 */
export function useNewGameDraft({
  user,
  requestedMapId,
  mapStudioEnabled,
  onOpenAuth,
  onCreateGame,
}: NewGameDraftOptions) {
  const [draft, setDraft] = useState<NewGameDraft>(() =>
    initialDraft(getAllPowers(), requestedMapId),
  );
  const [maps, setMaps] = useState<MapManifest[]>([]);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdPrivate, setCreatedPrivate] =
    useState<CreatedPrivateGame | null>(null);

  useEffect(() => {
    if (!mapStudioEnabled) {
      setMaps([]);
      return;
    }
    let cancelled = false;
    void fetchMapManifests()
      .then((list) => {
        if (!cancelled) setMaps(list);
      })
      .catch(() => {
        // Offline or refused: the default map is still there to host on.
      });
    return () => {
      cancelled = true;
    };
  }, [mapStudioEnabled]);

  // A signed-in host starts with a suggested name, which they may change or re-roll.
  useEffect(() => {
    if (!user) return;
    setDraft((d) =>
      d.name ? d : { ...d, name: defaultCampaignName(user.displayName) },
    );
  }, [user?.id]);

  useEffect(() => {
    storeDraftInProgress(draft);
  }, [draft]);

  // Only a map the page can offer is used: custom maps need Map Studio, and a remembered map
  // that is gone falls back to the default.
  const mapId =
    mapStudioEnabled &&
    (maps.length === 0 || maps.some((m) => m.id === draft.mapId))
      ? draft.mapId
      : DEFAULT_MAP_ID;
  const pack = useMapPackById(mapId);
  const powers = pack?.allPowers ?? [];
  const power =
    powers.length > 0 && !powers.includes(draft.power)
      ? powers[0]
      : draft.power;

  const context: GameOptionContext = useMemo(
    () => ({ mapId, powers, hostPower: power }),
    [mapId, powers, power],
  );
  // Countries left out on another map (before the map changed) are not this map's to leave out.
  const rules = useMemo(
    () =>
      powers.length === 0
        ? draft.rules
        : {
            ...draft.rules,
            inactive_powers: draft.rules.inactive_powers.filter((p) =>
              powers.includes(p),
            ),
          },
    [draft.rules, powers],
  );
  const effective: NewGameDraft = { ...draft, mapId, power, rules };
  const problem = draftProblem(effective, context);

  const update = (change: Partial<NewGameDraft>) => {
    setError(null);
    setDraft((d) => ({ ...d, ...change }));
  };

  const submit = async () => {
    setError(null);
    if (!user) {
      onOpenAuth(
        'Sign in or create an account to host your game. Your settings stay as they are.',
        'signup',
      );
      return;
    }
    if (problem) {
      setError(problem);
      return;
    }
    setCreating(true);
    try {
      const summary = await onCreateGame(effective);
      if (!summary) return;
      rememberGameSettings(effective);
      storeDraftInProgress(null);
      if (summary.is_private) {
        setCreatedPrivate({
          gameId: summary.game_id,
          name: summary.name,
          passcode: effective.passcode.trim(),
          power,
        });
      }
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : 'Could not create the game.',
      );
    } finally {
      setCreating(false);
    }
  };

  return {
    draft: effective,
    maps,
    context,
    /** Why the draft cannot be created as it stands; null when it can. */
    problem,
    /** What went wrong on the last try to create it. */
    error,
    creating,
    createdPrivate,
    setName: (name: string) => update({ name }),
    rerollName: user
      ? () => update({ name: defaultCampaignName(user.displayName) })
      : undefined,
    setMapId: (id: string) => update({ mapId: id }),
    setPrivate: (isPrivate: boolean) => update({ isPrivate }),
    setPasscode: (passcode: string) => update({ passcode }),
    // The host's own country always plays, so picking one left out brings it back in.
    setPower: (p: Power) => {
      setError(null);
      setDraft((d) => ({
        ...d,
        power: p,
        rules: {
          ...d.rules,
          inactive_powers: d.rules.inactive_powers.filter((x) => x !== p),
        },
      }));
    },
    setRule: <K extends keyof GameRules>(key: K, value: GameRules[K]) => {
      setError(null);
      setDraft((d) => ({ ...d, rules: { ...d.rules, [key]: value } }));
    },
    /** Forgets the remembered settings and starts again from a classic game. */
    reset: () => {
      forgetGameSettings();
      setError(null);
      setDraft({
        ...defaultDraft(powers, requestedMapId ?? DEFAULT_MAP_ID),
        name: user ? defaultCampaignName(user.displayName) : '',
      });
    },
    submit,
  };
}
