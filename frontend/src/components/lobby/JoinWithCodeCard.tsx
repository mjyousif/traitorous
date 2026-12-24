import { AlertTriangle, Eye, KeyRound } from 'lucide-react';
import type React from 'react';
import { getPowerMeta } from '../../map/mapPackStore';
import type { AuthUser, Power } from '../../types/diplomacy';
import { Button } from '../ui/Button';
import fieldStyles from '../ui/FormField.module.css';
import { Panel } from '../ui/Panel';
import { Spinner } from '../ui/Spinner';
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
}) => {
  const joining = joinCodeLoading && joinCodeAction !== 'watch';
  const watching = joinCodeLoading && joinCodeAction === 'watch';
  const form = (
    <form onSubmit={handleJoinCodeSubmit} className={styles.lobbyCreateForm}>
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

      <div className={fieldStyles.field}>
        <label htmlFor="join-code-passcode">Lobby Passcode</label>
        <input
          id="join-code-passcode"
          type="text"
          placeholder="Enter lobby passcode"
          value={joinCodePasscode}
          onChange={(e) => setJoinCodePasscode(e.target.value)}
        />
      </div>

      <div className={fieldStyles.field}>
        <label>Nation to Claim</label>
        <PowerPicker selected={joinCodePower} onSelect={setJoinCodePower} />
      </div>

      {joinCodeError && (
        <div className={fieldStyles.errorAlert} data-testid="join-code-error">
          <AlertTriangle size={14} />
          <span>{joinCodeError}</span>
        </div>
      )}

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
