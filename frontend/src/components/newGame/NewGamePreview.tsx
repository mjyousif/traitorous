import { AlertTriangle, PlusCircle } from 'lucide-react';
import type React from 'react';
import { useMemo } from 'react';
import { drawsCountries } from '../../gameOptions/options/assignment';
import { RulesSummary } from '../../gameOptions/RulesSummary';
import type { GameOptionContext } from '../../gameOptions/types';
import { useMapPackById } from '../../map/mapPackStore';
import type { AuthUser } from '../../types/diplomacy';
import { describePace, paceSettings } from '../../utils/gamePace';
import type { NewGameDraft } from '../../utils/newGameDraft';
import { startingBoard } from '../../utils/startingBoard';
import { MiniMap } from '../lobby/MiniMap';
import { Button } from '../ui/Button';
import fieldStyles from '../ui/FormField.module.css';
import { PowerFlag } from '../ui/PowerFlag';
import { Spinner } from '../ui/Spinner';
import styles from './NewGamePreview.module.css';

export interface NewGamePreviewProps {
  user: AuthUser | null;
  draft: NewGameDraft;
  context: GameOptionContext;
  /** Why the draft cannot be created yet; shown under the button. */
  problem: string | null;
  error: string | null;
  creating: boolean;
  /** The id of the form the Create button submits. */
  formId: string;
}

/**
 * The page's right-hand column: the starting board, the game at a glance, and Create. On a phone
 * the column dissolves: the board and summary lead the page and Create sits in a bar at its foot.
 */
export const NewGamePreview: React.FC<NewGamePreviewProps> = ({
  user,
  draft,
  context,
  problem,
  error,
  creating,
  formId,
}) => {
  const pack = useMapPackById(draft.mapId);
  const board = useMemo(
    () =>
      pack ? startingBoard(pack.nodes, draft.rules.inactive_powers) : null,
    [pack, draft.rules.inactive_powers],
  );
  const meta = pack?.powerMeta[draft.power];
  // In a draw the host's country is unknown until Start.
  const draws = drawsCountries(draft.rules);
  const pace = describePace(paceSettings(draft.pace));
  const blocked = Boolean(user && problem);

  return (
    <aside className={styles.aside} aria-label="Your game">
      <div className={styles.summaryCard} data-testid="new-game-preview">
        <div
          className={styles.mapFrame}
          style={
            pack
              ? {
                  aspectRatio: `${pack.manifest.viewBox.width} / ${pack.manifest.viewBox.height}`,
                }
              : undefined
          }
        >
          <MiniMap
            mapId={draft.mapId}
            board={board}
            viewerPower={draws ? undefined : draft.power}
            label="Starting board"
          />
        </div>
        <h2 className={styles.glanceTitle}>At a glance</h2>
        <dl className={styles.glance} data-testid="new-game-glance">
          <div className={styles.glanceRow}>
            <dt>Map</dt>
            <dd>
              {pack
                ? `${pack.manifest.name} · ${pack.manifest.startSeason} ${pack.manifest.startYear}`
                : '…'}
            </dd>
          </div>
          <div className={styles.glanceRow}>
            <dt>Who can join</dt>
            <dd>{draft.isPrivate ? 'Private, with a passcode' : 'Public'}</dd>
          </div>
          <div className={styles.glanceRow}>
            <dt>Pace</dt>
            <dd data-testid="new-game-glance-pace">
              <span>{pace.label}</span>
              <span className={styles.paceDetail}>{pace.detail}</span>
            </dd>
          </div>
          <div className={styles.glanceRow}>
            <dt>You play</dt>
            {draws ? (
              <dd>Drawn at Start</dd>
            ) : (
              <dd className={styles.power}>
                <PowerFlag
                  power={draft.power}
                  mapId={draft.mapId}
                  width={20}
                  height={14}
                />
                <span>{meta?.shortName ?? draft.power}</span>
              </dd>
            )}
          </div>
          <div className={styles.glanceRow}>
            <dt>Rules</dt>
            <dd>
              <RulesSummary
                rules={draft.rules}
                context={context}
                classicLabel="Classic rules"
              />
            </dd>
          </div>
        </dl>
      </div>

      <div className={styles.createBar}>
        {error && (
          <div
            className={fieldStyles.errorAlert}
            role="alert"
            data-testid="new-game-error"
          >
            <AlertTriangle size={14} />
            <span>{error}</span>
          </div>
        )}
        <Button
          type="submit"
          form={formId}
          variant="primary"
          fullWidth
          disabled={creating || blocked}
          data-testid="new-game-create"
        >
          {creating ? <Spinner size={16} /> : <PlusCircle size={16} />}
          <span>
            {creating
              ? 'Creating game…'
              : user
                ? 'Create game'
                : 'Sign in to create'}
          </span>
        </Button>
        {blocked && !error && (
          <p className={styles.problem} data-testid="new-game-problem">
            {problem}
          </p>
        )}
      </div>
    </aside>
  );
};
