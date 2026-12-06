import type React from 'react';
import { useEffect, useState } from 'react';
import { DEFAULT_MAP_ID, fetchMapManifests } from '../../../map/mapPackLoader';
import { ensureMapPackLoaded, getAllPowers } from '../../../map/mapPackStore';
import type {
  AuthUser,
  MultiplayerGameSummary,
  Power,
} from '../../../types/diplomacy';
import type { MapManifest } from '../../../types/mapPack';
import { defaultCampaignName } from '../../../utils/campaignName';

/** The Game ID and passcode a host is shown once after creating a private campaign. */
export interface CreatedPrivateCampaign {
  gameId: string;
  name: string;
  passcode: string;
  power: Power;
}

interface HostGameFormOptions {
  user: AuthUser | null;
  isOpen?: boolean;
  mapStudioEnabled?: boolean;
  initialMapId?: string | null;
  onOpenAuth: (reason?: string, tab?: 'signin' | 'signup') => void;
  onCreateGame: (
    name: string,
    power: Power,
    isPrivate?: boolean,
    passcode?: string,
    mapId?: string,
  ) => Promise<MultiplayerGameSummary | void>;
  /** The form is finished with: the game was created, or a guest was sent to sign up. */
  onDone: () => void;
}

/** The Host form's fields, its submit handler and the credentials of a new private campaign. */
export function useHostGameForm({
  user,
  isOpen = false,
  mapStudioEnabled = false,
  initialMapId = null,
  onOpenAuth,
  onCreateGame,
  onDone,
}: HostGameFormOptions) {
  const [newGameName, setNewGameName] = useState('');
  const [selectedMapId, setSelectedMapId] = useState<string>(DEFAULT_MAP_ID);
  const [availableMaps, setAvailableMaps] = useState<MapManifest[]>([]);
  const [selectedCreatePower, setSelectedCreatePower] = useState<Power>(
    () => getAllPowers()[0] ?? 'FRANCE',
  );
  const [isPrivate, setIsPrivate] = useState<boolean>(false);
  const [passcode, setPasscode] = useState<string>('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createdPrivate, setCreatedPrivate] =
    useState<CreatedPrivateCampaign | null>(null);

  useEffect(() => {
    if (!mapStudioEnabled) {
      setSelectedMapId(DEFAULT_MAP_ID);
      return;
    }
    if (initialMapId) {
      setSelectedMapId(initialMapId);
    }
  }, [initialMapId, mapStudioEnabled]);

  useEffect(() => {
    if (!isOpen || !mapStudioEnabled) {
      setAvailableMaps([]);
      return;
    }
    let cancelled = false;
    void fetchMapManifests()
      .then((list) => {
        if (!cancelled) setAvailableMaps(list);
      })
      .catch(() => {
        // Ignore offline/test fetch failures; default map stays selected
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, mapStudioEnabled]);

  const handleSelectMapId = (mapId: string) => {
    setSelectedMapId(mapId);
    void ensureMapPackLoaded(mapId)
      .then((pack) => {
        setSelectedCreatePower((prev) =>
          pack.allPowers.includes(prev) ? prev : (pack.allPowers[0] ?? prev),
        );
      })
      .catch(() => {});
  };

  const handleCreateMatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onOpenAuth(
        'Sign in or create an account to host a new multiplayer campaign.',
        'signup',
      );
      onDone();
      return;
    }

    if (isPrivate && !passcode.trim()) {
      setCreateError('Please specify a passcode for your private campaign.');
      return;
    }

    setCreating(true);
    setCreateError(null);
    try {
      const trimmedName =
        newGameName.trim() || defaultCampaignName(user.displayName);
      const trimmedPass = passcode.trim();
      const summary =
        selectedMapId && selectedMapId !== DEFAULT_MAP_ID
          ? await onCreateGame(
              trimmedName,
              selectedCreatePower,
              isPrivate,
              trimmedPass,
              selectedMapId,
            )
          : await onCreateGame(
              trimmedName,
              selectedCreatePower,
              isPrivate,
              trimmedPass,
            );

      if (isPrivate && summary && passcode.trim()) {
        setCreatedPrivate({
          gameId: summary.game_id,
          name: summary.name,
          passcode: passcode.trim(),
          power: selectedCreatePower,
        });
      }

      setNewGameName('');
      setPasscode('');
      onDone();
    } catch (err: any) {
      setCreateError(err.message || 'Failed to create campaign.');
    } finally {
      setCreating(false);
    }
  };

  return {
    /** Props for `CreateCampaignPanel`, apart from `user`. */
    panel: {
      newGameName,
      setNewGameName,
      mapStudioEnabled,
      selectedMapId,
      setSelectedMapId: handleSelectMapId,
      availableMaps,
      isPrivate,
      setIsPrivate,
      passcode,
      setPasscode,
      selectedCreatePower,
      setSelectedCreatePower,
      createError,
      creating,
      handleCreateMatch,
    },
    selectMap: handleSelectMapId,
    createdPrivate,
    closeCreatedPrivate: () => setCreatedPrivate(null),
    clearError: () => setCreateError(null),
  };
}
