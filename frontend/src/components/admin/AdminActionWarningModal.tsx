import type React from 'react';
import type { AdminActionLogEntry } from '../../types/diplomacy';
import { turnLabel } from '../../utils/turnFormat';
import listStyles from '../game/SanityCheckModal.module.css';
import { Modal, ModalFooter } from '../modal/Modal';
import {
  ModalBody,
  ModalHeader,
  ModalList,
  ModalListItem,
} from '../modal/ModalPrimitives';
import { Button } from '../ui/Button';
import { Spinner } from '../ui/Spinner';

export interface AdminActionWarningModalProps {
  isOpen: boolean;
  entries: AdminActionLogEntry[];
  onAcknowledge: () => Promise<void>;
  loading?: boolean;
}

/**
 * Warns participants whenever administrator or creator actions modify a match.
 * Appears immediately via live WebSocket or upon first load/rejoin, persisting
 * acknowledgement to the server upon dismissal.
 */
export const AdminActionWarningModal: React.FC<
  AdminActionWarningModalProps
> = ({ isOpen, entries, onAcknowledge, loading = false }) => {
  if (!isOpen || entries.length === 0) return null;

  return (
    /* Intentionally non-dismissible (no onBackdropClick / onEscape): participants must click Acknowledge. */
    <Modal
      size="lg"
      phone="fit"
      backdropProps={{
        'data-testid': 'admin-warning-modal-backdrop',
      }}
      cardProps={{
        'data-testid': 'admin-action-warning-modal',
        'aria-labelledby': 'admin-warning-title',
      }}
    >
      <ModalHeader
        title="Match updated by admin"
        titleId="admin-warning-title"
        subtitle="Review the changes below before continuing."
        bordered
      />

      <ModalBody scrollable>
        <ModalList data-testid="admin-warning-entries-list">
          {entries.map((entry) => {
            const time = new Date(entry.timestamp).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            });
            return (
              <ModalListItem
                key={entry.id}
                testId="admin-warning-entry-card"
                tone="danger"
                title={turnLabel(entry)}
                meta={`${entry.actor} · ${time}`}
                description={
                  <ul className={listStyles.entryLines}>
                    {entry.summary_lines.map((line, idx) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: order is static in audit logs
                      <li key={idx}>
                        {line.startsWith('[ADMIN OVERRIDE] ')
                          ? line.replace('[ADMIN OVERRIDE] ', '')
                          : line}
                      </li>
                    ))}
                  </ul>
                }
              />
            );
          })}
        </ModalList>
      </ModalBody>

      <ModalFooter>
        <Button
          variant="danger-soft"
          data-testid="admin-warning-acknowledge-btn"
          onClick={onAcknowledge}
          disabled={loading}
        >
          {loading && <Spinner size={14} />}
          <span>{loading ? 'Saving…' : 'Acknowledge'}</span>
        </Button>
      </ModalFooter>
    </Modal>
  );
};
