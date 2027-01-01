import type React from 'react';
import { useRef } from 'react';
import type { StudioMapPalette } from '../../../utils/studio/studioMapPalette';
import type {
  TraceImageResult,
  WaterSeed,
} from '../../../utils/studio/traceImageCoastline';

export interface ImageTraceCanvasProps {
  imageUrl: string;
  traced: TraceImageResult | null;
  seeds: WaterSeed[];
  showOriginal: boolean;
  palette?: StudioMapPalette;
  onAddWaterSeed: (seed: WaterSeed) => void;
}

/**
 * Interactive preview canvas for Step 1 custom image tracing: renders the live
 * vector coastline in the active Display Settings palette (optionally over the
 * original raster image) and lets the user click water regions to refine the mask.
 */
export function ImageTraceCanvas({
  imageUrl,
  traced,
  seeds,
  showOriginal,
  palette,
  onAddWaterSeed,
}: ImageTraceCanvasProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const vb = traced?.silhouette.viewBox ?? { x: 0, y: 0, width: 960, height: 680 };
  const ocean = palette?.ocean ?? '#0b1a26';
  const land = palette?.land ?? '#3f3226';

  const handleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    // Account for preserveAspectRatio="xMidYMid meet" letterboxing.
    const scale = Math.min(rect.width / vb.width, rect.height / vb.height);
    const drawW = vb.width * scale;
    const drawH = vb.height * scale;
    const ox = rect.left + (rect.width - drawW) / 2;
    const oy = rect.top + (rect.height - drawH) / 2;
    const nx = (e.clientX - ox) / drawW;
    const ny = (e.clientY - oy) / drawH;
    if (nx < 0 || nx > 1 || ny < 0 || ny > 1) return;
    onAddWaterSeed({ nx, ny });
  };

  return (
    <div
      style={{
        flex: 1,
        minWidth: 0,
        height: '100%',
        boxSizing: 'border-box',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'var(--surface-deep)',
        padding: '24px',
        overflow: 'hidden',
      }}
      data-testid="image-trace-canvas"
    >
      <svg
        ref={svgRef}
        viewBox={`${vb.x} ${vb.y} ${vb.width} ${vb.height}`}
        preserveAspectRatio="xMidYMid meet"
        onClick={handleClick}
        style={{
          maxWidth: '100%',
          maxHeight: '100%',
          width: '100%',
          height: '100%',
          cursor: 'crosshair',
        }}
      >
        <rect
          x={vb.x}
          y={vb.y}
          width={vb.width}
          height={vb.height}
          fill={ocean}
        />

        {showOriginal && (
          <image
            href={imageUrl}
            x={vb.x}
            y={vb.y}
            width={vb.width}
            height={vb.height}
            preserveAspectRatio="none"
            opacity={0.45}
            pointerEvents="none"
          />
        )}

        {traced && traced.silhouette.landPathD && (
          <path
            d={traced.silhouette.landPathD}
            fill={land}
            fillOpacity={showOriginal ? 0.65 : 1}
            fillRule="evenodd"
            stroke="#fbbf24"
            strokeWidth={1.2}
            strokeLinejoin="round"
            pointerEvents="none"
          />
        )}

        {seeds.map((s, idx) => (
          <g
            key={`${s.nx.toFixed(3)}-${s.ny.toFixed(3)}-${idx}`}
            pointerEvents="none"
          >
            <circle
              cx={vb.x + s.nx * vb.width}
              cy={vb.y + s.ny * vb.height}
              r={6}
              fill="#38bdf8"
              fillOpacity={0.85}
              stroke="#0f172a"
              strokeWidth={1.5}
            />
          </g>
        ))}
      </svg>
    </div>
  );
}
