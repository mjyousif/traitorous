import styles from './StudioInspector.module.css';

export interface LockedSilhouetteControlsProps {
  borderRespect: number;
  onChangeBorderRespect: (v: number) => void;
  terrainFriction: number;
  onChangeTerrainFriction: (v: number) => void;
  edgePull: number;
  onChangeEdgePull: (v: number) => void;
  borderSmoothing: number;
  onChangeBorderSmoothing: (v: number) => void;
}

/**
 * Tuning sliders for locked-silhouette Weighted Fast Marching (Eikonal)
 * internal border generation.
 */
export function LockedSilhouetteControls({
  borderRespect,
  onChangeBorderRespect,
  terrainFriction,
  onChangeTerrainFriction,
  edgePull,
  onChangeEdgePull,
  borderSmoothing,
  onChangeBorderSmoothing,
}: LockedSilhouetteControlsProps) {
  return (
    <>
      <div className={styles.rangeRow}>
        <div className={styles.rangeHeader}>
          <span>Country &amp; Province Respect</span>
          <strong>{Math.round(borderRespect * 100)}%</strong>
        </div>
        <input
          type="range"
          aria-label="Country & Province Respect"
          data-testid="studio-border-respect-slider"
          min={0}
          max={1}
          step={0.05}
          value={borderRespect}
          onChange={(e) => onChangeBorderRespect(Number(e.target.value))}
        />
      </div>

      <div className={styles.rangeRow}>
        <div className={styles.rangeHeader}>
          <span>Rivers &amp; Mountains Friction</span>
          <strong>{Math.round(terrainFriction * 100)}%</strong>
        </div>
        <input
          type="range"
          aria-label="Rivers & Mountains Friction"
          data-testid="studio-terrain-friction-slider"
          min={0}
          max={1}
          step={0.05}
          value={terrainFriction}
          onChange={(e) => onChangeTerrainFriction(Number(e.target.value))}
        />
      </div>

      <div className={styles.rangeRow}>
        <div className={styles.rangeHeader}>
          <span>Connected Edge Pull</span>
          <strong>{Math.round(edgePull * 100)}%</strong>
        </div>
        <input
          type="range"
          aria-label="Connected Edge Pull"
          data-testid="studio-edge-pull-slider"
          min={0}
          max={1}
          step={0.05}
          value={edgePull}
          onChange={(e) => onChangeEdgePull(Number(e.target.value))}
        />
      </div>

      <div className={styles.rangeRow}>
        <div className={styles.rangeHeader}>
          <span>Border Smoothing</span>
          <strong>{borderSmoothing}</strong>
        </div>
        <input
          type="range"
          aria-label="Border Smoothing"
          data-testid="studio-border-smoothing-slider"
          min={0}
          max={5}
          step={1}
          value={borderSmoothing}
          onChange={(e) => onChangeBorderSmoothing(Number(e.target.value))}
        />
      </div>
    </>
  );
}
