import { RotateCcw, Trash2, Upload } from 'lucide-react';
import type { ArtLayerRef } from '../../../types/mapPack';
import { cx } from '../../../utils/cx';
import {
  bakeSvgFileToWebp,
  isSvgFile,
} from '../../../utils/studio/bakeSvgBackground';
import type { StudioDraft } from '../../../utils/studio/studioTypes';
import { Button } from '../../ui/Button';
import fieldStyles from '../../ui/FormField.module.css';
import scrollbarStyles from '../../ui/Scrollbars.module.css';
import { ART_UPLOADS_OFF_NOTE } from './artUploadsNote';
import { NumberInput } from './NumberInput';
import styles from './StudioInspector.module.css';

export interface ArtInspectorProps {
  draft: StudioDraft;
  onCommitDraft: (
    updater: (prev: StudioDraft) => StudioDraft,
    options?: {
      recordUndo?: boolean;
      syncEdges?: boolean;
      coalesceKey?: string;
    },
  ) => void;
  onUploadArtFile: (
    assetPath: string,
    file: File,
  ) => Promise<ArtLayerRef | null>;
  /** False when the server refuses art uploads (hosted with no DMCA agent). */
  uploadsEnabled?: boolean;
}

const BLEND_MODES = [
  '',
  'multiply',
  'overlay',
  'soft-light',
  'screen',
  'darken',
];

export function ArtInspector({
  draft,
  onCommitDraft,
  onUploadArtFile,
  uploadsEnabled = false,
}: ArtInspectorProps) {
  const art = draft.manifest.layers.art;
  const renderNative = draft.style.theme.renderNativeBorders ?? !art.foreground;

  const updateLayerRef = (
    slot: 'background' | 'foreground' | 'defs',
    ref: ArtLayerRef | undefined,
    coalesceKey?: string,
  ) => {
    onCommitDraft(
      (prev) => ({
        ...prev,
        manifest: {
          ...prev.manifest,
          layers: {
            ...prev.manifest.layers,
            art: {
              ...prev.manifest.layers.art,
              [slot]: ref,
            },
          },
        },
      }),
      { coalesceKey },
    );
  };

  const handleUpload = async (
    slot: 'background' | 'foreground' | 'defs',
    file: File | undefined,
  ) => {
    if (!file) return;
    let uploadFile = file;
    if (slot === 'background' && isSvgFile(file)) {
      uploadFile = await bakeSvgFileToWebp(file, draft.manifest.viewBox);
    }
    const ext = uploadFile.name.toLowerCase().endsWith('.png')
      ? '.png'
      : uploadFile.name.toLowerCase().endsWith('.webp')
        ? '.webp'
        : '.svg';
    const ref = await onUploadArtFile(`${slot}${ext}`, uploadFile);
    if (ref) updateLayerRef(slot, ref);
  };

  const renderSlotControls = (
    slot: 'background' | 'foreground',
    label: string,
    ref: ArtLayerRef | undefined,
  ) => (
    <div className={styles.sectionCard}>
      <h3 className={styles.sectionTitle}>{label}</h3>
      <p className={styles.mutedHint}>
        {slot === 'background'
          ? 'Uploaded SVGs are baked to 2× WebP for smooth pan and zoom.'
          : 'Keep foreground crisp as live SVG without <filter> elements.'}
      </p>
      {uploadsEnabled ? (
        <label className={styles.fileDropLabel}>
          <Upload size={14} />
          <span>
            {ref ? 'Replace SVG / PNG / WebP' : 'Upload SVG / PNG / WebP'}
          </span>
          <input
            type="file"
            accept=".svg,.png,.webp,image/svg+xml,image/png,image/webp"
            className={styles.hiddenFileInput}
            onChange={(e) => {
              void handleUpload(slot, e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
      ) : (
        <p className={styles.mutedHint} data-testid="studio-art-uploads-off">
          {ART_UPLOADS_OFF_NOTE}
        </p>
      )}

      {ref && (
        <>
          <div className={styles.row2}>
            <div className={fieldStyles.field}>
              <label>Offset X</label>
              <NumberInput
                value={ref.offsetX ?? 0}
                onCommit={(offsetX) =>
                  updateLayerRef(
                    slot,
                    { ...ref, offsetX },
                    `art-${slot}-offsetX`,
                  )
                }
              />
            </div>
            <div className={fieldStyles.field}>
              <label>Offset Y</label>
              <NumberInput
                value={ref.offsetY ?? 0}
                onCommit={(offsetY) =>
                  updateLayerRef(
                    slot,
                    { ...ref, offsetY },
                    `art-${slot}-offsetY`,
                  )
                }
              />
            </div>
          </div>

          <div className={styles.rangeRow}>
            <div className={styles.rangeHeader}>
              <span>Scale</span>
              <strong>{(ref.scale ?? 1).toFixed(2)}×</strong>
            </div>
            <input
              type="range"
              min={0.5}
              max={2}
              step={0.02}
              value={ref.scale ?? 1}
              onChange={(e) =>
                updateLayerRef(
                  slot,
                  { ...ref, scale: Number(e.target.value) },
                  `art-${slot}-scale`,
                )
              }
            />
          </div>

          <div className={styles.rangeRow}>
            <div className={styles.rangeHeader}>
              <span>Opacity</span>
              <strong>{Math.round((ref.opacity ?? 1) * 100)}%</strong>
            </div>
            <input
              type="range"
              min={0.05}
              max={1}
              step={0.05}
              value={ref.opacity ?? 1}
              onChange={(e) =>
                updateLayerRef(
                  slot,
                  { ...ref, opacity: Number(e.target.value) },
                  `art-${slot}-opacity`,
                )
              }
            />
          </div>

          <div className={fieldStyles.field}>
            <label>Blend Mode</label>
            <select
              className={styles.selectInput}
              value={ref.blendMode ?? ''}
              onChange={(e) =>
                updateLayerRef(slot, {
                  ...ref,
                  blendMode: e.target.value || null,
                })
              }
            >
              {BLEND_MODES.map((m) => (
                <option key={m || 'normal'} value={m}>
                  {m || 'Normal'}
                </option>
              ))}
            </select>
          </div>

          <div className={styles.row2}>
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                updateLayerRef(slot, {
                  kind: ref.kind,
                  asset: ref.asset,
                })
              }
            >
              <RotateCcw size={13} />
              <span>Reset Align</span>
            </Button>
            <Button
              size="sm"
              variant="danger-soft"
              onClick={() => updateLayerRef(slot, undefined)}
            >
              <Trash2 size={13} />
              <span>Remove</span>
            </Button>
          </div>
        </>
      )}
    </div>
  );

  return (
    <div
      className={cx(styles.inspectorBody, scrollbarStyles.thin)}
      data-testid="studio-art-inspector"
    >
      <div className={styles.sectionCard}>
        <h3 className={styles.sectionTitle}>Zero-Art Default &amp; Borders</h3>
        <p className={styles.mutedHint}>
          Custom artwork is completely optional. With no background or
          foreground art, maps render cleanly from native polygons and palette
          settings.
        </p>
        <label className={styles.checkboxRow}>
          <span>Render Native Province Borders</span>
          <input
            type="checkbox"
            checked={renderNative}
            onChange={(e) =>
              onCommitDraft((prev) => ({
                ...prev,
                style: {
                  ...prev.style,
                  theme: {
                    ...prev.style.theme,
                    renderNativeBorders: e.target.checked,
                  },
                },
              }))
            }
          />
        </label>
      </div>

      {renderSlotControls(
        'background',
        'Background Artwork Layer',
        art.background,
      )}
      {renderSlotControls(
        'foreground',
        'Foreground Artwork Layer',
        art.foreground,
      )}

      <div className={styles.sectionCard}>
        <h3 className={styles.sectionTitle}>Optional SVG &lt;defs&gt;</h3>
        {uploadsEnabled && (
          <label className={styles.fileDropLabel}>
            <Upload size={14} />
            <span>{art.defs ? 'Replace defs.svg' : 'Upload defs.svg'}</span>
            <input
              type="file"
              accept=".svg,image/svg+xml"
              className={styles.hiddenFileInput}
              onChange={(e) => {
                void handleUpload('defs', e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </label>
        )}
        {art.defs && (
          <Button
            size="sm"
            variant="danger-soft"
            onClick={() => updateLayerRef('defs', undefined)}
          >
            <Trash2 size={13} />
            <span>Remove defs.svg</span>
          </Button>
        )}
      </div>
    </div>
  );
}
