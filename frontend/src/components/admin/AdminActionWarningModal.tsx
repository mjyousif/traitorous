import type React from 'react';
import type { AdminActionLogEntry } from '../../types/diplomacy';
import { turnLabel } from '../../utils/turnFormat';
import { Modal, ModalFooter } from '../modal/Modal';
import { Button } from '../ui/Button';
import { Spinner } from '../ui/Spinner';
import styles from './AdminActionWarningModal.module.css';

export interface AdminActionWarningModalProps {
  isOpen: boolean;
  entries: AdminActionLogEntry[];
  onAcknowledge: () => Promise<void>;
  loading?: boolean;
}

/**
 * Tells the players what the host changed (a board edit, a rollback, a clock override), on the
 * socket or when they next open the match, and records that they saw it. Plain and quiet (#504).
 */
export const AdminActionWarningModal: React.FC<
  AdminActionWarningModalProps
> = ({ isOpen, entries, onAcknowledge, loading = false }) => {
  if (!isOpen || entries.length === 0) return null;

  return (
    /* Not dismissible (no onBackdropClick / onEscape): players must press Continue. */
    <Modal
      phone="fit"
      cardClassName={styles.card}
      backdropProps={{
        'data-testid': 'admin-warning-modal-backdrop',
        role: 'dialog',
        'aria-modal': true,
        'aria-labelledby': 'admin-warning-title',
      }}
      cardProps={{ 'data-testid': 'admin-action-warning-modal' }}
    >
      <h2 id="admin-warning-title" className={styles.title}>
        The host changed this match
      </h2>
      <p className={styles.lead}>Here is what changed.</p>

      <ul className={styles.entries} data-testid="admin-warning-entries-list">
        {entries.map((entry) => (
          <li
            key={entry.id}
            className={styles.entry}
            data-testid="admin-warning-entry-card"
          >
            <p className={styles.meta}>
              {turnLabel(entry)} · {entry.actor} ·{' '}
              {new Date(entry.timestamp).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </p>
            <ul className={styles.lines}>
              {entry.summary_lines.map((line, idx) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: order is static in audit logs
                <li key={idx}>{line.replace(/^\[ADMIN OVERRIDE\] /, '')}</li>
              ))}
            </ul>
          </li>
        ))}
      </ul>

      <ModalFooter className={styles.footer}>
        <Button
          variant="primary"
          className={styles.continue}
          data-testid="admin-warning-acknowledge-btn"
          onClick={onAcknowledge}
          disabled={loading}
        >
          {loading && <Spinner size={14} />}
          <span>{loading ? 'Saving…' : 'Continue'}</span>
        </Button>
      </ModalFooter>
    </Modal>
  );
};
