// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '../types/diplomacy';
import {
  DEFAULT_DISPLAY_PREFS,
  type DisplayPrefs,
} from '../utils/displayPrefs';
import { useDisplayPrefs } from './useDisplayPrefs';

const supabase = vi.hoisted(() => ({
  fetchLegacyAccountDisplayPrefs: vi.fn(),
}));
vi.mock('../lib/supabase', () => supabase);

const STORAGE_KEY = 'traitorous_display_prefs';
const ALICE: AuthUser = {
  id: 'user-alice',
  email: 'alice@example.test',
  displayName: 'Alice',
};
const BOB: AuthUser = {
  id: 'user-bob',
  email: 'bob@example.test',
  displayName: 'Bob',
};
const FLAGS: DisplayPrefs = {
  theme: 'default',
  pieceStyle: 'flags',
  unitMark: 'nato',
  themeUnitMark: 'theme',
  unitSize: 80,
  uiSpacing: 'normal',
  territoryNames: 'full',
  orderButtons: 'symbols',
  cameraPosition: 'top-right',
  smoothZoom: true,
  standingsSort: 'score',
  soundNotifications: true,
  soundEvents: DEFAULT_DISPLAY_PREFS.soundEvents,
  soundWhen: 'background',
};
const SEATED: DisplayPrefs = {
  theme: 'default',
  pieceStyle: 'seated',
  unitMark: 'letters',
  themeUnitMark: 'theme',
  unitSize: 80,
  uiSpacing: 'normal',
  territoryNames: 'full',
  orderButtons: 'symbols',
  cameraPosition: 'top-right',
  smoothZoom: true,
  standingsSort: 'score',
  soundNotifications: true,
  soundEvents: DEFAULT_DISPLAY_PREFS.soundEvents,
  soundWhen: 'background',
};

/** A promise the test settles by hand, to hold an account read open. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const storedPrefs = () =>
  JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');

beforeEach(() => {
  localStorage.clear();
  supabase.fetchLegacyAccountDisplayPrefs.mockReset();
  supabase.fetchLegacyAccountDisplayPrefs.mockResolvedValue({
    prefs: null,
    error: null,
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useDisplayPrefs in this browser', () => {
  it('starts on the defaults when nothing was chosen here', () => {
    const { result } = renderHook(() => useDisplayPrefs(null));
    expect(result.current.prefs).toEqual(DEFAULT_DISPLAY_PREFS);
  });

  it('writes the theme on <html> so portalled modals follow it', () => {
    const { result } = renderHook(() => useDisplayPrefs(null));
    expect(document.documentElement.dataset.theme).toBe('default');
    act(() => result.current.updatePrefs({ theme: '1901' }));
    expect(document.documentElement.dataset.theme).toBe('1901');
  });

  it("starts on this browser's saved choice", () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(FLAGS));
    const { result } = renderHook(() => useDisplayPrefs(null));
    expect(result.current.prefs).toEqual(FLAGS);
  });

  it('replaces an edited or corrupt saved value setting by setting', () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ pieceStyle: '3d', unitMark: 'nato' }),
    );
    const { result } = renderHook(() => useDisplayPrefs(null));
    expect(result.current.prefs).toEqual({
      ...DEFAULT_DISPLAY_PREFS,
      unitMark: 'nato',
    });
  });

  it('applies a change at once and saves only that setting in this browser', () => {
    const { result } = renderHook(() => useDisplayPrefs(null));
    act(() => result.current.updatePrefs({ pieceStyle: 'compact' }));
    expect(result.current.prefs.pieceStyle).toBe('compact');
    expect(storedPrefs()).toEqual({ pieceStyle: 'compact' });
  });

  it('keeps settings this version does not know, so an older tab cannot erase them', () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ pieceStyle: 'hologram', futureSetting: 7 }),
    );
    const { result } = renderHook(() => useDisplayPrefs(null));
    act(() => result.current.updatePrefs({ unitMark: 'letters' }));
    expect(storedPrefs()).toEqual({
      pieceStyle: 'hologram',
      futureSetting: 7,
      unitMark: 'letters',
    });
  });

  it("does not overwrite another tab's change with this tab's stale copy", () => {
    const { result } = renderHook(() => useDisplayPrefs(null));
    // Another tab picks flags; this tab, which has not heard yet, changes the theme
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ pieceStyle: 'flags' }));
    act(() => result.current.updatePrefs({ theme: 'aero' }));
    expect(storedPrefs()).toEqual({ pieceStyle: 'flags', theme: 'aero' });
  });

  it('follows a change made in another tab', () => {
    const { result } = renderHook(() => useDisplayPrefs(null));
    act(() => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(FLAGS));
      window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }));
    });
    expect(result.current.prefs).toEqual(FLAGS);
  });

  it('goes back to the defaults when another tab clears site storage', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(FLAGS));
    const { result } = renderHook(() => useDisplayPrefs(null));
    act(() => {
      localStorage.clear();
      window.dispatchEvent(new StorageEvent('storage', { key: null }));
    });
    expect(result.current.prefs).toEqual(DEFAULT_DISPLAY_PREFS);
  });

  it('ignores other keys changing in another tab', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(FLAGS));
    const { result } = renderHook(() => useDisplayPrefs(null));
    const before = result.current.prefs;
    act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', { key: 'traitorous_sidebar_widths' }),
      );
    });
    expect(result.current.prefs).toBe(before);
  });
});

describe('useDisplayPrefs for a signed-in player', () => {
  it('keeps the same settings when a player signs in, switches or signs out', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(FLAGS));
    const { result, rerender } = renderHook(
      ({ user }: { user: AuthUser | null }) => useDisplayPrefs(user),
      { initialProps: { user: null as AuthUser | null } },
    );
    rerender({ user: ALICE });
    rerender({ user: BOB });
    rerender({ user: null });
    expect(result.current.prefs).toEqual(FLAGS);
    expect(supabase.fetchLegacyAccountDisplayPrefs).not.toHaveBeenCalled();
  });
});

describe('carrying settings over from the account, once', () => {
  it("copies the account's old choice into a browser that has none", async () => {
    supabase.fetchLegacyAccountDisplayPrefs.mockResolvedValue({
      prefs: FLAGS,
      error: null,
    });
    const { result } = renderHook(() => useDisplayPrefs(ALICE));
    await waitFor(() => expect(result.current.prefs).toEqual(FLAGS));
    expect(supabase.fetchLegacyAccountDisplayPrefs).toHaveBeenCalledWith(ALICE);
    expect(storedPrefs()).toEqual(FLAGS);
  });

  it('cleans what the account held, since players can edit their own metadata', async () => {
    supabase.fetchLegacyAccountDisplayPrefs.mockResolvedValue({
      prefs: { pieceStyle: 'hologram', unitMark: 'nato' },
      error: null,
    });
    const { result } = renderHook(() => useDisplayPrefs(ALICE));
    await waitFor(() => expect(result.current.prefs.unitMark).toBe('nato'));
    expect(result.current.prefs).toEqual({
      ...DEFAULT_DISPLAY_PREFS,
      unitMark: 'nato',
    });
  });

  it('does not read the account when this browser already has settings', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(SEATED));
    const { result } = renderHook(() => useDisplayPrefs(ALICE));
    expect(supabase.fetchLegacyAccountDisplayPrefs).not.toHaveBeenCalled();
    expect(result.current.prefs).toEqual(SEATED);
  });

  it('carries over when the player signs in after the page has loaded', async () => {
    supabase.fetchLegacyAccountDisplayPrefs.mockResolvedValue({
      prefs: FLAGS,
      error: null,
    });
    const { result, rerender } = renderHook(
      ({ user }: { user: AuthUser | null }) => useDisplayPrefs(user),
      { initialProps: { user: null as AuthUser | null } },
    );
    expect(supabase.fetchLegacyAccountDisplayPrefs).not.toHaveBeenCalled();
    rerender({ user: ALICE });
    await waitFor(() => expect(result.current.prefs).toEqual(FLAGS));
  });

  it('keeps the defaults when the account has nothing or cannot be read', async () => {
    supabase.fetchLegacyAccountDisplayPrefs.mockResolvedValue({
      prefs: null,
      error: 'offline',
    });
    const { result } = renderHook(() => useDisplayPrefs(ALICE));
    await waitFor(() =>
      expect(supabase.fetchLegacyAccountDisplayPrefs).toHaveBeenCalled(),
    );
    expect(result.current.prefs).toEqual(DEFAULT_DISPLAY_PREFS);
    expect(storedPrefs()).toBeNull();
  });

  it('keeps a change made while the account was being read', async () => {
    const read = deferred<{ prefs: unknown; error: string | null }>();
    supabase.fetchLegacyAccountDisplayPrefs.mockReturnValue(read.promise);
    const { result } = renderHook(() => useDisplayPrefs(ALICE));
    act(() => result.current.updatePrefs({ pieceStyle: 'compact' }));
    await act(async () => read.resolve({ prefs: FLAGS, error: null }));
    expect(result.current.prefs.pieceStyle).toBe('compact');
    expect(result.current.prefs.unitMark).toBe(DEFAULT_DISPLAY_PREFS.unitMark);
    expect(storedPrefs()).toEqual({ pieceStyle: 'compact' });
  });

  it("does not carry Alice's settings over once Bob has signed in instead", async () => {
    const aliceRead = deferred<{ prefs: unknown; error: string | null }>();
    supabase.fetchLegacyAccountDisplayPrefs.mockImplementation(
      (user: AuthUser) =>
        user.id === ALICE.id
          ? aliceRead.promise
          : Promise.resolve({ prefs: null, error: null }),
    );
    const { result, rerender } = renderHook(
      ({ user }: { user: AuthUser | null }) => useDisplayPrefs(user),
      { initialProps: { user: ALICE as AuthUser | null } },
    );
    rerender({ user: BOB });
    await act(async () => aliceRead.resolve({ prefs: FLAGS, error: null }));
    expect(result.current.prefs).toEqual(DEFAULT_DISPLAY_PREFS);
    expect(storedPrefs()).toBeNull();
  });
});
