// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MapPiece } from '../MapPiece';
import { DEFAULT_RIM, OWN_RIM } from './marks';
import { PieceHoldOutline, PieceOutline } from './PieceOutlines';
import { getPieceFrame } from './pieceFrame';
import { blockPaint } from './styles/BlockPiece';
import { BLOCK_INK } from './themeMarks';

const draw = (node: React.ReactNode) =>
  render(<svg>{node}</svg>).container.querySelector('svg') as SVGSVGElement;

describe('theme pieces', () => {
  it.each([
    ['kriegsspiel', 'block'],
    ['bubble', 'bubble'],
  ] as const)(
    'draws %s pieces with their own body and marks',
    (style, body) => {
      const svg = draw(
        <MapPiece style={style} mark={style} unitType="A" color="#123456" />,
      );
      expect(svg.querySelector(`[data-piece-body="${body}"]`)).not.toBeNull();
      expect(svg.querySelector('text')).toBeNull();
    },
  );

  // The player's own marks on a theme's piece: ivory ink on a block, the power's colour in a
  // bubble, so they read like the theme's own.
  it.each([
    ['kriegsspiel', 'block', BLOCK_INK],
    ['bubble', 'bubble', '#123456'],
  ] as const)(
    "draws the player's marks on %s pieces when they pick them",
    (style, body, ink) => {
      const svg = draw(
        (['A', 'F'] as const).map((unitType) => (
          <MapPiece
            key={unitType}
            style={style}
            mark="letters"
            unitType={unitType}
            color="#123456"
          />
        )),
      );
      expect(svg.querySelectorAll(`[data-piece-body="${body}"]`)).toHaveLength(
        2,
      );
      const letters = [...svg.querySelectorAll('text')];
      expect(letters.map((t) => t.textContent)).toEqual(['A', 'F']);
      for (const letter of letters) {
        expect(letter.getAttribute('fill')).toBe(ink);
      }
    },
  );

  it('uses no filters, and paints each piece with gradients it defines itself', () => {
    const svg = draw(
      (['kriegsspiel', 'bubble'] as const).flatMap((style) =>
        (['A', 'F'] as const).map((unitType) => (
          <MapPiece
            key={style + unitType}
            style={style}
            mark={style}
            unitType={unitType}
            color="#123456"
            rim={OWN_RIM}
          />
        )),
      ),
    );
    expect(svg.querySelector('filter, [filter]')).toBeNull();
    const ids = [...svg.querySelectorAll('linearGradient, radialGradient')].map(
      (g) => g.id,
    );
    expect(new Set(ids).size).toBe(ids.length);
    const used = [...svg.innerHTML.matchAll(/url\(#([^)]+)\)/g)].map(
      (m) => m[1],
    );
    expect(used.length).toBeGreaterThan(0);
    for (const id of used) expect(ids).toContain(id);
    for (const body of svg.querySelectorAll('[data-piece-body]')) {
      const own = [
        ...body.querySelectorAll('linearGradient, radialGradient'),
      ].map((g) => g.id);
      const refs = [...body.innerHTML.matchAll(/url\(#([^)]+)\)/g)].map(
        (m) => m[1],
      );
      for (const id of refs) expect(own).toContain(id);
    }
  });

  it('paints a block deeper than its power, and bands your own in brass', () => {
    const block = (rim: string, variant: 'unit' | 'build' = 'unit') =>
      draw(
        <MapPiece
          style="kriegsspiel"
          mark="kriegsspiel"
          unitType="A"
          color="#34789e"
          rim={rim}
          variant={variant}
        />,
      );
    const theirs = block(DEFAULT_RIM);
    expect(
      theirs.querySelector(`path[fill="${blockPaint('#34789e')}"]`),
    ).not.toBeNull();
    expect(theirs.querySelector('[id$="-brass"]')).toBeNull();
    expect(block(OWN_RIM).querySelector('[id$="-brass"]')).not.toBeNull();
    // Trouble keeps its own colour
    expect(
      block('#fdba74').querySelector('path[stroke="#fdba74"]'),
    ).not.toBeNull();
    // A planned build is not on the board yet, so it casts no shadow
    expect(block(DEFAULT_RIM, 'build').querySelectorAll('path').length).toBe(
      theirs.querySelectorAll('path').length - 4 + 1,
    );
  });

  it('sparkles only on your own bubble', () => {
    const own = draw(
      <MapPiece
        style="bubble"
        mark="bubble"
        unitType="A"
        color="#123"
        rim={OWN_RIM}
      />,
    );
    const theirs = draw(
      <MapPiece
        style="bubble"
        mark="bubble"
        unitType="A"
        color="#123"
        rim={DEFAULT_RIM}
      />,
    );
    expect(own.querySelectorAll('path').length).toBeGreaterThan(
      theirs.querySelectorAll('path').length,
    );
  });
});

describe('block outlines', () => {
  const frame = getPieceFrame('kriegsspiel');

  it("rings an army's block with a rectangle", () => {
    const ring = draw(
      <PieceOutline
        frame={frame}
        unitType="A"
        radius={24}
        fill="none"
        stroke="red"
        strokeWidth={2}
      />,
    ).querySelector('polygon');
    expect(ring?.getAttribute('points')?.split(' ')).toHaveLength(4);
  });

  it("follows a fleet's bow, and a hold takes the block's shape too", () => {
    const ring = draw(
      <PieceOutline
        frame={frame}
        unitType="F"
        radius={24}
        fill="none"
        stroke="red"
        strokeWidth={2}
      />,
    ).querySelector('polygon');
    const points = (ring?.getAttribute('points') ?? '').split(' ');
    // The bow's tip is as tall as the block is deep
    expect(points).toHaveLength(6);
    const tip = points.map((p) => Number(p.split(',')[0]));
    expect(Math.max(...tip)).toBeGreaterThan(23 * (frame.block ?? 1));
    const hold = draw(
      <PieceHoldOutline
        frame={frame}
        unitType="F"
        fill="none"
        stroke="gold"
        strokeWidth={2}
      />,
    ).querySelector('polygon');
    expect((hold?.getAttribute('points') ?? '').split(' ')).toHaveLength(6);
  });
});
