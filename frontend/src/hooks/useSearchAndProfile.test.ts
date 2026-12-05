// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ViewMode } from '../utils/viewMode';
import { useSearchAndProfile } from './useSearchAndProfile';

function renderSearch(viewMode: ViewMode) {
  return renderHook(
    ({ mode }) =>
      useSearchAndProfile({
        viewMode: mode,
        setViewMode: vi.fn(),
        authUser: null,
        matchPasscodes: {},
        confirmIfDirty: async () => true,
        closeAdminTools: vi.fn(),
        enterSeat: vi.fn(),
        watchGame: vi.fn(),
        openGameOverModal: vi.fn(),
        triggerToast: vi.fn(),
      } as unknown as Parameters<typeof useSearchAndProfile>[0]),
    { initialProps: { mode: viewMode } },
  );
}

const pressCtrlK = () =>
  act(() => {
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }),
    );
  });

describe('useSearchAndProfile: the Ctrl+K shortcut', () => {
  it('opens search from the lobby', () => {
    const { result } = renderSearch('lobby');
    pressCtrlK();
    expect(result.current.searchModalOpen).toBe(true);
  });

  it('does nothing on the board', () => {
    const { result, rerender } = renderSearch('multiplayer');
    pressCtrlK();
    expect(result.current.searchModalOpen).toBe(false);
    rerender({ mode: 'sandbox' });
    pressCtrlK();
    expect(result.current.searchModalOpen).toBe(false);
  });
});
