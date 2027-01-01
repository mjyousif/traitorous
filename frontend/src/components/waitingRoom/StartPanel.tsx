import { Hourglass, Info, Play } from 'lucide-react';
import type React from 'react';
import { useMemo } from 'react';
import { RulesSummary } from '../../gameOptions/RulesSummary';
import { sanitizeGameRules } from '../../gameOptions/registry';
import { DEFAULT_MAP_ID } from '../../map/mapPackLoader';
import { useMapPackById } from '../../map/mapPackStore';
import type {
  MultiplayerGameSummary,
  Power,
  TimerSettings,
} from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import { describePace } from '../../utils/gamePace';
import { powersInPlay } from '../../utils/powersInPlay';
import { startingBoard } from '../../utils/startingBoard';
import { drawPending, startProblem } from '../../utils/waitingRoom';
import { MiniMap } from '../lobby/MiniMap';
import preview from '../newGame/NewGamePreview.module.css';
import { Button } from '../ui/Button';
import { Spinner } from '../ui/Spinner';
import styles from './StartPanel.module.css';

export interface StartPanelProps {
  summary: MultiplayerGameSummary;
  /** The match's pace; the row waits until the board has loaded. */
  timerSettings?: TimerSettings | null;
  mySeat: Power | null;
  isHost: boolean;
  starting: boolean;
  onStart: () => void;
  /** The chat, under Start (on a phone, after the seats). */
  children?: React.ReactNode;
}

/**
 * The waiting room's right-hand column, matching `/new`'s `NewGamePreview`:
 * "At a glance", the starting board, summary details, Start for the host, and chat.
 */
export const StartPanel: React.FC<StartPanelProps> = ({
  summary,
  timerSettings = null,
  mySeat,
  isHost,
  starting,
  onStart,
  children,
}) => {
  const mapId = summary.map_id ?? DEFAULT_MAP_ID;
  const pack = useMapPackById(mapId);
  const inactive = summary.rules?.inactive_powers;
  const setup = summary.rules?.starting_forces === 'choose';
  const board = useMemo(
    () => (pack ? startingBoard(pack.nodes, inactive, setup) : null),
    [pack, inactive, setup],
  );
  const countries = pack
    ? powersInPlay(pack.allPowers, inactive).length
    : 7 - (inactive?.length ?? 0);
  const seated = Object.keys(summary.participants).length;
  const problem = startProblem(summary, countries);
  // A pool's place is not a country yet, so no piece on the board is the viewer's.
  const draws = drawPending(summary);
  const pace = timerSettings ? describePace(timerSettings) : null;
  const context = useMemo(
    () => ({
      mapId,
      powers: pack?.allPowers ?? [],
      startYear: pack?.manifest.startYear,
    }),
    [mapId, pack],
  );

  return (
    <aside className={styles.aside} aria-label="The game">
      <div className={preview.summaryCard} data-testid="waiting-room-preview">
        <h2 className={preview.glanceTitle}>At a glance</h2>
        <div
          className={cx(preview.mapFrame, styles.mapFrame)}
          style={
            pack
              ? {
                  aspectRatio: `${pack.manifest.viewBox.width} / ${pack.manifest.viewBox.height}`,
                }
              : undefined
          }
        >
          <MiniMap
            mapId={mapId}
            board={board}
            viewerPower={draws ? null : mySeat}
            stripedLand
            label="Starting board"
          />
        </div>
        <dl className={preview.glance} data-testid="waiting-room-glance">
          <div className={preview.glanceRow}>
            <dt>Map</dt>
            <dd>
              {pack
                ? `${pack.manifest.name} · ${pack.manifest.startSeason} ${pack.manifest.startYear}`
                : '…'}
            </dd>
          </div>
          <div className={preview.glanceRow}>
            <dt>Visibility</dt>
            <dd>{summary.is_private ? 'Private' : 'Public'}</dd>
          </div>
          {pace && (
            <div className={preview.glanceRow}>
              <dt>Pace</dt>
              <dd data-testid="waiting-room-pace">
                <span className={preview.paceValue}>
                  <span>{pace.label}</span>
                  {pace.detail && (
                    <span
                      className={preview.paceInfo}
                      title={pace.detail}
                      aria-label={pace.detail}
                    >
                      <Info size={13} aria-hidden="true" />
                    </span>
                  )}
                </span>
              </dd>
            </div>
          )}
          <div className={preview.glanceRow}>
            <dt>Players</dt>
            <dd data-testid="waiting-room-count">
              {seated} of {countries}
              {draws && ' signed up'}
            </dd>
          </div>
          <div className={preview.glanceRow}>
            <dt>Rules</dt>
            <dd>
              <RulesSummary
                rules={sanitizeGameRules(summary.rules)}
                context={context}
                classicLabel="Classic rules"
                plain
              />
            </dd>
          </div>
        </dl>
      </div>

      <div className={cx(preview.createBar, styles.createBar)}>
        {isHost ? (
          <>
            <Button
              variant="primary"
              fullWidth
              className={styles.startBtn}
              disabled={starting || Boolean(problem)}
              onClick={onStart}
              data-testid="waiting-room-start"
            >
              {starting ? <Spinner size={16} /> : <Play size={16} />}
              <span>{starting ? 'Starting…' : 'Start game'}</span>
            </Button>
            {problem && (
              <p
                className={preview.problem}
                data-testid="waiting-room-start-problem"
              >
                {problem}
              </p>
            )}
          </>
        ) : (
          <p className={preview.problem} data-testid="waiting-room-waiting">
            <Hourglass size={13} aria-hidden="true" />{' '}
            {summary.created_by
              ? `Waiting for ${summary.created_by} to start the game.`
              : 'Waiting for the host to start the game.'}
          </p>
        )}
      </div>
      {children}
    </aside>
  );
};
