import { BookmarkCheck, Save, X } from 'lucide-react';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { Modal, ModalCloseButton, ModalFooter } from '../modal/Modal';
import promptStyles from '../modal/PromptDialog.module.css';
import { Button } from '../ui/Button';
import fieldStyles from '../ui/FormField.module.css';
import { Spinner } from '../ui/Spinner';

export interface SaveSandboxModalProps {
  isOpen: boolean;
  defaultName: string;
  saving: boolean;
  hasHypotheticalMoves?: boolean;
  onSave: (name: string, includeHypothetical?: boolean) => void;
  onCancel: () => void;
}

export const SaveSandboxModal: React.FC<SaveSandboxModalProps> = ({
  isOpen,
  defaultName,
  saving,
  hasHypotheticalMoves = false,
  onSave,
  onCancel,
}) => {
  const [name, setName] = useState(defaultName);
  const [includeHypothetical, setIncludeHypothetical] = useState(true);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setName(defaultName);
      setIncludeHypothetical(true);
      inputRef.current?.select();
    }
  }, [isOpen, defaultName]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName || saving) return;
    if (hasHypotheticalMoves) {
      onSave(cleanName, includeHypothetical);
    } else {
      onSave(cleanName);
    }
  };

  return (
    <Modal
      onBackdropClick={saving ? undefined : onCancel}
      onEscape={saving ? undefined : onCancel}
      isolateClicks
      cardClassName={promptStyles.card}
      backdropProps={{ 'data-testid': 'save-sandbox-modal' }}
      cardProps={{
        role: 'dialog',
        'aria-modal': true,
        'aria-labelledby': 'save-sandbox-modal-title',
      }}
    >
      <div className={promptStyles.header}>
        <div className={promptStyles.title}>
          <Save size={20} />
          <h3 id="save-sandbox-modal-title">Save Sandbox to Account</h3>
        </div>
        <ModalCloseButton
          data-testid="btn-close-save-sandbox"
          onClick={onCancel}
          disabled={saving}
          aria-label="Close"
        >
          <X size={18} />
        </ModalCloseButton>
      </div>

      <p className={promptStyles.description}>
        Save your current solo board positions, hypothetical maneuvers, and turn
        chronicle to your profile. You can resume this scenario anytime from
        your active campaigns.
      </p>

      <form onSubmit={handleSubmit} className={promptStyles.form}>
        <div className={fieldStyles.field}>
          <label htmlFor="save-sandbox-name-input">Sandbox Name</label>
          <div className={fieldStyles.inputWithIcon}>
            <BookmarkCheck size={15} className={fieldStyles.inputIcon} />
            <input
              id="save-sandbox-name-input"
              data-testid="input-sandbox-name"
              ref={inputRef}
              type="text"
              placeholder="Name your sandbox scenario"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={80}
              required
              autoFocus
              disabled={saving}
            />
          </div>
        </div>

        {hasHypotheticalMoves && (
          <div className={promptStyles.checkboxGroup}>
            <label className={promptStyles.checkboxRow}>
              <input
                type="checkbox"
                data-testid="checkbox-include-hypothetical"
                checked={includeHypothetical}
                onChange={(e) => setIncludeHypothetical(e.target.checked)}
                disabled={saving}
              />
              <span>Include hypothetical moves</span>
            </label>
            <p className={promptStyles.checkboxHint}>
              The saved sandbox won&apos;t differentiate between hypothetical
              and actual turns.
            </p>
          </div>
        )}

        <ModalFooter className={promptStyles.actions}>
          <Button
            type="submit"
            variant="primary"
            className={promptStyles.enterButton}
            data-testid="btn-confirm-save-sandbox"
            disabled={saving || !name.trim()}
          >
            {saving ? <Spinner size={14} /> : <Save size={14} />}
            <span>{saving ? 'Saving...' : 'Save Sandbox'}</span>
          </Button>
          <Button
            variant="secondary"
            data-testid="btn-cancel-save-sandbox"
            onClick={onCancel}
            disabled={saving}
          >
            Cancel
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  );
};
