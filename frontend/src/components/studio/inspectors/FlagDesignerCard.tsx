import { Sparkles, Upload } from 'lucide-react';
import { useState } from 'react';
import type { ArtLayerRef } from '../../../types/mapPack';
import { buildProceduralFlagSvg } from '../../../utils/studio/flagSvg';
import type {
  FlagEmblem,
  FlagPattern,
  FlagPresetConfig,
} from '../../../utils/studio/studioTypes';
import { Button } from '../../ui/Button';
import fieldStyles from '../../ui/FormField.module.css';
import { InlineSvg } from '../../ui/InlineSvg';
import { ART_UPLOADS_OFF_NOTE } from './artUploadsNote';
import styles from './StudioInspector.module.css';

export interface FlagDesignerCardProps {
  powerId: string;
  primaryColor: string;
  onUploadFlagFile: (
    assetPath: string,
    fileOrSvg: File | { svgText: string; name?: string },
  ) => Promise<ArtLayerRef | null>;
  onFlagAssigned: (ref: ArtLayerRef) => void;
  /** False when the server refuses art uploads: a designed flag is stored as an uploaded SVG. */
  uploadsEnabled?: boolean;
}

export function FlagDesignerCard({
  powerId,
  primaryColor,
  onUploadFlagFile,
  onFlagAssigned,
  uploadsEnabled = false,
}: FlagDesignerCardProps) {
  const [pattern, setPattern] = useState<FlagPattern>('vertical-tricolor');
  const [c1, setC1] = useState(primaryColor);
  const [c2, setC2] = useState('#f8fafc');
  const [c3, setC3] = useState('#1e293b');
  const [emblem, setEmblem] = useState<FlagEmblem>('star');
  const [emblemColor, setEmblemColor] = useState('#fbbf24');
  const [busy, setBusy] = useState(false);

  const cfg: FlagPresetConfig = {
    pattern,
    primaryColor: c1,
    secondaryColor: c2,
    tertiaryColor: c3,
    emblem,
    emblemColor,
  };
  const previewSvg = buildProceduralFlagSvg(cfg);

  const applyProceduralFlag = async () => {
    setBusy(true);
    try {
      const ref = await onUploadFlagFile(`flags/${powerId.toLowerCase()}.svg`, {
        svgText: previewSvg,
      });
      if (ref) onFlagAssigned(ref);
    } finally {
      setBusy(false);
    }
  };

  const handleFileUpload = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const ext = file.name.toLowerCase().endsWith('.png')
        ? '.png'
        : file.name.toLowerCase().endsWith('.webp')
          ? '.webp'
          : '.svg';
      const ref = await onUploadFlagFile(
        `flags/${powerId.toLowerCase()}${ext}`,
        file,
      );
      if (ref) onFlagAssigned(ref);
    } finally {
      setBusy(false);
    }
  };

  if (!uploadsEnabled) {
    return (
      <div className={styles.sectionCard}>
        <h3 className={styles.sectionTitle}>Nation Flag Designer</h3>
        <p className={styles.mutedHint} data-testid="studio-flag-uploads-off">
          {ART_UPLOADS_OFF_NOTE}
        </p>
      </div>
    );
  }

  return (
    <div className={styles.sectionCard}>
      <h3 className={styles.sectionTitle}>Nation Flag Designer</h3>
      <div className={styles.checkboxRow}>
        <div
          style={{
            width: 72,
            height: 48,
            borderRadius: 4,
            overflow: 'hidden',
            border: '1px solid var(--border-slate)',
          }}
        >
          <svg viewBox="0 0 60 40">
            <InlineSvg markup={previewSvg} />
          </svg>
        </div>
        <label className={styles.fileDropLabel}>
          <Upload size={13} />
          <span>Upload Flag</span>
          <input
            type="file"
            accept=".svg,.png,.webp,image/svg+xml,image/png,image/webp"
            className={styles.hiddenFileInput}
            onChange={(e) => {
              void handleFileUpload(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
      </div>

      <div className={styles.row2}>
        <div className={fieldStyles.field}>
          <label>Pattern</label>
          <select
            className={styles.selectInput}
            value={pattern}
            onChange={(e) => setPattern(e.target.value as FlagPattern)}
          >
            <option value="vertical-tricolor">Vertical Tricolor</option>
            <option value="horizontal-tricolor">Horizontal Tricolor</option>
            <option value="bicolor-horizontal">Bicolor</option>
            <option value="nordic-cross">Nordic Cross</option>
            <option value="saltire">Saltire</option>
            <option value="canton">Canton</option>
          </select>
        </div>
        <div className={fieldStyles.field}>
          <label>Emblem</label>
          <select
            className={styles.selectInput}
            value={emblem}
            onChange={(e) => setEmblem(e.target.value as FlagEmblem)}
          >
            <option value="none">None</option>
            <option value="star">Star</option>
            <option value="crown">Crown</option>
            <option value="shield">Shield</option>
          </select>
        </div>
      </div>

      <div className={styles.row3}>
        <label className={styles.colorField}>
          <span>1</span>
          <input
            type="color"
            className={styles.colorInput}
            value={c1}
            onChange={(e) => setC1(e.target.value)}
          />
        </label>
        <label className={styles.colorField}>
          <span>2</span>
          <input
            type="color"
            className={styles.colorInput}
            value={c2}
            onChange={(e) => setC2(e.target.value)}
          />
        </label>
        <label className={styles.colorField}>
          <span>3</span>
          <input
            type="color"
            className={styles.colorInput}
            value={c3}
            onChange={(e) => setC3(e.target.value)}
          />
        </label>
      </div>

      {emblem !== 'none' && (
        <div className={styles.colorField}>
          <span>Emblem Color</span>
          <input
            type="color"
            className={styles.colorInput}
            value={emblemColor}
            onChange={(e) => setEmblemColor(e.target.value)}
          />
        </div>
      )}

      <Button
        size="sm"
        variant="secondary"
        disabled={busy}
        onClick={() => void applyProceduralFlag()}
      >
        <Sparkles size={13} />
        <span>{busy ? 'Uploading Flag...' : 'Apply Designed Flag'}</span>
      </Button>
    </div>
  );
}
