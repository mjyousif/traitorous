// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { edgeEnd, edgeStart, GlassTube } from './themedArrows';

describe('GlassTube', () => {
  it('draws its head last and solid, so nothing shows through it', () => {
    const svg = render(
      <svg>
        <GlassTube
          path="M 0,0 L 100,0"
          head="100,-5 112,0 100,5"
          start={{ x: 0, y: 0 }}
          color="#123456"
          width={4}
        />
      </svg>,
    ).container.querySelector('g') as SVGGElement;
    const head = svg.querySelector('[data-testid="order-arrowhead"]');
    expect(head).toHaveAttribute('fill', '#123456');
    expect(head).not.toHaveAttribute('fill-opacity');
    const paths = [...svg.querySelectorAll('path')];
    const last = paths[paths.length - 1];
    expect(
      last.compareDocumentPosition(head as Element) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});

describe('edges', () => {
  it('leaves and reaches a piece at its edge', () => {
    const a = { x: 0, y: 0 };
    const b = { x: 200, y: 0 };
    expect(edgeStart(a, b, 1)).toEqual({ x: 18, y: 0 });
    expect(edgeEnd(a, b, 1)).toEqual({ x: 182, y: 0 });
  });
});
