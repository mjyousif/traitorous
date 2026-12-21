import { Globe } from 'lucide-react';
import { useState } from 'react';
import {
  generateNaturalWorld,
  type WorldTemplate,
} from '../../../utils/studio/naturalWorldGenerator';
import type { StudioDraft } from '../../../utils/studio/studioTypes';
import { Button } from '../../ui/Button';
import styles from './StudioInspector.module.css';

export interface NaturalWorldCardProps {
  onCommitDraft: (
    updater: (prev: StudioDraft) => StudioDraft,
    options?: { recordUndo?: boolean; syncEdges?: boolean },
  ) => void;
  triggerToast?: (msg: string) => void;
}

export function NaturalWorldCard({
  onCommitDraft,
  triggerToast,
}: NaturalWorldCardProps) {
  const [template, setTemplate] = useState<WorldTemplate>('archipelago');
  const [landProvinces, setLandProvinces] = useState(28);
  const [seaZones, setSeaZones] = useState(10);
  const [seed, setSeed] = useState(42);

  const handleGenerateWorld = () => {
    let summary = '';
    onCommitDraft(
      (prev) => {
        const world = generateNaturalWorld({
          template,
          landProvinces,
          seaZones,
          seed,
          existingPowers: prev.nodes.powers,
          viewBox: prev.manifest.viewBox,
        });
        summary = world.summary;
        return {
          ...prev,
          nodes: world.nodes,
          geometry: world.geometry,
          style: {
            ...prev.style,
            provinces: world.provinceStyles,
          },
          nodePositions: world.nodePositions,
          edges: world.edges,
        };
      },
      { recordUndo: true, syncEdges: true },
    );
    triggerToast?.(summary || 'Generated natural world.');
  };

  return (
    <div className={styles.sectionCard} data-testid="studio-natural-world-card">
      <h3 className={styles.sectionTitle}>Generate Natural World</h3>
      <p className={styles.mutedHint}>
        Terrain-first world synthesis (Lloyd-relaxed <code>d3-delaunay</code> +{' '}
        <code>simplex-noise</code>): grows provinces inside coastlines and
        derives exact adjacencies directly from the polygons (0 missing, 0
        phantom).
      </p>

      <div className={styles.rangeRow}>
        <div className={styles.rangeHeader}>
          <span>World Template</span>
        </div>
        <select
          aria-label="World Template"
          data-testid="studio-world-template-select"
          className={styles.selectInput}
          value={template}
          onChange={(e) => setTemplate(e.target.value as WorldTemplate)}
        >
          <option value="archipelago">Archipelago (Islands &amp; Sea)</option>
          <option value="inland-sea">Inland Sea (Mediterranean)</option>
          <option value="continent">Continent (Outer Oceans)</option>
        </select>
      </div>

      <div className={styles.rangeRow}>
        <div className={styles.rangeHeader}>
          <span>Land Provinces</span>
          <strong>{landProvinces}</strong>
        </div>
        <input
          type="range"
          min={10}
          max={50}
          step={2}
          value={landProvinces}
          onChange={(e) => setLandProvinces(Number(e.target.value))}
        />
      </div>

      <div className={styles.rangeRow}>
        <div className={styles.rangeHeader}>
          <span>Sea Zones</span>
          <strong>{seaZones}</strong>
        </div>
        <input
          type="range"
          min={4}
          max={20}
          step={1}
          value={seaZones}
          onChange={(e) => setSeaZones(Number(e.target.value))}
        />
      </div>

      <div className={styles.rangeRow}>
        <div className={styles.rangeHeader}>
          <span>World Seed</span>
          <strong>#{seed}</strong>
        </div>
        <input
          type="range"
          min={1}
          max={99}
          step={1}
          value={seed}
          onChange={(e) => setSeed(Number(e.target.value))}
        />
      </div>

      <Button
        variant="primary"
        fullWidth
        data-testid="studio-generate-world-btn"
        onClick={handleGenerateWorld}
      >
        <Globe size={15} />
        <span>Generate Natural World</span>
      </Button>
    </div>
  );
}
