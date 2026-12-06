import {
  Bell,
  LayoutGrid,
  Map as MapIcon,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useState } from 'react';
import type { DisplayPrefsSaveState } from '../../hooks/useDisplayPrefs';
import { cx } from '../../utils/cx';
import type { DisplayPrefs } from '../../utils/displayPrefs';
import { Modal, ModalCloseButton, ModalFooter } from '../modal/Modal';
import { Button } from '../ui/Button';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import {
  type DisplaySettingsCategory,
  DisplaySettingsOptions,
} from './DisplaySettingsMenu';
import styles from './DisplaySettingsModal.module.css';

const SAVE_MESSAGES: Record<DisplayPrefsSaveState, string> = {
  device: 'Saved on this device. Sign in to keep it across devices.',
  saving: 'Saving to your account…',
  account: 'Saved to your account.',
  failed: 'Couldn’t reach your account. Saved on this device.',
};

const CATEGORIES: Array<{
  id: DisplaySettingsCategory;
  label: string;
  icon: typeof LayoutGrid;
}> = [
  { id: 'interface', label: 'Interface', icon: LayoutGrid },
  { id: 'board', label: 'Board Appearance', icon: MapIcon },
  { id: 'notifications', label: 'Notifications', icon: Bell },
];

export interface DisplaySettingsModalProps {
  isOpen: boolean;
  prefs: DisplayPrefs;
  saveState: DisplayPrefsSaveState;
  onChange: (change: Partial<DisplayPrefs>) => void;
  onClose: () => void;
}

/**
 * Two-pane modal window for personal display preferences: category list on the
 * left ("Interface", "Board Appearance" and "Notifications") and live-applied settings on the right.
 */
export function DisplaySettingsModal({
  isOpen,
  prefs,
  saveState,
  onChange,
  onClose,
}: DisplaySettingsModalProps) {
  const [category, setCategory] =
    useState<DisplaySettingsCategory>('interface');

  if (!isOpen) return null;

  return (
    <Modal
      phone="fit"
      onBackdropClick={onClose}
      onEscape={onClose}
      cardClassName={styles.displayModalCard}
      backdropProps={{ 'data-testid': 'display-settings-backdrop' }}
      cardProps={{
        role: 'dialog',
        'aria-modal': true,
        'aria-labelledby': 'display-settings-title',
        'data-testid': 'display-settings-modal',
      }}
    >
      <div className={styles.displayModalHeader}>
        <div className={styles.displayModalTitleGroup}>
          <span className={styles.displayModalIcon} aria-hidden="true">
            <SlidersHorizontal size={18} />
          </span>
          <h2 id="display-settings-title" className={styles.displayModalTitle}>
            Display Settings
          </h2>
        </div>
        <ModalCloseButton
          onClick={onClose}
          aria-label="Close display settings"
          data-testid="display-settings-close"
        >
          <X size={18} />
        </ModalCloseButton>
      </div>

      <div className={styles.displayModalPanes}>
        <div
          className={styles.displayModalSidebar}
          role="tablist"
          aria-label="Display settings categories"
        >
          {CATEGORIES.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`display-tab-${id}`}
              aria-selected={category === id}
              aria-controls="display-settings-tabpanel"
              data-testid={`display-category-${id}`}
              className={styles.displayCategoryBtn}
              onClick={() => setCategory(id)}
            >
              <span className={styles.displayCategoryIcon} aria-hidden="true">
                <Icon size={16} />
              </span>
              <span>{label}</span>
            </button>
          ))}
        </div>

        <div
          id="display-settings-tabpanel"
          role="tabpanel"
          aria-labelledby={`display-tab-${category}`}
          className={cx(styles.displayModalBody, scrollbarStyles.thin)}
        >
          <DisplaySettingsOptions
            prefs={prefs}
            onChange={onChange}
            category={category}
          />
        </div>
      </div>

      <ModalFooter className={styles.displayModalFooter}>
        <p
          className={styles.displayModalStatus}
          data-state={saveState}
          role="status"
        >
          {SAVE_MESSAGES[saveState]}
        </p>
        <Button
          variant="primary"
          onClick={onClose}
          data-testid="display-settings-done"
        >
          Done
        </Button>
      </ModalFooter>
    </Modal>
  );
}
