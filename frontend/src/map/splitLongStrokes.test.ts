import { describe, expect, it } from 'vitest';
import {
  isPreSplitAsset,
  markPreSplitAsset,
  parsePath,
  SEGMENTS_PER_PIECE,
  SPLIT_MIN_SEGMENTS,
  splitLongStrokes,
  splitPathData,
} from './splitLongStrokes';

/** An open zig-zag of `n` relative line segments. */
const zigzag = (n: number) =>
  `m 10,10 ${Array.from({ length: n }, (_, i) => `l 3,${i % 2 ? 2 : -2}`).join(' ')}`;

const segmentsOf = (d: string) =>
  (parsePath(d) ?? []).flatMap((s) =>
    s.segs.map((g) =>
      [g.from, g.cmd, g.args].flat(2).map((v) => Math.round(Number(v) * 1e3)),
    ),
  );

describe('splitPathData', () => {
  it('leaves a path of up to SPLIT_MIN_SEGMENTS segments whole', () => {
    expect(splitPathData(zigzag(SPLIT_MIN_SEGMENTS))).toBeNull();
  });

  it('cuts a long path into pieces that each start on the previous piece’s last segment', () => {
    const d = zigzag(200);
    const pieces = splitPathData(d) ?? [];
    expect(pieces).toHaveLength(Math.ceil(200 / SEGMENTS_PER_PIECE));
    const segs = pieces.map(segmentsOf);
    for (const s of segs)
      expect(s.length).toBeLessThanOrEqual(SEGMENTS_PER_PIECE + 1);
    for (let i = 1; i < segs.length; i++) {
      expect(segs[i][0]).toEqual(segs[i - 1][segs[i - 1].length - 1]);
    }
    // Same segments as the original, once each apart from the shared ones.
    const joined = segs.flatMap((s, i) => (i === 0 ? s : s.slice(1)));
    expect(joined).toEqual(segmentsOf(d));
  });

  it('lets the last piece of a closed outline run on into its first segment', () => {
    const d = `${zigzag(100)} z`;
    const pieces = splitPathData(d) ?? [];
    const first = segmentsOf(pieces[0]);
    const last = segmentsOf(pieces[pieces.length - 1]);
    expect(last[last.length - 1]).toEqual(first[0]);
  });

  it('keeps curves, in absolute coordinates', () => {
    const d = `M 0,0 ${Array.from({ length: 100 }, () => 'c 1,1 2,1 3,0').join(' ')}`;
    const pieces = splitPathData(d) ?? [];
    expect(pieces[1].startsWith('M117,0C118,1,119,1,120,0')).toBe(true);
  });

  it('reads numbers written with an exponent', () => {
    expect(
      parsePath('M 0,0 l 1e-5,2 L 3E2,4')?.[0].segs.map((g) => g.args),
    ).toEqual([
      [0.00001, 2],
      [300, 4],
    ]);
  });

  it('gives up on numbers that follow a Z with no command', () => {
    expect(parsePath('M 0,0 L 1,1 Z 4,4')).toBeNull();
  });

  it('leaves paths with S, T or A commands whole', () => {
    expect(splitPathData(`${zigzag(100)} s 1,1 2,2`)).toBeNull();
    expect(splitPathData(`${zigzag(100)} a 1 1 0 0 1 2 2`)).toBeNull();
  });
});

describe('splitLongStrokes', () => {
  const long = zigzag(120);

  it('turns a long unfilled path into a group carrying its attributes', () => {
    const out = splitLongStrokes(
      `<svg><path id="Shape" style="fill:none;stroke:#000;filter:url(#f)" d="${long}" /></svg>`,
    );
    expect(out).toMatch(
      /^<svg><g id="Shape" style="fill:none;stroke:#000;filter:url\(#f\)">/,
    );
    expect(out.match(/<path d=/g)).toHaveLength(3);
  });

  it('fades the pieces as one group instead of each stroke', () => {
    const out = splitLongStrokes(
      `<path style="fill:none;stroke:#000;stroke-opacity:0.5" opacity="0.5" d="${long}"/>`,
    );
    expect(out).toContain('opacity="0.25"');
    expect(out).not.toContain('stroke-opacity');
  });

  it('leaves filled, dashed and marked paths alone', () => {
    for (const extra of [
      'style="fill:#f4d7b5"',
      'fill="none" stroke-dasharray="4 2"',
      'style="fill:none;marker-end:url(#a)"',
      'stroke="#000"',
    ]) {
      const tag = `<path ${extra} d="${long}" />`;
      expect(splitLongStrokes(tag)).toBe(tag);
    }
  });

  it('tracks pre-split art assets without mutating their object shape', () => {
    const asset = { kind: 'svg' as const, svg: '<svg/>' };
    expect(isPreSplitAsset(asset)).toBe(false);
    markPreSplitAsset(asset);
    expect(isPreSplitAsset(asset)).toBe(true);
    expect(Object.keys(asset)).toEqual(['kind', 'svg']);
  });
});
