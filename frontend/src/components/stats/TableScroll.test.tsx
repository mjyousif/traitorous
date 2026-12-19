// @vitest-environment jsdom
import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TableScroll } from './TableScroll';

function setScrollMetrics(
  el: HTMLElement,
  {
    scrollWidth,
    clientWidth,
    scrollLeft = 0,
  }: { scrollWidth: number; clientWidth: number; scrollLeft?: number },
) {
  Object.defineProperty(el, 'scrollWidth', {
    value: scrollWidth,
    configurable: true,
  });
  Object.defineProperty(el, 'clientWidth', {
    value: clientWidth,
    configurable: true,
  });
  Object.defineProperty(el, 'scrollLeft', {
    value: scrollLeft,
    writable: true,
    configurable: true,
  });
}

describe('TableScroll', () => {
  it('marks overflow and edge scroll state as the table scrolls horizontally', () => {
    const { container } = render(
      <TableScroll>
        <table>
          <tbody>
            <tr>
              <td>Country</td>
              <td>Win</td>
            </tr>
          </tbody>
        </table>
      </TableScroll>,
    );

    const root = container.firstElementChild as HTMLElement;
    const scroller = container.querySelector('table')
      ?.parentElement as HTMLElement;

    expect(root.dataset.overflow).toBe('false');
    expect(root.dataset.scrollLeft).toBe('false');
    expect(root.dataset.scrollRight).toBe('false');

    setScrollMetrics(scroller, {
      scrollWidth: 600,
      clientWidth: 340,
      scrollLeft: 0,
    });
    fireEvent.scroll(scroller);
    expect(root.dataset.overflow).toBe('true');
    expect(root.dataset.scrollLeft).toBe('false');
    expect(root.dataset.scrollRight).toBe('true');

    scroller.scrollLeft = 120;
    fireEvent.scroll(scroller);
    expect(root.dataset.scrollLeft).toBe('true');
    expect(root.dataset.scrollRight).toBe('true');

    scroller.scrollLeft = 260;
    fireEvent.scroll(scroller);
    expect(root.dataset.scrollLeft).toBe('true');
    expect(root.dataset.scrollRight).toBe('false');
  });
});
