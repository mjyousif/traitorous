import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '../ui/Button';
import styles from './ConfirmModal.module.css';
import { Modal, ModalFooter } from './Modal';
import { ModalBody, ModalHeader } from './ModalPrimitives';

/**
 * In-app confirmation for destructive actions.
 *
 * Browser dialogs (`window.confirm`) are not used, because once a player ticks
 * "don't allow this page to show dialogs" the browser answers `false` without
 * showing anything, and the action silently does nothing (issues #75 and #77).
 *
 * Holding Shift while clicking the action skips the confirmation, and the modal
 * says so.
 */
export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel: string;
}

interface ConfirmModalProps extends ConfirmOptions {
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  title,
  message,
  confirmLabel,
  onConfirm,
  onCancel,
}) => {
  const confirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    confirmRef.current?.focus();
  }, []);

  return (
    <Modal
      scrim="blocking"
      size="sm"
      onBackdropClick={onCancel}
      onEscape={onCancel}
      cardProps={{
        role: 'alertdialog',
        'aria-modal': true,
        'aria-labelledby': 'confirm-modal-title',
        'aria-describedby': 'confirm-modal-message',
      }}
    >
      <ModalHeader
        title={title}
        titleId="confirm-modal-title"
        headingAs="h3"
        onClose={onCancel}
        closeLabel="Cancel"
      />
      <ModalBody>
        <p id="confirm-modal-message" className={styles.message}>
          {message}
        </p>
        <p className={styles.tip}>
          Hold <kbd>Shift</kbd> while clicking to skip.
        </p>
      </ModalBody>
      <ModalFooter bordered={false}>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          ref={confirmRef}
          variant="danger-soft"
          data-testid="btn-confirm-modal-confirm"
          onClick={onConfirm}
        >
          {confirmLabel}
        </Button>
      </ModalFooter>
    </Modal>
  );
};

/** True when the click that started an action should skip the confirmation. */
export const skipsConfirmation = (
  event?: { shiftKey?: boolean } | null,
): boolean => Boolean(event?.shiftKey);

/**
 * `confirm(options, event)` resolves `true` at once when Shift was held during
 * `event`, otherwise it opens the modal and resolves with the player's answer.
 * Render `confirmModal` somewhere in the component.
 */
export function useConfirm() {
  const [pending, setPending] = useState<{
    options: ConfirmOptions;
    resolve: (ok: boolean) => void;
  } | null>(null);

  const confirm = useCallback(
    (
      options: ConfirmOptions,
      event?: { shiftKey?: boolean } | null,
    ): Promise<boolean> => {
      if (skipsConfirmation(event)) return Promise.resolve(true);
      return new Promise<boolean>((resolve) => {
        setPending((prev) => {
          // A second request replaces the first, which counts as cancelled.
          prev?.resolve(false);
          return { options, resolve };
        });
      });
    },
    [],
  );

  const answer = useCallback((ok: boolean) => {
    setPending((prev) => {
      prev?.resolve(ok);
      return null;
    });
  }, []);
  const onConfirm = useCallback(() => answer(true), [answer]);
  const onCancel = useCallback(() => answer(false), [answer]);

  const confirmModal = pending ? (
    <ConfirmModal
      {...pending.options}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  ) : null;

  return { confirm, confirmModal };
}
