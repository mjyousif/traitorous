// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MapPiece } from '../MapPiece';
import { DEFAULT_RIM, OWN_RIM } from './marks';
import { PieceHoldOutline, PieceOutline } from './PieceOutlines';
import { getPieceFrame } from './pieceFrame';

const draw = (node: React.ReactNode) =>
  render(<svg>{node}</svg>).container.querySelector('svg') as SVGSVGElement;

describe('theme pieces', () => {
  it.each([
    ['kriegsspiel', 'block'],
    ['bubble', 'bubble'],
  ] as const)(
    'draws %s pieces with their own body, whatever the mark',
    (style, body) => {
      const svg = draw(
        <MapPiece
          style={style}
          mark="letters"
          unitType="A"
          color="#123456"
          frame={getPieceFrame(style)}
        />,
      );
      expect(svg.querySelector(`[data-piece-body="${body}"]`)).not.toBeNull();
      expect(svg.querySelector('text')).toBeNull();
    },
  );

  it('uses no gradients or filters', () => {
    const svg = draw(
      <>
        {(['kriegsspiel', 'bubble'] as const).flatMap((style) =>
          (['A', 'F'] as const).map((unitType) => (
            <MapPiece
              key={style + unitType}
              style={style}
              mark={style}
              unitType={unitType}
              color="#123456"
              rim={OWN_RIM}
              frame={getPieceFrame(style)}
            />
          )),
        )}
      </>,
    );
    expect(svg.innerHTML).not.toMatch(/url\(#|Gradient|<filter/);
  });

  it('sparkles only on your own bubble', () => {
    const own = draw(
      <MapPiece
        style="bubble"
        mark="bubble"
        unitType="A"
        color="#123"
        rim={OWN_RIM}
        frame={getPieceFrame('bubble')}
      />,
    );
    const theirs = draw(
      <MapPiece
        style="bubble"
        mark="bubble"
        unitType="A"
        color="#123"
        rim={DEFAULT_RIM}
        frame={getPieceFrame('bubble')}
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
    expect(points).toHaveLength(5);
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
    expect((hold?.getAttribute('points') ?? '').split(' ')).toHaveLength(5);
  });
});
