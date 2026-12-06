// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BrandEmblem } from './BrandEmblem';

describe('BrandEmblem', () => {
  it('is a div with a 22px brand mark by default', () => {
    const { container } = render(<BrandEmblem />);
    const badge = container.firstElementChild as HTMLElement;
    expect(badge.tagName).toBe('DIV');
    const svg = badge.querySelector('svg');
    expect(svg).toHaveAttribute('width', '22');
    expect(svg).toHaveAttribute('aria-hidden', 'true');
  });

  it('can be a span with a smaller icon and the caller’s own class', () => {
    const { container } = render(
      <BrandEmblem as="span" iconSize={18} className="phone" />,
    );
    const badge = container.firstElementChild as HTMLElement;
    expect(badge.tagName).toBe('SPAN');
    expect(badge).toHaveClass('phone');
    expect(badge.querySelector('svg')).toHaveAttribute('width', '18');
  });
});
