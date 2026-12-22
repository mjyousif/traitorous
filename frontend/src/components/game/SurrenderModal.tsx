import { Flag, LogOut, ShieldAlert, Trash2, X } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { getPowerMeta } from '../../map/mapPackStore';
import type { MultiplayerGameSummary, Power } from '../../types/diplomacy';
import { cx } from '../../utils/cx';
import { turnMiddotLabel } from '../../utils/turnFormat';
import { Modal, ModalCloseButton, ModalFooter } from '../modal/Modal';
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

  const handleSurrenderAndLeave = async () => {
    setBusyAction('surrender-leave');
    try {
      await onSurrender(game.game_id, power, true);
      onClose();
    } finally {
      setBusyAction(null);
    }
  };

  const handleSurrenderSpectate = async () => {
    setBusyAction('spectate');
    try {
      await onSurrender(game.game_id, power, false);
      onClose();
    } finally {
      setBusyAction(null);
    }
  };

  const handleReleaseSeat = async () => {
    setBusyAction('release');
    try {
      await onReleaseSeat(game.game_id, power);
      onClose();
    } finally {
      setBusyAction(null);
    }
  };

  const handleHideGame = async () => {
    setBusyAction('hide');
    try {
      await onHideGame(game.game_id, power);
      onClose();
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteSandbox = async () => {
    setBusyAction('delete');
    try {
      await onDeleteSandbox(game.game_id);
      onClose();
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <Modal
      scrim="emphatic"
      onBackdropClick={loading ? undefined : onClose}
      onEscape={loading ? undefined : onClose}
      cardClassName={styles.surrenderModalCard}
      cardProps={{
        'data-testid': 'surrender-modal',
        'aria-labelledby': 'surrender-title',
      }}
    >
      {/* Modal Header */}
      <div className={styles.surrenderModalHeader}>
        <div className={styles.surrenderHeaderTitleGroup}>
          <div
            className={styles.surrenderHazardBadge}
            data-variant={isSandbox ? 'trash' : 'flag'}
          >
            {isSandbox ? (
              <Trash2 size={24} />
            ) : isActiveMatch ? (
              <Flag size={24} />
            ) : (
              <LogOut size={24} />
            )}
          </div>
          <div>
            <div className={styles.surrenderOverline}>
              {isSandbox
                ? 'TACTICAL SANDBOX REMOVAL'
                : isFinished
                  ? 'HIDE FINISHED CAMPAIGN'
                  : isActiveMatch
                    ? 'SURRENDER SOVEREIGN COMMAND'
                    : 'VACATE POWER IN LOBBY'}
            </div>
            <h2 id="surrender-title" className={styles.surrenderMainTitle}>
              {isSandbox
                ? `Delete "${game.name}"?`
                : isFinished
                  ? `Hide "${game.name}" from My Games?`
                  : isActiveMatch
                    ? `Surrender & Leave ${meta.shortName}?`
                    : `Release ${meta.shortName} in Lobby?`}
            </h2>
          </div>
        </div>
        <ModalCloseButton onClick={onClose} disabled={loading}>
          <X size={18} />
        </ModalCloseButton>
      </div>

      {/* Campaign & Power Identity Chip */}
      <div
        className={styles.surrenderPowerBanner}
        style={{
          borderColor: meta.color,
          backgroundColor: meta.lightBg,
        }}
      >
        <div className={styles.surrenderPowerCrest}>
          <PowerFlag power={power} width={42} height={28} />
        </div>
        <div className={styles.surrenderPowerInfo}>
          <strong style={{ color: meta.color }}>
            {meta.name} ({meta.shortName})
          </strong>
          <span className={styles.surrenderCampaignName}>
            Campaign: <strong>{game.name}</strong> ({turnMiddotLabel(game)})
          </span>
        </div>
      </div>

      {/* Warning Explanations */}
      <div className={styles.surrenderBodyContent}>
        {isSandbox ? (
          <p>
            Are you sure you want to remove this saved tactical study from your
            profile? All recorded movements, pre-moves, and scenarios in this
            saved game will be permanently deleted.
          </p>
        ) : isFinished ? (
          <p>
            This campaign has finished. Hiding it removes it from your My Games
            list while keeping its board, history, and your career stats intact.
          </p>
        ) : isActiveMatch ? (
          <div className={styles.surrenderConsequencesBox}>
            <div className={styles.consequenceItem}>
              <ShieldAlert size={18} className={styles.warnIcon} />
              <div>
                <strong>Forces Enter Civil Disorder:</strong>
                <p>
                  All military units under {meta.shortName}&apos;s flag will
                  immediately stand down to <code>HOLD</code> orders. Any
                  explicit attack plans or supports will be discarded.
                </p>
              </div>
            </div>
            <div className={styles.consequenceItem}>
              <LogOut size={18} className={styles.warnIcon} />
              <div>
                <strong>Surrender Is Final:</strong>
                <p>
                  Your seat in {meta.shortName} will be freed for another envoy
                  to claim, and you will become a spectator and cannot take a
                  seat in this match again.
                </p>
              </div>
            </div>
          </div>
        ) : (
          <p>
            This campaign has not commenced yet. Releasing your seat will free{' '}
            <strong>{meta.shortName}</strong> so another diplomat can claim it.
            You can re-join at any time before the campaign begins if seats
            remain open.
          </p>
        )}
      </div>

      {/* Modal Actions */}
      <ModalFooter className={styles.surrenderModalFooter}>
        <Button variant="secondary" onClick={onClose} disabled={loading}>
          Cancel &amp; Keep Position
        </Button>

        {isSandbox ? (
          <Button
            variant="danger"
            onClick={handleDeleteSandbox}
            disabled={loading}
          >
            {busyAction === 'delete' ? (
              <Spinner size={15} />
            ) : (
              <Trash2 size={15} />
            )}
            <span>
              {busyAction === 'delete' ? 'Deleting...' : 'Delete Saved Study'}
            </span>
          </Button>
        ) : isFinished ? (
          <Button variant="danger" onClick={handleHideGame} disabled={loading}>
            {busyAction === 'hide' ? (
              <Spinner size={15} />
            ) : (
              <LogOut size={15} />
            )}
            <span>
              {busyAction === 'hide' ? 'Hiding...' : 'Hide from My Games'}
            </span>
          </Button>
        ) : isActiveMatch ? (
          <div className={styles.surrenderBtnGroup}>
            <Button
              variant="secondary"
              onClick={handleSurrenderSpectate}
              disabled={loading}
              title="Concede command to Civil Disorder, free your seat, and watch as a spectator"
            >
              {busyAction === 'spectate' ? (
                <Spinner size={14} />
              ) : (
                <Flag size={14} />
              )}
              <span>
                {busyAction === 'spectate'
                  ? 'Surrendering...'
                  : 'Surrender (Spectate)'}
              </span>
            </Button>
            <Button
              variant="danger"
              onClick={handleSurrenderAndLeave}
              disabled={loading}
              title="Surrender command to Civil Disorder and return to the main lobby"
            >
              {busyAction === 'surrender-leave' ? (
                <Spinner size={15} />
              ) : (
                <LogOut size={15} />
              )}
              <span>
                {busyAction === 'surrender-leave'
                  ? 'Processing...'
                  : 'Surrender & Leave Game'}
              </span>
            </Button>
          </div>
        ) : (
          <Button
            variant="danger"
            onClick={handleReleaseSeat}
            disabled={loading}
          >
            {busyAction === 'release' ? (
              <Spinner size={15} />
            ) : (
              <LogOut size={15} />
            )}
            <span>
              {busyAction === 'release' ? 'Releasing...' : 'Release Seat'}
            </span>
          </Button>
        )}

        {/* Touch screens can't show the buttons' tooltips, so the difference is spelled out. */}
        {isActiveMatch && (
          <p
            className={cx(styles.surrenderChoiceNote, 'compact-only')}
            data-testid="surrender-choice-note"
          >
            Both hand your units to Civil Disorder. Spectate keeps you in the
            room as an observer; Leave returns you to the lobby.
          </p>
        )}
      </ModalFooter>
    </Modal>
  );
};
