// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BrandEmblem } from './BrandEmblem';

describe('BrandEmblem', () => {
  it('is a div with a 30px brand mark by default', () => {
    const { container } = render(<BrandEmblem />);
    const badge = container.firstElementChild as HTMLElement;
    expect(badge.tagName).toBe('DIV');
    const mark = badge.querySelector('img');
    expect(mark).toHaveAttribute('width', '30');
    expect(mark).toHaveAttribute('aria-hidden', 'true');
    expect(mark).toHaveAttribute('alt', '');
  });

  it('draws the same file as the browser tab icon', () => {
    const { container } = render(<BrandEmblem />);
    expect(container.querySelector('img')).toHaveAttribute(
      'src',
      '/favicon.svg',
    );
  });

  it('can be a span with a smaller icon and the caller’s own class', () => {
    const { container } = render(
      <BrandEmblem as="span" iconSize={18} className="phone" />,
    );
    const badge = container.firstElementChild as HTMLElement;
    expect(badge.tagName).toBe('SPAN');
    expect(badge).toHaveClass('phone');
    expect(badge.querySelector('img')).toHaveAttribute('width', '18');
  });
});
