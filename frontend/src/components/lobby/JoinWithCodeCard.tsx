import { AlertTriangle, Eye, KeyRound, Lock, Plus } from 'lucide-react';
import type React from 'react';
import {
  getAllPowers,
  getPowerMeta,
  useMapPackById,
} from '../../map/mapPackStore';
import type {
  AuthUser,
  MultiplayerGameSummary,
  Power,
} from '../../types/diplomacy';
import { Button } from '../ui/Button';
import fieldStyles from '../ui/FormField.module.css';
import { Panel } from '../ui/Panel';
import { PowerFlag } from '../ui/PowerFlag';
import { Spinner } from '../ui/Spinner';
import previewStyles from './JoinGamePreview.module.css';
import styles from './LobbyFormCard.module.css';
import { PowerPicker } from './PowerPicker';

export interface JoinWithCodeCardProps {
  user: AuthUser | null;
  joinCodeGameId: string;
  setJoinCodeGameId: (val: string) => void;
  joinCodePasscode: string;
  setJoinCodePasscode: (val: string) => void;
  joinCodePower: Power;
  setJoinCodePower: (val: Power) => void;
  joinCodeLoading: boolean;
  joinCodeAction?: 'join' | 'watch' | null;
  joinCodeError: string | null;
  handleJoinCodeSubmit: (e: React.FormEvent) => void;
  /** Watches the match without claiming a seat (the nation picked is ignored). */
  handleWatchClick: () => void;
  /** `page` renders unboxed without the duplicate card header inside `/join`. */
  variant?: 'card' | 'page';
  /** In `page` mode, populated after the Game ID + passcode are verified. */
  unlockedSummary?: MultiplayerGameSummary | null;
  unlocking?: boolean;
  unlockError?: string | null;
  onUnlock?: () => void;
}

/** The Join Private Campaign card: a Game ID, a passcode and the country to claim. */
export const JoinWithCodeCard: React.FC<JoinWithCodeCardProps> = ({
  user,
  joinCodeGameId,
  setJoinCodeGameId,
  joinCodePasscode,
  setJoinCodePasscode,
  joinCodePower,
  setJoinCodePower,
  joinCodeLoading,
  joinCodeAction = null,
  joinCodeError,
  handleJoinCodeSubmit,
  handleWatchClick,
  variant = 'card',
  unlockedSummary = null,
  unlocking = false,
  unlockError = null,
  onUnlock,
}) => {
  const joining = joinCodeLoading && joinCodeAction !== 'watch';
  const watching = joinCodeLoading && joinCodeAction === 'watch';
  const isPage = variant === 'page';
  const needsUnlock = isPage && !unlockedSummary;
  const activeError = needsUnlock ? unlockError : joinCodeError;
  const unlockedPack = useMapPackById(unlockedSummary?.map_id);
  const unlockedPowers = unlockedSummary
    ? (unlockedPack?.allPowers ?? getAllPowers(unlockedSummary.map_id))
    : [];

  const handleSubmit = (e: React.FormEvent) => {
    if (needsUnlock) {
      e.preventDefault();
      onUnlock?.();
      return;
    }
    handleJoinCodeSubmit(e);
  };

  const form = (
    <form
      onSubmit={handleSubmit}
      className={isPage ? styles.pageForm : styles.lobbyCreateForm}
    >
      <div className={fieldStyles.field}>
        <label htmlFor="join-code-id">Game ID</label>
        <input
          id="join-code-id"
          type="text"
          placeholder="e.g. mp_3d8f2b"
          value={joinCodeGameId}
          onChange={(e) => setJoinCodeGameId(e.target.value)}
          required
        />
      </div>

      {!(isPage && unlockedSummary && !unlockedSummary.has_passcode) && (
        <div className={fieldStyles.field}>
          <label htmlFor="join-code-passcode">Passcode</label>
          <input
            id="join-code-passcode"
            type="password"
            placeholder="Private games only"
            value={joinCodePasscode}
            onChange={(e) => setJoinCodePasscode(e.target.value)}
          />
        </div>
      )}

      {!needsUnlock && (
        <div className={fieldStyles.field}>
          <label>Nation to Claim</label>
          {isPage && unlockedSummary ? (
            <div
              className={previewStyles.claimGrid}
              data-testid="private-nation-claims"
            >
              {unlockedPowers.map((power) => {
                const meta = getPowerMeta(power, unlockedSummary.map_id);
                const taken = Boolean(unlockedSummary.participants?.[power]);
                const selected = joinCodePower === power && !taken;
                return (
                  <Button
                    key={power}
                    variant="ghost"
                    className={previewStyles.claimBtn}
                    data-seat={taken ? 'taken' : 'free'}
                    data-selected={selected ? 'true' : undefined}
                    disabled={taken}
                    aria-pressed={selected}
                    onClick={() => setJoinCodePower(power)}
                    style={
                      { '--seat-color': meta.color } as React.CSSProperties
                    }
                  >
                    <span className={previewStyles.claimLeft}>
                      <PowerFlag
                        power={power}
                        mapId={unlockedSummary.map_id}
                        width={18}
                        height={12}
                      />
                      <span>{meta.shortName}</span>
                    </span>
                    <span className={previewStyles.claimStatus}>
                      {taken ? <Lock size={11} /> : <Plus size={12} />}
                    </span>
                  </Button>
                );
              })}
            </div>
          ) : (
            <PowerPicker selected={joinCodePower} onSelect={setJoinCodePower} />
          )}
        </div>
      )}

      {activeError && (
        <div className={fieldStyles.errorAlert} data-testid="join-code-error">
          <AlertTriangle size={14} />
          <span>{activeError}</span>
        </div>
      )}

      {needsUnlock ? (
        <Button
          type="submit"
          variant="primary"
          className={styles.unlockBtn}
          data-testid="join-code-unlock"
          disabled={unlocking || !joinCodeGameId.trim()}
        >
          {unlocking ? <Spinner size={15} /> : <KeyRound size={15} />}
          <span>{unlocking ? 'Unlocking...' : 'Unlock'}</span>
        </Button>
      ) : isPage ? null : (
        <>
          <button
            type="submit"
            className={styles.lobbyJoinSubmitBtn}
            disabled={joinCodeLoading || !joinCodeGameId.trim()}
          >
            {joining ? <Spinner size={15} /> : <KeyRound size={15} />}
            <span>
              {joining
                ? 'Verifying & Joining...'
                : user
                  ? `Unlock & Claim ${getPowerMeta(joinCodePower).shortName}`
                  : 'Sign In to Join Campaign'}
            </span>
          </button>
          <Button
            variant="ghost"
            data-testid="join-code-watch"
            disabled={joinCodeLoading || !joinCodeGameId.trim()}
            onClick={handleWatchClick}
          >
            {watching ? <Spinner size={15} /> : <Eye size={15} />}
            <span>{watching ? 'Opening...' : 'Watch without a seat'}</span>
          </Button>
        </>
      )}
    </form>
  );

  if (variant === 'page') {
    return <div data-testid="join-with-code-card">{form}</div>;
  }

  return (
    <Panel as="div" data-variant="join" data-testid="join-with-code-card">
      <div className={styles.lobbyCreateHeader}>
        <KeyRound size={18} />
        <h3>Join Private Campaign</h3>
      </div>
      <p className={styles.lobbyCreateDesc}>
        Have a Game ID and passcode from a host? Enter them below to claim your
        nation and join the war room, or watch the match without a seat.
      </p>
      {form}
    </Panel>
  );
};
