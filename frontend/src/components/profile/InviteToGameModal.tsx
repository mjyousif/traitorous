import { Check, Copy, Plus, UserPlus, X } from 'lucide-react';
import type React from 'react';
import { useCopyFeedback } from '../../hooks/useCopyFeedback';
import { getAllPowers } from '../../map/mapPackStore';
import type { MultiplayerGameSummary } from '../../types/diplomacy';
import { gameLink } from '../../utils/gameRoute';
import { powersInPlay } from '../../utils/powersInPlay';
import { Modal, ModalCloseButton } from '../modal/Modal';
import { Button } from '../ui/Button';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import styles from './InviteToGameModal.module.css';

/** The match's seat total; the fallback covers a summary without `max_players`. */
const seatTotal = (g: MultiplayerGameSummary): number =>
  g.max_players ??
  powersInPlay(getAllPowers(g.map_id), g.rules?.inactive_powers).length;

export interface InviteToGameModalProps {
  isOpen: boolean;
  targetDisplayName: string;
  myGames: MultiplayerGameSummary[];
  onClose: () => void;
  onHostNewGame: () => void;
}

export const InviteToGameModal: React.FC<InviteToGameModalProps> = ({
  isOpen,
  targetDisplayName,
  myGames,
  onClose,
  onHostNewGame,
}) => {
  const { copied, copy } = useCopyFeedback();

  if (!isOpen) return null;

  const openGames = myGames.filter(
    (g) =>
      !g.is_sandbox &&
      !g.is_draft &&
      g.status !== 'completed' &&
      Object.keys(g.participants).length < seatTotal(g),
  );

  return (
    <Modal
      scrim="raised"
      phone="scroll"
      onBackdropClick={onClose}
      onEscape={onClose}
      cardClassName={styles.inviteModalCard}
      cardProps={{
        'data-testid': 'invite-to-game-modal',
        role: 'dialog',
        'aria-modal': true,
        'aria-labelledby': 'invite-modal-title',
      }}
    >
      <div className={styles.inviteModalHeader}>
        <div className={styles.inviteModalTitleRow}>
          <UserPlus size={18} className={styles.goldAccent} />
          <h2 id="invite-modal-title">Invite {targetDisplayName}</h2>
        </div>
        <ModalCloseButton onClick={onClose} aria-label="Close invite modal">
          <X size={18} />
        </ModalCloseButton>
      </div>

      <p className={styles.inviteModalDesc}>
        Copy a direct campaign link for an open room, or host a new match to
        invite {targetDisplayName} into.
      </p>

      <div className={`${styles.inviteList} ${scrollbarStyles.thin}`}>
        {openGames.length === 0 ? (
          <div className={styles.emptyBox}>
            You don&apos;t have any open campaigns with free seats right now.
          </div>
        ) : (
          openGames.map((g) => {
            const seatsUsed = Object.keys(g.participants).length;
            const isCopied = copied === g.game_id;
            return (
              <div key={g.game_id} className={styles.inviteRow}>
                <div className={styles.inviteRowInfo}>
                  <span className={styles.inviteRowName}>{g.name}</span>
                  <span className={styles.inviteRowMeta}>
                    {seatsUsed}/{seatTotal(g)} seats · {g.season} {g.year}
                  </span>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void copy(g.game_id, gameLink(g.game_id))}
                >
                  {isCopied ? <Check size={13} /> : <Copy size={13} />}
                  <span>{isCopied ? 'Copied' : 'Copy Link'}</span>
                </Button>
              </div>
            );
          })
        )}
      </div>

      <div className={styles.inviteModalFooter}>
        <Button
          variant="primary"
          onClick={() => {
            onClose();
            onHostNewGame();
          }}
          data-testid="invite-host-new-btn"
        >
          <Plus size={15} />
          <span>Host New Campaign</span>
        </Button>
      </div>
    </Modal>
  );
};
