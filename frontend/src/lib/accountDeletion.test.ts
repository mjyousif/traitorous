// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearAccountStorage, deleteOwnAccount } from './accountDeletion';

const signOut = vi.fn(async (_opts?: unknown) => ({ error: null }));
const authedFetch = vi.fn();

vi.mock('./supabase', () => ({
  authedFetch: (...args: unknown[]) => authedFetch(...args),
  supabase: { auth: { signOut: (opts?: unknown) => signOut(opts) } },
}));

describe('account deletion', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });
  afterEach(() => localStorage.clear());

  it('clears only the storage that belongs to the account', () => {
    localStorage.setItem('traitorous_display_prefs_user-1', '{}');
    localStorage.setItem('traitorous_display_prefs_user-2', '{}');
    localStorage.setItem('traitorous_display_prefs', '{}');
    localStorage.setItem('traitorous_press_read_v2:mp_1:FRANCE', '{}');
    localStorage.setItem('traitorous_press_read_index_v1', '[]');
    localStorage.setItem('traitorous_sidebar_widths', '{}');

    clearAccountStorage('user-1');

    expect(Object.keys(localStorage).sort()).toEqual([
      'traitorous_display_prefs',
      'traitorous_display_prefs_user-2',
      'traitorous_sidebar_widths',
    ]);
  });

  it('sends a bare DELETE and drops the local session once it succeeds', async () => {
    localStorage.setItem('traitorous_display_prefs_user-1', '{}');
    authedFetch.mockResolvedValue(
      new Response(
        JSON.stringify({
          status: 'deleted',
          vacated_games: 0,
          detached_games: 1,
          deleted_games: 0,
        }),
        { status: 200 },
      ),
    );

    const { result, error } = await deleteOwnAccount('user-1');

    expect(error).toBeNull();
    expect(result?.detached_games).toBe(1);
    const [url, init] = authedFetch.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/api\/account$/);
    expect(init.method).toBe('DELETE');
    expect(init.body).toBeUndefined();
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(localStorage.getItem('traitorous_display_prefs_user-1')).toBeNull();
  });

  it('keeps the session and storage when the server refuses', async () => {
    localStorage.setItem('traitorous_display_prefs_user-1', '{}');
    authedFetch.mockResolvedValue(
      new Response(JSON.stringify({ detail: 'Try again.' }), { status: 503 }),
    );

    const { result, error } = await deleteOwnAccount('user-1');

    expect(result).toBeNull();
    expect(error).toBe('Try again.');
    expect(signOut).not.toHaveBeenCalled();
    expect(localStorage.getItem('traitorous_display_prefs_user-1')).toBe('{}');
  });
});
