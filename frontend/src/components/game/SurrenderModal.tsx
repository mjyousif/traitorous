import type React from 'react';
import { useState } from 'react';
import { getPowerMeta } from '../../map/mapPackStore';
import type { MultiplayerGameSummary, Power } from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import { turnMiddotLabel } from '../../utils/turnFormat';
import { Modal, ModalFooter } from '../modal/Modal';
import { ModalBody, ModalHeader } from '../modal/ModalPrimitives';
import { Button } from '../ui/Button';
import { PowerFlag } from '../ui/PowerFlag';
import { Spinner } from '../ui/Spinner';
import styles from './SurrenderModal.module.css';

interface SurrenderModalProps {
  isOpen: boolean;
  onClose: () => void;
  game: MultiplayerGameSummary | null;
  power: Power | null;
  onSurrender: (gameId: string, power: Power, leave: boolean) => Promise<void>;
  onReleaseSeat: (gameId: string, power: Power) => Promise<void>;
  onHideGame: (gameId: string, power: Power) => Promise<void>;
  onDeleteSandbox: (gameId: string) => Promise<void>;
}

export const SurrenderModal: React.FC<SurrenderModalProps> = ({
  isOpen,
  onClose,
  game,
  power,
  onSurrender,
  onReleaseSeat,
  onHideGame,
  onDeleteSandbox,
}) => {
  const [busyAction, setBusyAction] = useState<
    'release' | 'hide' | 'delete' | 'spectate' | 'surrender-leave' | null
  >(null);
  const loading = busyAction !== null;

  if (!isOpen || !game || !power) return null;

  const meta = getPowerMeta(power);
  const isSandbox = Boolean(game.is_sandbox);
  const isFinished =
    !isSandbox &&
    (game.status === 'completed' ||
      Boolean(game.winner) ||
      (game.draw_powers?.length ?? 0) > 0);
  const isActiveMatch = !isSandbox && !isFinished && game.status !== 'pregame';

  const runAction = async (
    action: NonNullable<typeof busyAction>,
    fn: () => Promise<void>,
  ) => {
    setBusyAction(action);
    try {
      await fn();
      onClose();
    } finally {
      setBusyAction(null);
    }
  };

  const title = isSandbox
    ? 'Delete Sandbox?'
    : isFinished
      ? 'Hide Game?'
      : isActiveMatch
        ? `Surrender ${meta.shortName}?`
        : `Release ${meta.shortName}?`;

  const subtitle = (
    <span className={styles.subtitleRow}>
      <PowerFlag
        power={power}
        width={16}
        height={11}
        className={styles.subtitleFlag}
      />
      <span>
        {game.name} · {turnMiddotLabel(game)}
      </span>
    </span>
  );

  return (
    <Modal
      scrim="emphatic"
      size="lg"
      onBackdropClick={loading ? undefined : onClose}
      onEscape={loading ? undefined : onClose}
      cardProps={{
        'data-testid': 'surrender-modal',
        'aria-labelledby': 'surrender-title',
      }}
    >
      <ModalHeader
        title={title}
        titleId="surrender-title"
        subtitle={subtitle}
        onClose={onClose}
        closeDisabled={loading}
        closeLabel="Cancel"
      />

      <ModalBody>
        {isSandbox ? (
          <p className={styles.copy}>
            Permanently deletes this saved sandbox and its history.
          </p>
        ) : isFinished ? (
          <p className={styles.copy}>
            Removes this game from your list. History and stats remain intact.
          </p>
        ) : isActiveMatch ? (
          <p className={styles.warningCopy}>
            Your units will hold in civil disorder and your seat will open to
            another player. You will not be able to rejoin this match.
          </p>
        ) : (
          <p className={styles.copy}>
            Frees {meta.shortName} for another player. You can rejoin before the
            match starts.
          </p>
        )}

        {/* Touch screens can't show button tooltips, so clarify the two surrender choices. */}
        {isActiveMatch && (
          <p
            className={cx(styles.choiceNote, 'compact-only')}
            data-testid="surrender-choice-note"
          >
            Spectate keeps you in the room as an observer; Leave returns you to
            the lobby.
          </p>
        )}
      </ModalBody>

      <ModalFooter bordered={false} align={isActiveMatch ? 'between' : 'end'}>
        <Button variant="ghost" onClick={onClose} disabled={loading}>
          Cancel
        </Button>

        {isSandbox ? (
          <Button
            variant="danger-soft"
            onClick={() =>
              runAction('delete', () => onDeleteSandbox(game.game_id))
            }
            disabled={loading}
          >
            {busyAction === 'delete' && <Spinner size={14} />}
            <span>{busyAction === 'delete' ? 'Deleting…' : 'Delete'}</span>
          </Button>
        ) : isFinished ? (
          <Button
            variant="danger-soft"
            onClick={() =>
              runAction('hide', () => onHideGame(game.game_id, power))
            }
            disabled={loading}
          >
            {busyAction === 'hide' && <Spinner size={14} />}
            <span>{busyAction === 'hide' ? 'Hiding…' : 'Hide'}</span>
          </Button>
        ) : isActiveMatch ? (
          <div className={styles.btnGroup}>
            <Button
              variant="secondary"
              onClick={() =>
                runAction('spectate', () =>
                  onSurrender(game.game_id, power, false),
                )
              }
              disabled={loading}
              title="Surrender your seat and watch as a spectator"
            >
              {busyAction === 'spectate' && <Spinner size={14} />}
              <span>
                {busyAction === 'spectate'
                  ? 'Surrendering…'
                  : 'Surrender & Spectate'}
              </span>
            </Button>
            <Button
              variant="danger-soft"
              onClick={() =>
                runAction('surrender-leave', () =>
                  onSurrender(game.game_id, power, true),
                )
              }
              disabled={loading}
              title="Surrender your seat and return to the lobby"
            >
              {busyAction === 'surrender-leave' && <Spinner size={14} />}
              <span>
                {busyAction === 'surrender-leave'
                  ? 'Leaving…'
                  : 'Surrender & Leave'}
              </span>
            </Button>
          </div>
        ) : (
          <Button
            variant="danger-soft"
            onClick={() =>
              runAction('release', () => onReleaseSeat(game.game_id, power))
            }
            disabled={loading}
          >
            {busyAction === 'release' && <Spinner size={14} />}
            <span>
              {busyAction === 'release' ? 'Releasing…' : 'Release Seat'}
            </span>
          </Button>
        )}
      </ModalFooter>
    </Modal>
  );
};
