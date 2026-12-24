import { Check, Copy, Plus } from 'lucide-react';
import type React from 'react';
import { useCopyFeedback } from '../../hooks/useCopyFeedback';
import { getAllPowers } from '../../map/mapPackStore';
import type { MultiplayerGameSummary } from '../../types/diplomacy';
import { gameLink } from '../../utils/gameRoute';
import { powersInPlay } from '../../utils/powersInPlay';
import { Modal, ModalFooter } from '../modal/Modal';
import {
  ModalBody,
  ModalHeader,
  ModalList,
  ModalListItem,
} from '../modal/ModalPrimitives';
import { Button } from '../ui/Button';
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
      size="md"
      phone="scroll"
      onBackdropClick={onClose}
      onEscape={onClose}
      cardProps={{
        'data-testid': 'invite-to-game-modal',
        role: 'dialog',
        'aria-modal': true,
        'aria-labelledby': 'invite-modal-title',
      }}
    >
      <ModalHeader
        title={`Invite ${targetDisplayName}`}
        titleId="invite-modal-title"
        subtitle="Share a link to an open game, or start a new one."
        onClose={onClose}
        closeLabel="Close invite modal"
        bordered
      />

      <ModalBody scrollable>
        {openGames.length === 0 ? (
          <p className={styles.empty}>No open games with free seats.</p>
        ) : (
          <ModalList>
            {openGames.map((g) => {
              const seatsUsed = Object.keys(g.participants).length;
              const isCopied = copied === g.game_id;
              return (
                <ModalListItem
                  key={g.game_id}
                  title={g.name}
                  description={`${seatsUsed}/${seatTotal(g)} seats · ${g.season} ${g.year}`}
                  trailing={
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void copy(g.game_id, gameLink(g.game_id))}
                    >
                      {isCopied ? <Check size={13} /> : <Copy size={13} />}
                      <span>{isCopied ? 'Copied' : 'Copy Link'}</span>
                    </Button>
                  }
                />
              );
            })}
          </ModalList>
        )}
      </ModalBody>

      <ModalFooter>
        <Button
          variant="primary"
          onClick={() => {
            onClose();
            onHostNewGame();
          }}
          data-testid="invite-host-new-btn"
        >
          <Plus size={14} />
          <span>New Game</span>
        </Button>
      </ModalFooter>
    </Modal>
  );
};
