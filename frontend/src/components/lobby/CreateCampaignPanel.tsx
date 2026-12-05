import { AlertTriangle, Globe, Lock, PlusCircle } from 'lucide-react';
import type React from 'react';
import { getPowerMeta, useMapPackById } from '../../map/mapPackStore';
import type { AuthUser, Power } from '../../types/diplomacy';
import type { MapManifest } from '../../types/mapPack';
import { Button } from '../ui/Button';
import fieldStyles from '../ui/FormField.module.css';
import { Spinner } from '../ui/Spinner';
import styles from './LobbyFormCard.module.css';
import { PowerPicker } from './PowerPicker';

export interface CreateCampaignPanelProps {
  user: AuthUser | null;
  newGameName: string;
  setNewGameName: (val: string) => void;
  mapStudioEnabled?: boolean;
  selectedMapId?: string;
  setSelectedMapId?: (val: string) => void;
  availableMaps?: MapManifest[];
  isPrivate: boolean;
  setIsPrivate: (val: boolean) => void;
  passcode: string;
  setPasscode: (val: string) => void;
  selectedCreatePower: Power;
  setSelectedCreatePower: (val: Power) => void;
  createError: string | null;
  creating: boolean;
  handleCreateMatch: (e: React.FormEvent) => void;
}

/** The Host New Multiplayer Game card: name, map theater, public or private, passcode, country. */
export const CreateCampaignPanel: React.FC<CreateCampaignPanelProps> = ({
  user,
  newGameName,
  setNewGameName,
  mapStudioEnabled = false,
  selectedMapId,
  setSelectedMapId,
  availableMaps = [],
  isPrivate,
  setIsPrivate,
  passcode,
  setPasscode,
  selectedCreatePower,
  setSelectedCreatePower,
  createError,
  creating,
  handleCreateMatch,
}) => {
  const showMapTheater =
    mapStudioEnabled && availableMaps.length > 0 && Boolean(setSelectedMapId);
  const chosenPack = useMapPackById(showMapTheater ? selectedMapId : undefined);
  const chosenPowerMeta =
    chosenPack?.powerMeta[selectedCreatePower] ??
    getPowerMeta(selectedCreatePower);

  return (
    <div className={styles.lobbyCreateCard} data-testid="create-campaign-card">
      <div className={styles.lobbyCreateHeader}>
        <PlusCircle size={18} />
        <h3>Host New Multiplayer Game</h3>
      </div>
      <p className={styles.lobbyCreateDesc}>
        {showMapTheater
          ? 'Create a new campaign on the 1901 European theater or a published custom map as a public match or private passcode game.'
          : 'Create a new campaign on the 1901 European theater as a public match or private passcode game.'}
      </p>

      <form onSubmit={handleCreateMatch} className={styles.lobbyCreateForm}>
        <div className={fieldStyles.field}>
          <label htmlFor="new-game-name">Campaign Name</label>
          <input
            id="new-game-name"
            type="text"
            placeholder="e.g. Congress of Vienna #42"
            value={newGameName}
            onChange={(e) => setNewGameName(e.target.value)}
          />
        </div>

        {showMapTheater && setSelectedMapId && (
          <div className={fieldStyles.field}>
            <label htmlFor="host-map-select">Map Theater</label>
            <select
              id="host-map-select"
              data-testid="host-map-select"
              value={selectedMapId ?? availableMaps[0].id}
              onChange={(e) => setSelectedMapId(e.target.value)}
            >
              {availableMaps.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.startSeason} {m.startYear})
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Public vs Private Campaign Toggle */}
        <div className={fieldStyles.field}>
          <label>Campaign Access</label>
          <div className={styles.privacyToggleRow}>
            <button
              type="button"
              data-active={!isPrivate ? 'true' : undefined}
              className={styles.privacyToggleBtn}
              onClick={() => {
                setIsPrivate(false);
                setPasscode('');
              }}
            >
              <Globe size={13} />
              <span>Public Lobby</span>
            </button>
            <button
              type="button"
              data-active={isPrivate ? 'true' : undefined}
              className={styles.privacyToggleBtn}
              onClick={() => setIsPrivate(true)}
            >
              <Lock size={13} />
              <span>Private (Passcode)</span>
            </button>
          </div>
        </div>

        {isPrivate && (
          <div className={fieldStyles.field}>
            <label htmlFor="private-passcode">Campaign Passcode / PIN</label>
            <input
              id="private-passcode"
              type="text"
              placeholder="Enter secret passcode (e.g. Vienna1901)"
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              required={isPrivate}
            />
            <span className={styles.fieldHint}>
              Players will need to enter this passcode to join your private
              campaign.
            </span>
          </div>
        )}

        <div className={fieldStyles.field}>
          <label>Pick Your Sovereign Country</label>
          <PowerPicker
            selected={selectedCreatePower}
            onSelect={setSelectedCreatePower}
            mapId={showMapTheater ? selectedMapId : undefined}
          />
        </div>

        {createError && (
          <div
            className={fieldStyles.errorAlert}
            data-testid="create-campaign-error"
          >
            <AlertTriangle size={14} />
            <span>{createError}</span>
          </div>
        )}

        <Button type="submit" variant="primary" disabled={creating}>
          {creating ? <Spinner size={16} /> : <PlusCircle size={16} />}
          <span>
            {creating
              ? 'Creating Campaign...'
              : user
                ? `Create ${isPrivate ? 'Private' : ''} & Play as ${chosenPowerMeta.shortName}`
                : 'Sign In to Host Campaign'}
          </span>
        </Button>
      </form>
    </div>
  );
};
