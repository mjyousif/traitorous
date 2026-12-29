// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FadingPicture } from './FadingPicture';

const box = { x: 0, y: 0, width: 100, height: 100 };
const onUp = vi.fn();
const draw = (instant = false) =>
  render(
    <StrictMode>
      <svg>
        <title>Map</title>
        <FadingPicture
          url="blob:map"
          box={box}
          duration={500}
          instant={instant}
          onUp={onUp}
          testId="picture"
        />
      </svg>
    </StrictMode>,
  );
const opacity = () => screen.getByTestId('picture').getAttribute('opacity');
const pass = (ms: number) => act(() => vi.advanceTimersByTime(ms));

beforeEach(() => {
  vi.useFakeTimers();
  onUp.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('FadingPicture', () => {
  it('stays out of sight until it has loaded, then comes up by degrees', () => {
    draw();
    pass(1000);
    expect(opacity()).toBe('0');
    fireEvent.load(screen.getByTestId('picture'));
    pass(260);
    expect(Number(opacity())).toBeGreaterThan(0.3);
    expect(Number(opacity())).toBeLessThan(0.7);
    expect(onUp).not.toHaveBeenCalled();
    pass(500);
    expect(opacity()).toBeNull();
    expect(onUp).toHaveBeenCalledTimes(1);
  });

  it('is there at once when the board opens with it', () => {
    draw(true);
    expect(opacity()).toBeNull();
    fireEvent.load(screen.getByTestId('picture'));
    pass(1000);
    expect(opacity()).toBeNull();
    expect(onUp).not.toHaveBeenCalled();
  });

  it('does not fade for a player who asks for less motion', () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: true })),
    );
    draw();
    fireEvent.load(screen.getByTestId('picture'));
    expect(opacity()).toBeNull();
    expect(onUp).toHaveBeenCalled();
  });

  it('does not wait for frames in a tab nobody is looking at', () => {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    draw();
    fireEvent.load(screen.getByTestId('picture'));
    expect(opacity()).toBeNull();
    expect(onUp).toHaveBeenCalled();
  });
});
