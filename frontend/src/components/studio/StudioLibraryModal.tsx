import { FolderOpen, Globe, X } from 'lucide-react';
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
  onOpenWorldCrop?: () => void;
  onLoadMap: (mapId: string, clone: boolean) => void;
}

export function StudioLibraryModal({
  open,
  library,
  onClose,
  onOpenWorldCrop,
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
        {onOpenWorldCrop && (
          <div>
            <h3 className={styles.sectionTitle}>Start a New Map</h3>
            <div className={styles.grid}>
              <div className={styles.card}>
                <div className={styles.cardTitle}>New from World Map</div>
                <div className={styles.cardMeta}>
                  Crop real-world coastlines from Natural Earth
                </div>
                <Button
                  size="sm"
                  variant="primary"
                  data-testid="studio-template-world-crop"
                  onClick={() => {
                    onOpenWorldCrop();
                    onClose();
                  }}
                >
                  <Globe size={13} />
                  <span>Open World Crop</span>
                </Button>
              </div>
            </div>
          </div>
        )}

        <div>
          <h3 className={styles.sectionTitle}>My Custom Maps</h3>
          {library.myMaps.length > 0 ? (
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
                    onClick={() => {
                      onLoadMap(m.id, false);
                      onClose();
                    }}
                  >
                    <FolderOpen size={13} />
                    <span>Open Draft</span>
                  </Button>
                </div>
              ))}
            </div>
          ) : (
            <p className={styles.cardMeta}>
              No saved maps yet. Crop a region from World Map to create your
              first map.
            </p>
          )}
        </div>
      </div>
    </Modal>
  );
}
