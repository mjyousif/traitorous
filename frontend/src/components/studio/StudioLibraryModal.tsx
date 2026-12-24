import { Copy, FolderOpen, PlusCircle } from 'lucide-react';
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
          <ModalSectionLabel>Starter templates</ModalSectionLabel>
          <div className={styles.grid}>
            <div className={styles.item}>
              <div className={styles.itemTitle}>Aegean 431 BC</div>
              <div className={styles.itemMeta}>3 powers · 14 provinces</div>
              <Button
                size="sm"
                variant="primary"
                data-testid="studio-template-aegean"
                onClick={(e) => onStartTemplate('aegean', e)}
              >
                <PlusCircle size={13} />
                <span>Use Aegean</span>
              </Button>
            </div>
            <div className={styles.item}>
              <div className={styles.itemTitle}>Blank Theater</div>
              <div className={styles.itemMeta}>2 powers · 6 provinces</div>
              <Button
                size="sm"
                variant="secondary"
                data-testid="studio-template-blank"
                onClick={(e) => onStartTemplate('blank', e)}
              >
                <PlusCircle size={13} />
                <span>Use Blank</span>
              </Button>
            </div>
          </div>
        </section>

        {library.myMaps.length > 0 && (
          <section className={styles.section}>
            <ModalSectionLabel>My maps</ModalSectionLabel>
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
                    onClick={(e) => onLoadMap(m.id, false, e)}
                  >
                    <FolderOpen size={13} />
                    <span>Open</span>
                  </Button>
                </div>
              ))}
            </div>
          </section>
        )}

        <section className={styles.section}>
          <ModalSectionLabel>Clone public map</ModalSectionLabel>
          <div className={styles.grid}>
            {library.templates.map((m) => (
              <div key={m.id} className={styles.item}>
                <div className={styles.itemTitle}>{m.name}</div>
                <div className={styles.itemMeta}>
                  {m.isBundled ? 'Official' : 'Community'} · {m.powerCount}{' '}
                  powers · {m.provinceCount} provinces
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={(e) => onLoadMap(m.id, true, e)}
                >
                  <Copy size={13} />
                  <span>Clone</span>
                </Button>
              </div>
            ))}
          </div>
        </section>
      </ModalBody>
    </Modal>
  );
}
