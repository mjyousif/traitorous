/**
 * Splits a map pack's long unfilled outlines into short pieces before the map draws them.
 *
 * Browsers draw the map in tiles and stroke a path again, whole, for every tile it touches. A
 * coastline of thousands of segments is therefore stroked dozens of times per frame, and more
 * as the camera zooms in, which made deep zoom and dragging slow (Firefox's CPU SVG rasterizer,
 * Chromium's GL raster). Short pieces let each tile skip the ones that are not on it.
 *
 * The look is kept exactly:
 * - Each piece but the first starts one segment early, so every corner is drawn whole by one
 *   piece, with the path's own join, and the butt ends sit on top of a segment another piece
 *   also draws. A closed outline's last piece runs on into its first segment for the same reason.
 * - The pieces go in a `<g>` that takes the path's attributes (`id`, `style`, `filter`,
 *   `transform`, ...), so CSS aimed at the path's id reaches them by inheritance.
 * - Pieces overlap, so a translucent stroke would be darker where they do. A `stroke-opacity` or
 *   `opacity` on the path becomes the group's `opacity`, which fades the pieces as one. CSS that
 *   makes one of these outlines translucent must do the same: an opaque stroke plus `opacity`.
 *
 * Only a path that says itself it has no fill is split (cutting a fill would change it), and
 * not one with dashes or markers. Paths with `S`, `T` or `A` commands are left whole.
 */

/** A path is split once it has more segments than this. */
export const SPLIT_MIN_SEGMENTS = 80;
/** Segments in each piece, besides the one it shares with the piece before. */
export const SEGMENTS_PER_PIECE = 40;

type Pt = readonly [number, number];
interface Segment {
  from: Pt;
  /** `L x y`, `C x1 y1 x2 y2 x y` or `Q x1 y1 x y`, in absolute coordinates. */
  cmd: 'L' | 'C' | 'Q';
  args: number[];
}
interface Subpath {
  start: Pt;
  segs: Segment[];
  closed: boolean;
}

const TOKEN = /[MLHVCQZmlhvcqz]|-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;

/** Absolute subpaths of a path's `d`, or null if it uses a command this does not handle. */
export function parsePath(d: string): Subpath[] | null {
  if (/[SsTtAa]/.test(d)) return null;
  const toks = d.match(TOKEN) ?? [];
  const subs: Subpath[] = [];
  let cur: Subpath | null = null;
  let x = 0;
  let y = 0;
  let cmd = '';
  let i = 0;
  const num = () => Number(toks[i++]);
  while (i < toks.length) {
    const at = i;
    if (/^[A-Za-z]$/.test(toks[i])) cmd = toks[i++];
    const rel = cmd === cmd.toLowerCase();
    const ox = rel ? x : 0;
    const oy = rel ? y : 0;
    const from: Pt = [x, y];
    switch (cmd.toUpperCase()) {
      case 'M': {
        x = ox + num();
        y = oy + num();
        cur = { start: [x, y], segs: [], closed: false };
        subs.push(cur);
        cmd = rel ? 'l' : 'L';
        break;
      }
      case 'L':
        x = ox + num();
        y = oy + num();
        cur?.segs.push({ from, cmd: 'L', args: [x, y] });
        break;
      case 'H':
        x = ox + num();
        cur?.segs.push({ from, cmd: 'L', args: [x, y] });
        break;
      case 'V':
        y = oy + num();
        cur?.segs.push({ from, cmd: 'L', args: [x, y] });
        break;
      case 'C':
      case 'Q': {
        const n = cmd.toUpperCase() === 'C' ? 3 : 2;
        const args: number[] = [];
        for (let k = 0; k < n; k++) args.push(ox + num(), oy + num());
        [x, y] = args.slice(-2);
        cur?.segs.push({ from, cmd: n === 3 ? 'C' : 'Q', args });
        break;
      }
      case 'Z': {
        if (!cur) return null;
        if (x !== cur.start[0] || y !== cur.start[1]) {
          cur.segs.push({ from, cmd: 'L', args: [...cur.start] });
        }
        cur.closed = true;
        [x, y] = cur.start;
        break;
      }
      default:
        return null;
    }
    // Numbers after a `Z` with no command of their own would never be read.
    if (cur === null || toks.length < i || i === at) return null;
    if (Number.isNaN(x) || Number.isNaN(y)) return null;
  }
  return subs;
}

const fmt = (v: number) => String(Math.round(v * 1e4) / 1e4);

function piece(segs: Segment[]): string {
  let d = `M${fmt(segs[0].from[0])},${fmt(segs[0].from[1])}`;
  for (const s of segs) d += `${s.cmd}${s.args.map(fmt).join(',')}`;
  return d;
}

/** The `d` of each piece, or null when the path is short enough to leave alone. */
export function splitPathData(d: string): string[] | null {
  const subs = parsePath(d);
  if (!subs) return null;
  const total = subs.reduce((n, s) => n + s.segs.length, 0);
  if (total <= SPLIT_MIN_SEGMENTS) return null;
  const out: string[] = [];
  for (const s of subs) {
    const n = s.segs.length;
    if (n === 0) continue;
    if (n <= SEGMENTS_PER_PIECE) {
      out.push(piece(s.segs) + (s.closed ? 'Z' : ''));
      continue;
    }
    for (let a = 0; a < n; a += SEGMENTS_PER_PIECE) {
      const segs = s.segs.slice(Math.max(0, a - 1), a + SEGMENTS_PER_PIECE);
      // The closing corner, where the outline meets its start, is drawn by the last piece.
      if (s.closed && a + SEGMENTS_PER_PIECE >= n) segs.push(s.segs[0]);
      out.push(piece(segs));
    }
  }
  return out;
}

const ATTR = /([:\w-]+)\s*=\s*"([^"]*)"/g;

function styleValue(attrs: Map<string, string>, prop: string): string | null {
  const style = attrs.get('style') ?? '';
  const m = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`).exec(style);
  return (m?.[1] ?? attrs.get(prop) ?? null)?.trim() ?? null;
}

function removeStyleProp(style: string, prop: string): string {
  return style
    .split(';')
    .filter((decl) => decl.split(':')[0].trim() !== prop)
    .join(';');
}

/** A `<path ... />` tag rewritten as a group of short pieces, or the tag unchanged. */
function splitPathTag(tag: string): string {
  const attrs = new Map<string, string>();
  for (const m of tag.matchAll(ATTR)) attrs.set(m[1], m[2]);
  const d = attrs.get('d');
  if (!d) return tag;
  const dash = styleValue(attrs, 'stroke-dasharray');
  if (
    styleValue(attrs, 'fill') !== 'none' ||
    (dash !== null && dash !== 'none') ||
    ['marker-start', 'marker-mid', 'marker-end', 'marker'].some(
      (p) => styleValue(attrs, p) !== null,
    )
  ) {
    return tag;
  }
  const pieces = splitPathData(d);
  if (!pieces) return tag;

  attrs.delete('d');
  // Fade the pieces as one, so their overlaps are not darker.
  const strokeOpacity = Number(styleValue(attrs, 'stroke-opacity') ?? 1);
  const opacity = Number(styleValue(attrs, 'opacity') ?? 1);
  for (const p of ['stroke-opacity', 'opacity']) {
    attrs.delete(p);
    const style = attrs.get('style');
    if (style !== undefined) attrs.set('style', removeStyleProp(style, p));
  }
  const groupOpacity = strokeOpacity * opacity;
  if (groupOpacity !== 1) attrs.set('opacity', String(groupOpacity));

  const groupAttrs = [...attrs].map(([k, v]) => ` ${k}="${v}"`).join('');
  return `<g${groupAttrs}>${pieces.map((p) => `<path d="${p}"/>`).join('')}</g>`;
}

const PATH_TAG = /<path\b[^>]*?\/>/g;
const cache = new Map<string, string>();
const preSplitAssets = new WeakSet<object>();

/** Record that an art asset's SVG has already been passed through `splitLongStrokes`. */
export function markPreSplitAsset(asset: object): void {
  preSplitAssets.add(asset);
}

/** True when `markPreSplitAsset` has marked this art asset as already split. */
export function isPreSplitAsset(asset: object): boolean {
  return preSplitAssets.has(asset);
}

/**
 * The map art's SVG markup with its long unfilled outlines split (cached per markup). Give it
 * `cleanSvg` output: it reads only double-quoted attributes with escaped values.
 */
export function splitLongStrokes(svg: string): string {
  const hit = cache.get(svg);
  if (hit !== undefined) return hit;
  const out = svg.replace(PATH_TAG, splitPathTag);
  if (cache.size > 16) cache.clear();
  cache.set(svg, out);
  return out;
}
