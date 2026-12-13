// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCountdown } from './PhaseTimerWidget';

describe('useCountdown (#765)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('retries onExpire with backoff when remainingSeconds stays 0, and stops when phase advances', () => {
    const onExpire = vi.fn();
    const { rerender } = renderHook(
      ({ rem }: { rem: number | null }) => useCountdown(rem, onExpire),
      { initialProps: { rem: 0 as number | null } },
    );

    // Fires immediately when remainingSeconds is already 0
    expect(onExpire).toHaveBeenCalledTimes(1);

    // Retries at 1000ms, then 2000ms, then 4000ms
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(onExpire).toHaveBeenCalledTimes(2);

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(onExpire).toHaveBeenCalledTimes(3);

    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(onExpire).toHaveBeenCalledTimes(4);

    // Phase advances and server sends a fresh duration: retry timer stops
    rerender({ rem: 900 });
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(onExpire).toHaveBeenCalledTimes(4);
  });

  it('stops retrying when remainingSeconds becomes null', () => {
    const onExpire = vi.fn();
    const { rerender } = renderHook(
      ({ rem }: { rem: number | null }) => useCountdown(rem, onExpire),
      { initialProps: { rem: 0 as number | null } },
    );
    expect(onExpire).toHaveBeenCalledTimes(1);

    rerender({ rem: null });
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(onExpire).toHaveBeenCalledTimes(1);
  });
});
