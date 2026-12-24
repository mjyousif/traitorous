import { FolderOpen, Globe } from 'lucide-react';
import type { StudioMapListResponse } from '../../utils/studio/studioTypes';
import { Modal } from '../modal/Modal';
import {
  ModalBody,
  ModalHeader,
  ModalSectionLabel,
} from '../modal/ModalPrimitives';
import { Button } from '../ui/Button';
import styles from './StudioLibraryModal.module.css';

export interface StudioLibraryModalProps {
  open: boolean;
  library: StudioMapListResponse;
  onClose: () => void;
  onOpenWorldCrop: () => void;
  /** Leaves the dialog open: the page closes it once it goes ahead. */
  onLoadMap: (mapId: string, event: React.MouseEvent) => void;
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
      size="xl"
      phone="fit"
      onBackdropClick={onClose}
      onEscape={onClose}
      cardProps={{
        role: 'dialog',
        'aria-modal': true,
        'aria-label': 'Map Studio Library',
        'data-testid': 'studio-library-modal',
      }}
    >
      <ModalHeader
        title="Map library"
        onClose={onClose}
        closeLabel="Close map library"
        bordered
      />

      <ModalBody scrollable className={styles.body}>
        <section className={styles.section}>
          <ModalSectionLabel>New map</ModalSectionLabel>
          <div className={styles.grid}>
            <div className={styles.item}>
              <div className={styles.itemTitle}>Crop the world map</div>
              <div className={styles.itemMeta}>
                Pick a region and build on its real coastline
              </div>
              <Button
                size="sm"
                variant="primary"
                data-testid="studio-template-world-crop"
                onClick={onOpenWorldCrop}
              >
                <Globe size={13} />
                <span>Choose Region</span>
              </Button>
            </div>
          </div>
        </section>

        <section className={styles.section}>
          <ModalSectionLabel>My maps</ModalSectionLabel>
          {library.myMaps.length > 0 ? (
            <div className={styles.grid}>
              {library.myMaps.map((m) => (
                <div key={m.id} className={styles.item}>
                  <div className={styles.itemTitle}>{m.name}</div>
                  <div className={styles.itemMeta}>
                    {m.isPublic ? 'Published' : 'Draft'} · {m.powerCount} powers
                    · {m.provinceCount} provinces
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={(e) => onLoadMap(m.id, e)}
                  >
                    <FolderOpen size={13} />
                    <span>Open</span>
                  </Button>
                </div>
              ))}
            </div>
          ) : (
            <p className={styles.itemMeta}>No saved maps yet.</p>
          )}
        </section>
      </ModalBody>
    </Modal>
  );
}
