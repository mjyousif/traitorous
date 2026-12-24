import { Sparkles } from 'lucide-react';
import { useState } from 'react';
import { buildProceduralFlagSvg } from '../../../map/flagSvg';
import type {
  FlagDesign,
  FlagEmblem,
  FlagPattern,
} from '../../../types/mapPack';
import { Button } from '../../ui/Button';
import fieldStyles from '../../ui/FormField.module.css';
import { InlineSvg } from '../../ui/InlineSvg';
import styles from './StudioInspector.module.css';

export interface FlagDesignerCardProps {
  /** The nation's applied design, if it has one. */
  applied?: FlagDesign | null;
  primaryColor: string;
  onApply: (design: FlagDesign) => void;
}

export function FlagDesignerCard({
  applied,
  primaryColor,
  onApply,
}: FlagDesignerCardProps) {
  const [design, setDesign] = useState<FlagDesign>(
    applied ?? {
      pattern: 'vertical-tricolor',
      primaryColor,
      secondaryColor: '#f8fafc',
      tertiaryColor: '#1e293b',
      emblem: 'star',
      emblemColor: '#fbbf24',
    },
  );
  const change = (patch: Partial<FlagDesign>) =>
    setDesign((prev) => ({ ...prev, ...patch }));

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
            <InlineSvg markup={buildProceduralFlagSvg(design)} />
          </svg>
        </div>
      </div>

      <div className={styles.row2}>
        <div className={fieldStyles.field}>
          <label>Pattern</label>
          <select
            className={styles.selectInput}
            value={design.pattern}
            onChange={(e) => change({ pattern: e.target.value as FlagPattern })}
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
            value={design.emblem}
            onChange={(e) => change({ emblem: e.target.value as FlagEmblem })}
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
            value={design.primaryColor}
            onChange={(e) => change({ primaryColor: e.target.value })}
          />
        </label>
        <label className={styles.colorField}>
          <span>2</span>
          <input
            type="color"
            className={styles.colorInput}
            value={design.secondaryColor}
            onChange={(e) => change({ secondaryColor: e.target.value })}
          />
        </label>
        <label className={styles.colorField}>
          <span>3</span>
          <input
            type="color"
            className={styles.colorInput}
            value={design.tertiaryColor}
            onChange={(e) => change({ tertiaryColor: e.target.value })}
          />
        </label>
      </div>

      {design.emblem !== 'none' && (
        <div className={styles.colorField}>
          <span>Emblem Color</span>
          <input
            type="color"
            className={styles.colorInput}
            value={design.emblemColor}
            onChange={(e) => change({ emblemColor: e.target.value })}
          />
        </div>
      )}

      <Button size="sm" variant="secondary" onClick={() => onApply(design)}>
        <Sparkles size={13} />
        <span>Apply Designed Flag</span>
      </Button>
    </div>
  );
}
