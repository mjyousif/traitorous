import { Copy, FolderOpen, PlusCircle, X } from 'lucide-react';
import { cx } from '../../utils/cx';
import type { StudioMapListResponse } from '../../utils/studio/studioTypes';
import { Modal, ModalCloseButton } from '../modal/Modal';
import { Button } from '../ui/Button';
import scrollbarStyles from '../ui/Scrollbars.module.css';
import styles from './StudioLibraryModal.module.css';

export interface StudioLibraryModalProps {
  open: boolean;
  library: StudioMapListResponse;
  onClose: () => void;
  /** This and `onLoadMap` leave the dialog open: the page closes it once it goes ahead. */
  onStartTemplate: (kind: 'blank' | 'aegean', event: React.MouseEvent) => void;
  onLoadMap: (mapId: string, clone: boolean, event: React.MouseEvent) => void;
}

export function StudioLibraryModal({
  open,
  library,
  onClose,
  onStartTemplate,
  onLoadMap,
}: StudioLibraryModalProps) {
  if (!open) return null;

  return (
    <Modal
      scrim="standard"
      onBackdropClick={onClose}
      onEscape={onClose}
      cardProps={{
        role: 'dialog',
        'aria-modal': true,
        'aria-label': 'Map Studio Library',
        'data-testid': 'studio-library-modal',
      }}
    >
      <ModalCloseButton onClick={onClose} aria-label="Close map library">
        <X size={16} />
      </ModalCloseButton>
      <div className={cx(styles.libraryBody, scrollbarStyles.thin)}>
        <div>
          <h3 className={styles.sectionTitle}>Start from Starter Template</h3>
          <div className={styles.grid}>
            <div className={styles.card}>
              <div className={styles.cardTitle}>Aegean 431 BC (3 Powers)</div>
              <div className={styles.cardMeta}>
                14 provinces · coasts, seas &amp; impassable peak
              </div>
              <Button
                size="sm"
                variant="primary"
                data-testid="studio-template-aegean"
                onClick={(e) => onStartTemplate('aegean', e)}
              >
                <PlusCircle size={13} />
                <span>Use Aegean Starter</span>
              </Button>
            </div>
            <div className={styles.card}>
              <div className={styles.cardTitle}>Blank Theater (2 Powers)</div>
              <div className={styles.cardMeta}>
                6 provinces · minimal valid DATC canvas
              </div>
              <Button
                size="sm"
                variant="secondary"
                data-testid="studio-template-blank"
                onClick={(e) => onStartTemplate('blank', e)}
              >
                <PlusCircle size={13} />
                <span>Use Blank Starter</span>
              </Button>
            </div>
          </div>
        </div>

        {library.myMaps.length > 0 && (
          <div>
            <h3 className={styles.sectionTitle}>My Custom Maps</h3>
            <div className={styles.grid}>
              {library.myMaps.map((m) => (
                <div key={m.id} className={styles.card}>
                  <span
                    className={styles.badge}
                    data-public={String(m.isPublic)}
                  >
                    {m.isPublic ? 'Published' : 'Draft'}
                  </span>
                  <div className={styles.cardTitle}>{m.name}</div>
                  <div className={styles.cardMeta}>
                    {m.powerCount} powers · {m.provinceCount} provinces ·{' '}
                    {m.scCount} SCs
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={(e) => onLoadMap(m.id, false, e)}
                  >
                    <FolderOpen size={13} />
                    <span>Open Draft</span>
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div>
          <h3 className={styles.sectionTitle}>Clone Public Map Pack</h3>
          <div className={styles.grid}>
            {library.templates.map((m) => (
              <div key={m.id} className={styles.card}>
                <span className={styles.badge}>
                  {m.isBundled ? 'Official' : 'Community'}
                </span>
                <div className={styles.cardTitle}>{m.name}</div>
                <div className={styles.cardMeta}>
                  {m.powerCount} powers · {m.provinceCount} provinces ·{' '}
                  {m.scCount} SCs
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={(e) => onLoadMap(m.id, true, e)}
                >
                  <Copy size={13} />
                  <span>Clone as New Draft</span>
                </Button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}
