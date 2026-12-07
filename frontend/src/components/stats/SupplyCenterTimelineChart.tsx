import type React from 'react';
import { useMemo, useState } from 'react';
import { usePowersInPlay } from '../../hooks/usePowersInPlay';
import { getPowerMeta, useMapPack } from '../../map/mapPackStore';
import type { Power, SCTimelinePoint } from '../../types/diplomacy';
import { PowerFlag } from '../ui/PowerFlag';
import styles from './CampaignStats.module.css';

export interface SupplyCenterTimelineChartProps {
  timeline: SCTimelinePoint[];
  winner?: Power | null;
}

const SVG_WIDTH = 640;
const SVG_HEIGHT = 230;
const PAD_LEFT = 36;
const PAD_RIGHT = 18;
const PAD_TOP = 18;
const PAD_BOTTOM = 32;

function shortLabel(pt: SCTimelinePoint): string {
  const s = pt.season[0] || '';
  const yr = String(pt.year).slice(-2);
  return pt.label.startsWith('Final') ? `End '${yr}` : `${s}'${yr}`;
}

export const SupplyCenterTimelineChart: React.FC<
  SupplyCenterTimelineChartProps
> = ({ timeline, winner }) => {
  const { manifest } = useMapPack();
  const allPowers = usePowersInPlay();
  const victoryCenters = manifest.victoryCenters || 18;
  const [focusedPower, setFocusedPower] = useState<Power | null>(null);

  const plotWidth = SVG_WIDTH - PAD_LEFT - PAD_RIGHT;
  const plotHeight = SVG_HEIGHT - PAD_TOP - PAD_BOTTOM;

  const maxSc = useMemo(() => {
    let highest = victoryCenters;
    for (const pt of timeline) {
      for (const p of allPowers) {
        const val = pt.counts[p] ?? 0;
        if (val > highest) highest = val;
      }
    }
    return highest;
  }, [timeline, allPowers, victoryCenters]);

  const xForIndex = (idx: number) => {
    if (timeline.length <= 1) return PAD_LEFT + plotWidth / 2;
    return PAD_LEFT + (idx / (timeline.length - 1)) * plotWidth;
  };

  const yForValue = (val: number) =>
    PAD_TOP + plotHeight - (val / maxSc) * plotHeight;

  const gridValues = useMemo(() => {
    const step1 = Math.max(1, Math.round(victoryCenters / 3));
    const step2 = Math.max(step1 + 1, Math.round((victoryCenters * 2) / 3));
    const base = Array.from(new Set([0, step1, step2, victoryCenters])).sort(
      (a, b) => a - b,
    );
    if (maxSc > victoryCenters) base.push(maxSc);
    return base;
  }, [maxSc, victoryCenters]);

  const labelStep = Math.max(1, Math.ceil(timeline.length / 8));
  const latestPoint = timeline[timeline.length - 1];

  const orderedPowers = useMemo(() => {
    if (!latestPoint) return allPowers;
    return [...allPowers].sort(
      (a, b) => (latestPoint.counts[b] ?? 0) - (latestPoint.counts[a] ?? 0),
    );
  }, [allPowers, latestPoint]);

  return (
    <div className={styles.sectionCard} data-testid="sc-timeline-chart">
      <div className={styles.chartHeader}>
        <span className={styles.sectionHeading}>
          Supply Center Trajectory ({timeline.length}{' '}
          {timeline.length === 1 ? 'Checkpoint' : 'Checkpoints'})
        </span>
        <span className={styles.chartNote}>
          Click a power below to isolate its trajectory
        </span>
      </div>

      <svg
        viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
        className={styles.timelineSvg}
        role="img"
        aria-label="Supply center count timeline per Great Power"
      >
        <rect
          x={PAD_LEFT}
          y={PAD_TOP}
          width={plotWidth}
          height={plotHeight}
          rx={4}
          fill="var(--chart-plot-bg)"
        />

        {gridValues.map((val) => {
          const y = yForValue(val);
          const isVictoryLine = val === victoryCenters;
          return (
            <g key={val}>
              <line
                x1={PAD_LEFT}
                y1={y}
                x2={SVG_WIDTH - PAD_RIGHT}
                y2={y}
                stroke={
                  isVictoryLine ? 'var(--chart-goal-line)' : 'var(--chart-grid)'
                }
                strokeDasharray={isVictoryLine ? '4 4' : undefined}
                strokeWidth={1}
              />
              <text
                x={PAD_LEFT - 7}
                y={y + 3}
                textAnchor="end"
                fontSize={10}
                fill={
                  isVictoryLine
                    ? 'var(--chart-goal-label)'
                    : 'var(--chart-label)'
                }
                fontFamily="var(--font-mono)"
              >
                {val}
              </text>
            </g>
          );
        })}

        {timeline.map((pt, idx) => {
          const showLabel =
            idx === 0 || idx === timeline.length - 1 || idx % labelStep === 0;
          if (!showLabel) return null;
          return (
            <text
              key={pt.label}
              x={xForIndex(idx)}
              y={SVG_HEIGHT - 8}
              textAnchor="middle"
              fontSize={10}
              fill="var(--chart-label)"
            >
              {shortLabel(pt)}
            </text>
          );
        })}

        {allPowers.map((power) => {
          const meta = getPowerMeta(power);
          const isSelected = focusedPower === power;
          const isMuted = focusedPower !== null && !isSelected;
          const points = timeline.map(
            (pt, idx) =>
              `${xForIndex(idx)},${yForValue(pt.counts[power] ?? 0)}`,
          );
          const strokeWidth = isSelected || power === winner ? 3 : 2;

          return (
            <g
              key={power}
              data-testid={`timeline-series-${power.toLowerCase()}`}
              opacity={isMuted ? 0.18 : 1}
            >
              {timeline.length > 1 && (
                <polyline
                  fill="none"
                  stroke={meta.color}
                  strokeWidth={strokeWidth}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  points={points.join(' ')}
                />
              )}
              {timeline.map((pt, idx) => (
                <circle
                  key={`${power}-${pt.label}`}
                  cx={xForIndex(idx)}
                  cy={yForValue(pt.counts[power] ?? 0)}
                  r={isSelected || idx === timeline.length - 1 ? 3.5 : 2.3}
                  fill={meta.fillColor}
                  stroke={meta.color}
                  strokeWidth={1.2}
                >
                  <title>{`${meta.shortName} · ${pt.label}: ${pt.counts[power] ?? 0} SCs`}</title>
                </circle>
              ))}
            </g>
          );
        })}
      </svg>

      <div className={styles.chartLegend}>
        {orderedPowers.map((power) => {
          const meta = getPowerMeta(power);
          const currentCount = latestPoint?.counts[power] ?? 0;
          const isSelected = focusedPower === power;
          const isMuted = focusedPower !== null && !isSelected;
          return (
            <button
              key={power}
              type="button"
              className={styles.legendChip}
              data-selected={String(isSelected)}
              data-muted={String(isMuted)}
              onClick={() =>
                setFocusedPower((prev) => (prev === power ? null : power))
              }
            >
              <span
                className={styles.legendSwatch}
                style={{ backgroundColor: meta.color }}
              />
              <PowerFlag power={power} width={14} height={9} />
              <span>{meta.shortName}</span>
              <span>({currentCount})</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
