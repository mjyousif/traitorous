import type React from 'react';
import { memo, useMemo } from 'react';
import { useMapPackById, useOptionalMapPack } from '../../map/mapPackStore';
import type { BoardPreview, Power } from '../../types/diplomacy';
import { ImpassableLand } from './ImpassableLand';
import styles from './MiniMap.module.css';

export interface MiniMapProps {
  /** Which Map Pack to render; defaults to the active workspace pack. */
  mapId?: string;
  /** The board to draw. With none, the map shows the bare provinces. */
  board: BoardPreview | null | undefined;
  /** The viewer's power: their units get a ring so they stand out. */
  viewerPower?: Power | null;
  /** Units are left off the thumbnails, where they would be specks. */
  showUnits?: boolean;
  /**
   * Lays the board's stripes over land nobody can enter. At a thumbnail's size they would only
   * blur, so there it keeps the flat colour.
   */
  stripedLand?: boolean;
  /** What a screen reader calls the map, e.g. "Board of Concert of Vienna". */
  label: string;
}

const UNIT_SIZE = 15;
// The board's classic fleet pentagon (`DiscPiece`) at this map's unit size: a point on top,
// shoulders and a flat base. Armies are circles, so the two read apart without a letter.
const FLEET_POINTS = [
  [0, -19],
  [18, -7],
  [14, 15],
  [-14, 15],
  [-18, -7],
]
  .map(([x, y]) => `${(x * UNIT_SIZE) / 17},${(y * UNIT_SIZE) / 17}`)
  .join(' ');

/** `amount` of one `#rrggbb` colour laid over another, as the board's tinted fills look. */
function blend(over: string, under: string, amount: number): string {
  const channel = (hex: string, i: number) =>
    Number.parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  const mixed = [0, 1, 2].map((i) =>
    Math.round(channel(over, i) * amount + channel(under, i) * (1 - amount)),
  );
  return `rgb(${mixed.join(', ')})`;
}

/**
 * A small, static map of a game: each land province in its owner's colour, the seas outlined
 * and a circle (army) or pentagon (fleet) per unit. It is a picture, not the board: nothing on
 * it can be clicked, and it ignores the player's piece style and marks.
 */
export const MiniMap: React.FC<MiniMapProps> = memo(
  ({
    mapId,
    board,
    viewerPower = null,
    showUnits = true,
    stripedLand = false,
    label,
  }) => {
    const activePack = useOptionalMapPack();
    const specificPack = useMapPackById(mapId);
    const pack = specificPack ?? activePack;
    const allProvinceGeometries = pack?.allProvinceGeometries ?? [];
    const provinces = pack?.nodes.provinces ?? {};
    const layout = pack?.layout;
    const allPowers = pack?.allPowers ?? [];
    const powerMeta = pack?.powerMeta;
    const impassableShapes = pack?.impassableShapes ?? [];
    const style = pack?.style;
    const parchment = style?.theme.parchment ?? '#efd3b0';

    const { seas, land, ownerFill, resolvedImpassables } = useMemo(() => {
      if (!pack || !powerMeta) {
        return {
          seas: [],
          land: [],
          ownerFill: {} as Record<Power, string>,
          resolvedImpassables: [],
        };
      }
      const seaList = allProvinceGeometries.filter(
        (g) => provinces[g.id]?.type === 'SEA',
      );
      const landList = allProvinceGeometries.filter((g) => {
        const pType = provinces[g.id]?.type;
        return pType !== 'SEA' && pType !== 'IMPASSABLE';
      });
      const fills = Object.fromEntries(
        allPowers.map((power) => [
          power,
          blend(powerMeta[power]?.fillColor ?? '#94a3b8', parchment, 0.7),
        ]),
      ) as Record<Power, string>;
      const impassables =
        impassableShapes.length > 0
          ? impassableShapes
          : allProvinceGeometries
              .filter((g) => provinces[g.id]?.type === 'IMPASSABLE')
              .map((g) => ({
                id: g.id,
                kind: 'path' as const,
                geometry: g.path,
              }));
      return {
        seas: seaList,
        land: landList,
        ownerFill: fills,
        resolvedImpassables: impassables,
      };
    }, [
      pack,
      allProvinceGeometries,
      provinces,
      allPowers,
      powerMeta,
      parchment,
      impassableShapes,
    ]);

    if (!pack || !style || !layout || (mapId && !specificPack)) {
      return (
        <svg
          className={styles.miniMap}
          role="img"
          aria-label={label}
          data-testid="mini-map-loading"
        />
      );
    }

    const { viewBoxString } = pack;

    const ownership = board?.ownership ?? {};
    return (
      <svg
        className={styles.miniMap}
        viewBox={viewBoxString}
        role="img"
        aria-label={label}
        data-testid="mini-map"
        data-has-board={board ? 'true' : 'false'}
      >
        {seas.map((geom) => (
          <path
            key={geom.id}
            d={geom.path}
            fill={style.theme.seaFill}
            className={styles.sea}
            data-province-id={geom.id}
            data-sea="true"
          />
        ))}
        {land.map((geom) => {
          const owner = ownership[geom.id];
          return (
            <path
              key={geom.id}
              d={geom.path}
              className={styles.province}
              data-province-id={geom.id}
              data-owner={owner}
              fill={owner ? (ownerFill[owner] ?? parchment) : parchment}
            />
          );
        })}
        <ImpassableLand shapes={resolvedImpassables} striped={stripedLand} />
        {showUnits &&
          board?.units.map((unit) => {
            const at = layout[unit.province]?.unit;
            if (!at) return null;
            const mine = unit.power === viewerPower;
            const shared = {
              className: styles.unit,
              fill: pack.powerMeta[unit.power]?.color ?? '#64748b',
              'data-testid': 'mini-map-unit',
              'data-power': unit.power,
              'data-mine': mine ? 'true' : undefined,
            };
            const key = `${unit.power}-${unit.unit_type}-${unit.province}`;
            // Armies are circles and fleets are pentagons, as on the board's tokens.
            return unit.unit_type === 'F' ? (
              <polygon
                key={key}
                points={FLEET_POINTS}
                transform={`translate(${at.x}, ${at.y})`}
                {...shared}
              />
            ) : (
              <circle key={key} cx={at.x} cy={at.y} r={UNIT_SIZE} {...shared} />
            );
          })}
      </svg>
    );
  },
);
