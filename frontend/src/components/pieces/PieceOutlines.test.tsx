// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PieceHitArea, PieceHoldOutline, PieceOutline } from './PieceOutlines';
import { getPieceFrame } from './pieceFrame';

const draw = (node: React.ReactNode) =>
  render(<svg>{node}</svg>).container.querySelector('svg') as SVGSVGElement;

describe('PieceOutline', () => {
  it('draws a ring scaled to the style, around a token', () => {
    const frame = getPieceFrame('compact');
    const ring = draw(
      <PieceOutline
        frame={frame}
        radius={20}
        fill="none"
        stroke="red"
        strokeWidth={2}
      />,
    ).querySelector('circle');
    expect(ring).toHaveAttribute('cx', '0');
    expect(ring).toHaveAttribute('cy', '0');
    expect(Number(ring?.getAttribute('r'))).toBeCloseTo(20 * frame.ringScale);
    expect(ring).toHaveAttribute('stroke', 'red');
    expect(ring).toHaveAttribute('stroke-width', '2');
  });
});

describe('PieceHoldOutline', () => {
  it('draws the eight-sided ring scaled by ringScale', () => {
    const frame = getPieceFrame('compact');
    const polygon = draw(
      <PieceHoldOutline
        frame={frame}
        fill="none"
        stroke="red"
        strokeWidth={2}
      />,
    ).querySelector('polygon');
    const pts = (polygon?.getAttribute('points') ?? '')
      .split(' ')
      .map((p) => p.split(',').map(Number));
    expect(pts).toHaveLength(8);
    expect(pts[0][0]).toBeCloseTo(0);
    expect(pts[0][1]).toBeCloseTo(-22 * frame.ringScale);
  });
});

describe('PieceHitArea', () => {
  it('draws a transparent target as big as the frame asks', () => {
    const frame = getPieceFrame('compact');
    const circle = draw(<PieceHitArea frame={frame} />).querySelector('circle');
    expect(circle).toHaveAttribute('r', String(frame.hitRadius));
    expect(circle).toHaveAttribute('fill', 'transparent');
  });

  it('takes the larger of the frame and a finger-sized minimum, around the centre', () => {
    const frame = getPieceFrame('compact');
    const big = draw(
      <PieceHitArea frame={frame} minRadius={24} />,
    ).querySelector('circle');
    expect(big).toHaveAttribute('r', '24');
    const small = draw(
      <PieceHitArea frame={frame} minRadius={5} />,
    ).querySelector('circle');
    expect(small).toHaveAttribute('r', String(frame.hitRadius));
  });
});
