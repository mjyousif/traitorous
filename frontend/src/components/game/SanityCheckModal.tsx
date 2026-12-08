import { X } from 'lucide-react';
import type React from 'react';
import { useOptionalMapPack } from '../../map/mapPackStore';
import type { Power, ValidationIssue } from '../../types/diplomacy';
import { Modal, ModalCloseButton, ModalFooter } from '../modal/Modal';
import { Button } from '../ui/Button';
import { Spinner } from '../ui/Spinner';
import styles from './SanityCheckModal.module.css';
import { groupIssues, listNames, sanityTitle } from './sanityGroups';

interface SanityCheckModalProps {
  isOpen: boolean;
  power: Power;
  issues: ValidationIssue[];
  finalizing?: boolean;
  onClose: () => void;
  onInspectIssue: (issue: ValidationIssue) => void;
  onConfirmFinalizeAnyway: () => void;
}

/**
 * Asked before finalizing orders the validator has doubts about: what is wrong, grouped by kind,
 * with a Fix for each place, then Go back or Finalize anyway. Plain words and a quiet card (#504).
 */
export const SanityCheckModal: React.FC<SanityCheckModalProps> = ({
  isOpen,
  issues,
  finalizing = false,
  onClose,
  onInspectIssue,
  onConfirmFinalizeAnyway,
}) => {
  const provinces = useOptionalMapPack()?.nodes.provinces;
  if (!isOpen) return null;

  const hasErrors = issues.some((i) => i.severity === 'error');
  const placeOf = (issue: ValidationIssue) => {
    const id = issue.provinces[0];
    return id ? (provinces?.[id]?.name ?? id) : issue.title;
  };

  return (
    <Modal
      phone="fit"
      onBackdropClick={onClose}
      onEscape={onClose}
      cardClassName={styles.sanityModalCard}
      backdropProps={{ 'data-testid': 'sanity-modal-backdrop' }}
      cardProps={{
        'data-testid': 'sanity-check-modal',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-labelledby': 'sanity-modal-title',
      }}
    >
      <div className={styles.sanityModalHeader}>
        <h2 id="sanity-modal-title" className={styles.sanityTitle}>
          {sanityTitle(issues)}
        </h2>
        <ModalCloseButton onClick={onClose} aria-label="Close">
          <X size={16} />
        </ModalCloseButton>
      </div>
      <p className={styles.sanityLead}>
        {hasErrors
          ? 'Orders that cannot be carried out will hold.'
          : 'Your orders will resolve as they are.'}
      </p>

      <ul className={styles.sanityGroups}>
        {groupIssues(issues).map((group) => (
          <li
            key={`${group.severity}-${group.code}`}
            className={styles.sanityGroup}
            data-severity={group.severity}
            data-testid="sanity-issue-group"
          >
            <p className={styles.sanityGroupText}>
              <strong>{group.title}</strong>
              {group.issues.length === 1
                ? `: ${group.issues[0].message}`
                : `: ${listNames(group.issues.map(placeOf))}.`}
            </p>
            <div className={styles.sanityFixes}>
              {group.issues.map((issue) => (
                <Button
                  key={issue.id}
                  variant="ghost"
                  size="sm"
                  className={styles.sanityFix}
                  data-testid="btn-sanity-inspect"
                  title="Show this order on the map"
                  onClick={() => onInspectIssue(issue)}
                >
                  {group.issues.length === 1 ? 'Fix' : `Fix ${placeOf(issue)}`}
                </Button>
              ))}
            </div>
          </li>
        ))}
      </ul>

      <ModalFooter className={styles.sanityModalFooter}>
        <Button
          variant="secondary"
          data-testid="btn-sanity-back"
          disabled={finalizing}
          onClick={onClose}
        >
          Go back
        </Button>
        <Button
          variant={hasErrors ? 'danger' : 'primary'}
          className={styles.sanityConfirm}
          data-testid="btn-sanity-force-confirm"
          disabled={finalizing}
          onClick={onConfirmFinalizeAnyway}
        >
          {finalizing && <Spinner size={14} />}
          <span>{finalizing ? 'Finalizing…' : 'Finalize anyway'}</span>
        </Button>
      </ModalFooter>
    </Modal>
  );
};
