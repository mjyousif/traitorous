import type { MapArtLayers, MapManifest, MapSkin } from '../types/mapPack';

export const AUTO_SKIN_IDS = [
  'table',
  'table-light',
  'classic',
  'lamplit',
  'pearl',
] as const;

export type AutoSkinId = (typeof AUTO_SKIN_IDS)[number];

export const DEFAULT_AUTO_SKIN_ID: AutoSkinId = 'table';

const PROCEDURAL_SKIN_IDS = new Set<string>([
  'table',
  'table-light',
  'lamplit',
  'pearl',
]);

/**
 * The 5 standard style-only skins shared by Map Studio maps, matching `maps/europe_1901`'s
 * `manifest.json` themes and typography (without `snowInk` / `snowOpacity`, since Studio maps
 * ship no ERA5 snow art). Art slots are left empty and synthesized in the browser on load.
 */
export function buildAutoMapSkins(): MapSkin[] {
  return [
    {
      id: 'table',
      name: 'Map Table',
      style: {
        theme: {
          parchment: '#3f3226',
          neutralFill: '#3f3226',
          neutralHoverFill: '#a8946d',
          seaFill: '#0b1a26',
          seaBackdrop: '#0b1a26',
          defaultFillOpacity: 0.86,
          defaultHoverOpacity: 0.96,
          defaultShiftOpacity: 0.9,
          impassableStripeColor: '#c9a04a',
          impassableFill: '#29221c',
          arrows: {
            widthScale: 0.9,
            wobble: 1.2,
            halo: false,
            opacity: 0.92,
            supportDasharray: '5 3',
          },
          landPaint: {
            washWidth: 12,
            nameInk: '#fff1d0',
            nameOpacity: 0.09,
            grooveInk: '#080403',
            grooveOpacity: 0.3,
          },
          landBorders: {
            inside: { color: '#130c08', width: 0.95 },
            unowned: { color: '#80693f', width: 0.85 },
            front: [
              { color: '#80591f', width: 2.1 },
              { color: '#e4bb64', width: 1.3 },
              { color: '#f7e2a8', width: 0.42 },
            ],
          },
          highlights: {
            move: {
              color: '#4ade80',
              opacity: 0.46,
              hoverOpacity: 0.62,
              line: '#58e394',
              lineWidth: 3,
            },
            moveSea: {
              color: '#4ade80',
              opacity: 0.2,
              hoverOpacity: 0.36,
              line: '#58e394',
              lineWidth: 3,
            },
            convoy: {
              color: '#38bdf8',
              opacity: 0.46,
              hoverOpacity: 0.62,
              line: '#5cc4fb',
              lineWidth: 3.2,
            },
            farConvoy: { color: '#5cc4fb', width: 3.6 },
            seaHover: '#7fa9b4',
            seaHoverOpacity: 0.16,
          },
          supplyPin: {
            rim: '#e3bd6b',
            rimShade: '#7a5520',
            emptyFace: '#2a1f16',
            emptyStar: '#e3bd6b',
            star: '#fff6df',
          },
          countryTones: {
            land: { lightness: 0.39, keep: 0.06, chroma: 0.75 },
            edge: { lightness: 0.43, keep: 0.18, chroma: 0.9 },
            arrow: { lightness: 0.65, keep: 0.3, chroma: 0.62 },
          },
        },
        typography: {
          LAND: {
            fontFamily: "'EB Garamond', Georgia, serif",
            fontWeight: 600,
            uppercase: false,
            sizeScale: 1.08,
            letterSpacing: 0.3,
            color: '#f1e4c8',
            haloColor: 'rgba(18, 10, 6, 0.86)',
            haloWidth: 3.4,
            supplyCenter: {
              fontWeight: 700,
              uppercase: true,
              sizeScale: 0.86,
              letterSpacing: 0.9,
            },
          },
          COAST: {
            fontFamily: "'EB Garamond', Georgia, serif",
            fontWeight: 600,
            uppercase: false,
            sizeScale: 1.08,
            letterSpacing: 0.3,
            color: '#f1e4c8',
            haloColor: 'rgba(18, 10, 6, 0.86)',
            haloWidth: 3.4,
            supplyCenter: {
              fontWeight: 700,
              uppercase: true,
              sizeScale: 0.86,
              letterSpacing: 0.9,
            },
          },
          SEA: {
            fontFamily: "'EB Garamond', Georgia, serif",
            uppercase: true,
            fontStyle: 'italic',
            fontWeight: 400,
            sizeScale: 1.12,
            curved: true,
            color: '#cbe4ea',
            halo: true,
            haloColor: 'rgba(6, 14, 22, 0.85)',
          },
          IMPASSABLE: {
            fontFamily: "'EB Garamond', Georgia, serif",
            fontWeight: 600,
            uppercase: false,
            sizeScale: 1.08,
            letterSpacing: 0.3,
            color: '#f1e4c8',
            haloColor: 'rgba(18, 10, 6, 0.86)',
            haloWidth: 3.4,
          },
        },
      },
    },
    {
      id: 'table-light',
      name: 'Map Table, light',
      style: {
        theme: {
          parchment: '#c8b592',
          neutralFill: '#c8b592',
          neutralHoverFill: '#fbf3df',
          seaFill: '#628598',
          seaBackdrop: '#628598',
          defaultFillOpacity: 0.86,
          defaultHoverOpacity: 0.96,
          defaultShiftOpacity: 0.9,
          impassableStripeColor: '#5f4b38',
          impassableFill: '#a89878',
          arrows: {
            widthScale: 0.9,
            wobble: 1.2,
            halo: true,
            opacity: 1,
            supportDasharray: '5 3',
          },
          landPaint: {
            washWidth: 11,
            nameInk: '#2b1b10',
            nameOpacity: 0.1,
            grooveInk: '#4a3524',
            grooveOpacity: 0.12,
          },
          landBorders: {
            inside: { color: '#8c7a63', width: 0.9 },
            unowned: { color: '#77634b', width: 1.0 },
            front: [{ color: '#5a2f16', width: 1.9 }],
          },
          highlights: {
            move: {
              color: '#12d85a',
              opacity: 0.48,
              hoverOpacity: 0.66,
              line: '#0f7a3a',
              lineWidth: 3,
            },
            moveSea: {
              color: '#12d85a',
              opacity: 0.27,
              hoverOpacity: 0.42,
              line: '#0f7a3a',
              lineWidth: 3,
            },
            convoy: {
              color: '#1597ea',
              opacity: 0.5,
              hoverOpacity: 0.68,
              line: '#0369a1',
              lineWidth: 3.2,
            },
            farConvoy: { color: '#0284c7', width: 4.4 },
            seaHover: '#d9e8ea',
            seaHoverOpacity: 0.2,
          },
          supplyPin: {
            rim: '#8a5f24',
            rimShade: '#5c3c14',
            emptyFace: '#f3e8d0',
            emptyStar: '#7a5a30',
            star: '#fff6df',
          },
          countryTones: {
            land: { lightness: 0.6, keep: 0.4, chroma: 0.62 },
            edge: { lightness: 0.54, keep: 0.22, chroma: 0.87 },
            arrow: { lightness: 0.22, keep: 0.51, chroma: 0.99 },
          },
        },
        typography: {
          LAND: {
            fontFamily: "'EB Garamond', Georgia, serif",
            fontWeight: 600,
            uppercase: false,
            sizeScale: 1.08,
            letterSpacing: 0.3,
            color: '#2b1b10',
            haloColor: 'rgba(253, 247, 232, 0.9)',
            haloWidth: 3.4,
            supplyCenter: {
              fontWeight: 700,
              uppercase: true,
              sizeScale: 0.86,
              letterSpacing: 0.9,
            },
          },
          COAST: {
            fontFamily: "'EB Garamond', Georgia, serif",
            fontWeight: 600,
            uppercase: false,
            sizeScale: 1.08,
            letterSpacing: 0.3,
            color: '#2b1b10',
            haloColor: 'rgba(253, 247, 232, 0.9)',
            haloWidth: 3.4,
            supplyCenter: {
              fontWeight: 700,
              uppercase: true,
              sizeScale: 0.86,
              letterSpacing: 0.9,
            },
          },
          SEA: {
            fontFamily: "'EB Garamond', Georgia, serif",
            uppercase: true,
            fontStyle: 'italic',
            fontWeight: 400,
            sizeScale: 1.12,
            curved: true,
            color: '#f3f5ec',
          },
          IMPASSABLE: {
            fontFamily: "'EB Garamond', Georgia, serif",
            fontWeight: 600,
            uppercase: false,
            sizeScale: 1.08,
            letterSpacing: 0.3,
            color: '#2b1b10',
            haloColor: 'rgba(253, 247, 232, 0.9)',
            haloWidth: 3.4,
          },
        },
      },
    },
    {
      id: 'classic',
      name: 'Classic',
    },
    {
      id: 'lamplit',
      name: 'Lamplit',
      style: {
        theme: {
          parchment: '#3a2a1c',
          neutralFill: '#3a2a1c',
          neutralHoverFill: '#45331f',
          seaFill: '#1b1611',
          seaBackdrop: '#1d1711',
          defaultFillOpacity: 0.32,
          defaultHoverOpacity: 0.5,
          defaultShiftOpacity: 0.42,
          impassableStripeColor: '#c9a04a',
          impassableFill: '#4a4134',
          arrows: {
            widthScale: 0.9,
            wobble: 1.2,
            halo: false,
            opacity: 0.92,
            supportDasharray: '5 3',
          },
          territoryWash: {
            width: 12.0,
            opacity: 0.81,
          },
          countryTones: {
            land: { lightness: 0.25, keep: 0.44, chroma: 0.75 },
            edge: { lightness: 0.45, keep: 0.24, chroma: 0.93 },
            arrow: { lightness: 0.69, keep: 0.2, chroma: 0.62 },
          },
        },
        typography: {
          LAND: {
            fontFamily: "'EB Garamond', Georgia, serif",
            uppercase: true,
            color: '#efe2c4',
            haloColor: 'rgba(26, 17, 10, 0.75)',
            fontWeight: 600,
          },
          COAST: {
            fontFamily: "'EB Garamond', Georgia, serif",
            uppercase: true,
            color: '#efe2c4',
            haloColor: 'rgba(26, 17, 10, 0.75)',
            fontWeight: 600,
          },
          SEA: {
            fontFamily: "'EB Garamond', Georgia, serif",
            uppercase: true,
            fontStyle: 'italic',
            color: '#f5e8cc',
            halo: true,
            haloColor: 'rgba(20, 16, 12, 0.8)',
            fontWeight: 400,
          },
          IMPASSABLE: {
            fontFamily: "'EB Garamond', Georgia, serif",
            uppercase: true,
            color: '#efe2c4',
            haloColor: 'rgba(26, 17, 10, 0.75)',
            fontWeight: 600,
          },
        },
      },
    },
    {
      id: 'pearl',
      name: 'Pearl',
      style: {
        theme: {
          parchment: '#eef2fb',
          neutralFill: '#f7f9fe',
          neutralHoverFill: '#ffffff',
          seaFill: '#0c3b8f',
          seaBackdrop: '#1f4d9a',
          defaultFillOpacity: 0.65,
          defaultHoverOpacity: 0.85,
          defaultShiftOpacity: 0.72,
          countryTones: {
            land: { lightness: 0.22, keep: 0.8, chroma: 1.6 },
          },
        },
        typography: {
          LAND: {
            color: '#13234d',
            haloColor: 'rgba(255, 255, 255, 0.92)',
          },
          COAST: {
            color: '#13234d',
            haloColor: 'rgba(255, 255, 255, 0.92)',
          },
          IMPASSABLE: {
            color: '#13234d',
            haloColor: 'rgba(255, 255, 255, 0.92)',
          },
          SEA: {
            color: '#e6f3ff',
            halo: true,
            haloColor: 'rgba(8, 42, 107, 0.82)',
          },
        },
      },
    },
  ];
}

/**
 * Adds the 5 standard auto-skins to artless Map Studio manifests so newly created and
 * previously saved Studio maps automatically offer all 5 styles. Bundled art-backed maps
 * (like `ancient_greece`) and manifests that already define `skins` are returned unchanged.
 */
export function ensureAutoSkinsOnManifest(manifest: MapManifest): MapManifest {
  if (manifest.skins && manifest.skins.length > 0) {
    return manifest;
  }
  const art = manifest.layers.art;
  if (art.background || art.foreground) {
    return manifest;
  }
  return {
    ...manifest,
    skins: buildAutoMapSkins(),
    defaultSkin: manifest.defaultSkin ?? DEFAULT_AUTO_SKIN_ID,
  };
}

/**
 * True when `skin` is one of the procedural looks and neither the skin nor the base map
 * supplies its own background art.
 */
export function needsProceduralSkinArt(
  skin: MapSkin | null,
  baseArt: MapArtLayers,
): boolean {
  if (!skin || !PROCEDURAL_SKIN_IDS.has(skin.id)) return false;
  return !skin.art?.background && !baseArt.background;
}
