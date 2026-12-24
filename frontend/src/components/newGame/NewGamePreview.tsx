import { AlertTriangle, Info } from 'lucide-react';
import type React from 'react';
import { useMemo } from 'react';
import { RulesSummary } from '../../gameOptions/RulesSummary';
import type { GameOptionContext } from '../../gameOptions/types';
import { useMapPackById } from '../../map/mapPackStore';
import { describePace, paceSettings } from '../../utils/gamePace';
import type { NewGameDraft } from '../../utils/newGameDraft';
import { startingBoard } from '../../utils/startingBoard';
import { MiniMap } from '../lobby/MiniMap';
import fieldStyles from '../ui/FormField.module.css';
import styles from './NewGamePreview.module.css';

export interface NewGamePreviewProps {
  draft: NewGameDraft;
  context: GameOptionContext;
  error: string | null;
}

/**
 * The page's right-hand column: "At a glance", the starting board, and summary details.
 * On a phone the column dissolves and leads the page.
 */
export const NewGamePreview: React.FC<NewGamePreviewProps> = ({
  draft,
  context,
  error,
}) => {
  const pack = useMapPackById(draft.mapId);
  const setup = draft.rules.starting_forces === 'choose';
  const board = useMemo(
    () =>
      pack
        ? startingBoard(pack.nodes, draft.rules.inactive_powers, setup)
        : null,
    [pack, draft.rules.inactive_powers, setup],
  );
  const pace = describePace(paceSettings(draft.pace));

  return (
    <aside className={styles.aside} aria-label="Your game">
      <div className={styles.summaryCard} data-testid="new-game-preview">
        <h2 className={styles.glanceTitle}>At a glance</h2>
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
            stripedLand
            label="Starting board"
          />
        </div>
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
            <dt>Visibility</dt>
            <dd>{draft.isPrivate ? 'Private' : 'Public'}</dd>
          </div>
          <div className={styles.glanceRow}>
            <dt>Pace</dt>
            <dd data-testid="new-game-glance-pace">
              <span className={styles.paceValue}>
                <span>{pace.label}</span>
                {pace.detail && (
                  <span
                    className={styles.paceInfo}
                    title={pace.detail}
                    aria-label={pace.detail}
                  >
                    <Info size={13} aria-hidden="true" />
                  </span>
                )}
              </span>
            </dd>
          </div>
          <div className={styles.glanceRow}>
            <dt>Rules</dt>
            <dd>
              <RulesSummary
                rules={draft.rules}
                context={context}
                classicLabel="Classic rules"
                plain
              />
            </dd>
          </div>
        </dl>
      </div>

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
    </aside>
  );
};
