import type React from 'react';
import { useMemo, useState } from 'react';
import { useMapPackById, useOptionalMapPack } from '../../map/mapPackStore';
import type { ProvinceHeat } from '../../types/globalStats';
import { MiniMap } from '../lobby/MiniMap';
import { SegmentedControl } from '../ui/SegmentedControl';
import {
  formatRate,
  HEAT_NO_DATA,
  type HeatMeasure,
  heatCells,
  heatFill,
  maxRate,
} from './heatScale';
import styles from './ProvinceHeatmap.module.css';

export interface ProvinceHeatmapProps {
  heatmap: ProvinceHeat[];
  /** Finished games on this map, the denominator of every rate. */
  games: number;
  /** Fewer games than this and a province is left grey. */
  minGames: number;
  mapId?: string;
}

const MEASURES: { value: HeatMeasure; label: string; noun: string }[] = [
  { value: 'bounces', label: 'Bounces', noun: 'bounces' },
  { value: 'captures', label: 'Captures', noun: 'captures' },
  { value: 'dislodgements', label: 'Dislodgements', noun: 'dislodgements' },
];

/**
 * The hot spots on the map: every province coloured by how often a measure happens there per
 * finished game, light where it happens most. A province with too few games behind it stays
 * grey. Hovering or tapping a province reads out its numbers.
 */
export const ProvinceHeatmap: React.FC<ProvinceHeatmapProps> = ({
  heatmap,
  games,
  minGames,
  mapId,
}) => {
  const activePack = useOptionalMapPack();
  const pack = useMapPackById(mapId) ?? activePack;
  const [measure, setMeasure] = useState<HeatMeasure>('bounces');
  const [focus, setFocus] = useState<string | null>(null);
  const noun = MEASURES.find((m) => m.value === measure)?.noun ?? measure;

  const cells = useMemo(
    () => heatCells(heatmap, measure, games),
    [heatmap, measure, games],
  );
  const fills = useMemo(() => {
    const out: Record<string, string> = {};
    for (const g of pack?.allProvinceGeometries ?? []) {
      const type = pack?.nodes.provinces[g.id]?.type;
      if (type === 'IMPASSABLE') continue;
      const cell = cells[g.id];
      out[g.id] = cell && cell.count > 0 ? heatFill(cell.t) : HEAT_NO_DATA;
    }
    return out;
  }, [pack, cells]);

  const top = maxRate(cells);
  // The frame takes the map's own proportions, so no map pack is cropped or letterboxed.
  const [, , vbWidth, vbHeight] = (pack?.viewBoxString ?? '0 0 4 3')
    .split(/\s+/)
    .map(Number);
  const name = (id: string) => pack?.nodes.provinces[id]?.name ?? id;
  const cell = focus ? cells[focus] : undefined;

  return (
    <div className={styles.heatmap} data-testid="province-heatmap">
      <div className={styles.toolbar}>
        <SegmentedControl<HeatMeasure>
          value={measure}
          onChange={setMeasure}
          ariaLabel="What the map shows"
          semantics="toggle"
          tone="neutral"
          size="md"
          options={MEASURES.map((m) => ({
            value: m.value,
            label: m.label,
            testId: `heatmap-measure-${m.value}`,
          }))}
        />
      </div>
      <div
        className={styles.mapFrame}
        style={{ aspectRatio: `${vbWidth} / ${vbHeight}` }}
      >
        <MiniMap
          mapId={mapId}
          board={null}
          showUnits={false}
          stripedLand
          backdrop={HEAT_NO_DATA}
          label={`Map of ${noun} per game in each province`}
          provinceFill={fills}
          activeProvince={focus}
          onProvincePointer={setFocus}
        />
      </div>
      <p
        className={styles.readout}
        data-testid="heatmap-readout"
        aria-live="polite"
      >
        {focus === null
          ? 'Point at or tap a province for its numbers.'
          : cell
            ? `${name(focus)}: ${formatRate(cell.rate)} (${cell.count} ${noun} over ${games} games)`
            : `${name(focus)}: not enough games yet.`}
      </p>
      <div className={styles.legend} data-testid="heatmap-legend">
        {top > 0 ? (
          <>
            <span className={styles.legendEnd}>{formatRate(0)}</span>
            <span className={styles.ramp} aria-hidden="true" />
            <span className={styles.legendEnd}>{formatRate(top)}</span>
          </>
        ) : (
          <span className={styles.legendEnd}>No {noun} yet.</span>
        )}
        <span className={styles.noData}>
          <span className={styles.noDataSwatch} aria-hidden="true" />
          None or fewer than {minGames} games
        </span>
      </div>
    </div>
  );
};
