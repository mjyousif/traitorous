import { MAP_NAME_FONT } from '../../data/mapTextMetrics';
import type {
  StudioDraft,
  StudioLayerVisibility,
} from '../../utils/studio/studioTypes';

export interface StudioStaticMarkersLayerProps {
  draft: StudioDraft;
  layers: StudioLayerVisibility;
  zoom?: number;
}

export function StudioStaticMarkersLayer({
  draft,
  layers,
  zoom = 1,
}: StudioStaticMarkersLayerProps) {
  const inv = 1 / Math.max(1, zoom);
  return (
    <>
      {layers.labels &&
        Object.entries(draft.style.provinces).map(([pid, pStyle]) => {
          const prov = draft.nodes.provinces[pid];
          if (!prov || !pStyle.name) return null;
          const typ = draft.style.typography[prov.type];
          const txt = typ.uppercase ? prov.name.toUpperCase() : prov.name;
          const wrap = pStyle.name.wrap;
          const words = txt.split(' ');
          const isWrapped = wrap && words.length > wrap.after;
          return (
            <text
              key={`lbl_${pid}`}
              transform={`translate(${pStyle.name.x}, ${pStyle.name.y}) rotate(${pStyle.name.angle}) scale(${inv})`}
              textAnchor="middle"
              dominantBaseline="central"
              fontFamily={MAP_NAME_FONT}
              fontStyle={typ.fontStyle}
              fontWeight={typ.fontWeight}
              fontSize={pStyle.name.size}
              letterSpacing={
                pStyle.name.spacing ?? typ.letterSpacing ?? undefined
              }
              fill={prov.type === 'SEA' ? '#1e3a5f' : '#1f2937'}
              stroke={typ.halo ? '#fef3c7' : 'none'}
              strokeWidth={typ.halo ? 2.5 : 0}
              paintOrder="stroke"
              pointerEvents="none"
            >
              {isWrapped ? (
                <>
                  <tspan x="0" dy={-wrap.leading / 2}>
                    {words.slice(0, wrap.after).join(' ')}
                  </tspan>
                  <tspan
                    x="0"
                    dy={wrap.leading}
                    fontSize={wrap.size2 ?? pStyle.name.size}
                    letterSpacing={
                      wrap.spacing2 ??
                      pStyle.name.spacing ??
                      typ.letterSpacing ??
                      undefined
                    }
                  >
                    {words.slice(wrap.after).join(' ')}
                  </tspan>
                </>
              ) : (
                txt
              )}
            </text>
          );
        })}

      {layers.markers &&
        Object.entries(draft.style.provinces).map(([pid, pStyle]) => {
          const prov = draft.nodes.provinces[pid];
          if (!prov || !prov.isSupplyCenter || !pStyle.star) return null;
          const fill = prov.homePower
            ? (draft.style.powers[prov.homePower]?.color ?? '#f59e0b')
            : '#475569';
          return (
            <circle
              key={`star_${pid}`}
              cx={pStyle.star[0]}
              cy={pStyle.star[1]}
              r={5.5 * inv}
              fill={fill}
              stroke="#ffffff"
              strokeWidth={1.5 * inv}
              pointerEvents="none"
            />
          );
        })}

      {layers.markers &&
        draft.nodes.startingUnits.map((u) => {
          const pStyle = draft.style.provinces[u.province];
          if (!pStyle) return null;
          const [ux, uy] =
            u.coast && pStyle.coasts?.[u.coast]
              ? pStyle.coasts[u.coast]
              : pStyle.unit;
          const color = draft.style.powers[u.power]?.color ?? '#334155';
          return (
            <g
              key={`unit_${u.id}`}
              transform={`translate(${ux}, ${uy}) scale(${inv})`}
              pointerEvents="none"
            >
              <circle r={11} fill={color} stroke="#ffffff" strokeWidth={2} />
              <text
                textAnchor="middle"
                dominantBaseline="central"
                fill="#ffffff"
                fontSize={10}
                fontWeight={800}
              >
                {u.unitType}
              </text>
            </g>
          );
        })}
    </>
  );
}
