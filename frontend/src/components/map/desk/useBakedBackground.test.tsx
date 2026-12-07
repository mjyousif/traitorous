// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type BackgroundPainter,
  useBakedBackground,
} from './useBakedBackground';

function Baked({ paint }: { paint: BackgroundPainter }) {
  const ref = useRef<HTMLDivElement>(null);
  useBakedBackground(ref, paint);
  return <div ref={ref} data-testid="baked" />;
}

describe('useBakedBackground', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('leaves the element alone where there is no ResizeObserver', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    const paint = vi.fn();
    const { getByTestId } = render(<Baked paint={paint} />);
    expect(paint).not.toHaveBeenCalled();
    expect(getByTestId('baked').style.backgroundImage).toBe('');
    expect(getByTestId('baked').dataset.baked).toBeUndefined();
  });

  it('paints at device pixels and shows the image, then clears it on unmount', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    vi.stubGlobal('devicePixelRatio', 2);
    const ctx = {} as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      ctx as never,
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) =>
      done(new Blob(['x'])),
    );
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn(() => 'blob:desk'),
      revokeObjectURL: vi.fn(),
    });
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(300);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(200);
    const paint = vi.fn();

    const { getByTestId, unmount } = render(<Baked paint={paint} />);
    await vi.runAllTimersAsync();

    expect(paint).toHaveBeenCalledWith(ctx, 600, 400, 2);
    const el = getByTestId('baked');
    expect(el.style.backgroundImage).toBe('url("blob:desk")');
    expect(el.dataset.baked).toBe('true');

    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:desk');
    expect(el.style.backgroundImage).toBe('');
    vi.useRealTimers();
  });
});
