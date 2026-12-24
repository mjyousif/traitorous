import type React from 'react';
import type { Power, ValidationIssue } from '../../types/diplomacy';
import { Modal, ModalFooter } from '../modal/Modal';
import {
  ModalBody,
  ModalHeader,
  ModalList,
  ModalListItem,
} from '../modal/ModalPrimitives';
import { Button } from '../ui/Button';
import { Spinner } from '../ui/Spinner';

interface SanityCheckModalProps {
  isOpen: boolean;
  power: Power;
  issues: ValidationIssue[];
  finalizing?: boolean;
  onClose: () => void;
  onInspectIssue: (issue: ValidationIssue) => void;
  onConfirmFinalizeAnyway: () => void;
}

export const SanityCheckModal: React.FC<SanityCheckModalProps> = ({
  isOpen,
  issues,
  finalizing = false,
  onClose,
  onInspectIssue,
  onConfirmFinalizeAnyway,
}) => {
  if (!isOpen) return null;

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  const parts: string[] = [];
  if (errorCount > 0) {
    parts.push(`${errorCount} error${errorCount !== 1 ? 's' : ''}`);
  }
  if (warningCount > 0) {
    parts.push(`${warningCount} warning${warningCount !== 1 ? 's' : ''}`);
  }
  const summary =
    parts.length > 0
      ? parts.join(', ')
      : `${issues.length} notice${issues.length !== 1 ? 's' : ''}`;

  return (
    <Modal
      size="lg"
      phone="fit"
      onBackdropClick={onClose}
      onEscape={onClose}
      backdropProps={{ 'data-testid': 'sanity-modal-backdrop' }}
      cardProps={{
        'data-testid': 'sanity-check-modal',
        'aria-labelledby': 'sanity-check-title',
      }}
    >
      <ModalHeader
        title="Review orders before finalizing"
        titleId="sanity-check-title"
        subtitle={summary}
        onClose={onClose}
        closeLabel="Close"
        bordered
      />

      <ModalBody scrollable>
        <ModalList>
          {issues.map((issue) => {
            const tone =
              issue.severity === 'error'
                ? 'danger'
                : issue.severity === 'info'
                  ? 'info'
                  : 'warning';
            return (
              <ModalListItem
                key={issue.id}
                tone={tone}
                title={issue.title}
                description={issue.message}
                trailing={
                  <Button
                    variant="ghost"
                    size="sm"
                    data-testid="btn-sanity-inspect"
                    onClick={() => onInspectIssue(issue)}
                  >
                    Fix
                  </Button>
                }
              />
            );
          })}
        </ModalList>
      </ModalBody>

      <ModalFooter>
        <Button
          variant="secondary"
          data-testid="btn-sanity-back"
          disabled={finalizing}
          onClick={onClose}
        >
          Revise Orders
        </Button>
        <Button
          variant="caution"
          data-testid="btn-sanity-force-confirm"
          disabled={finalizing}
          onClick={onConfirmFinalizeAnyway}
        >
          {finalizing && <Spinner size={14} />}
          <span>{finalizing ? 'Finalizing…' : 'Finalize Anyway'}</span>
        </Button>
      </ModalFooter>
    </Modal>
  );
};
