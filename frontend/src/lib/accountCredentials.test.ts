import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  hasPasswordIdentity,
  requestPasswordReset,
  updateAccountEmail,
  updateAccountPassword,
} from './accountCredentials';
import { getLocalStoredUser, setLocalStoredUser } from './localAuthStorage';

const supabaseMock = vi.hoisted(() => ({
  auth: {
    updateUser: vi.fn(),
  },
}));

let useSupabase = false;

vi.mock('./supabase', () => ({
  get supabase() {
    return useSupabase ? supabaseMock : null;
  },
  getAuthHeaders: vi.fn(async () => ({})),
}));

describe('accountCredentials', () => {
  beforeEach(() => {
    const store: Record<string, string> = {};
    globalThis.localStorage = {
      getItem: (k: string) => store[k] ?? null,
      setItem: (k: string, v: string) => {
        store[k] = v;
      },
      removeItem: (k: string) => {
        delete store[k];
      },
      clear: () => {
        Object.keys(store).forEach((k) => delete store[k]);
      },
      key: () => null,
      length: 0,
    } as Storage;
    vi.stubGlobal('window', { location: { origin: 'http://localhost:5173' } });
    useSupabase = false;
    supabaseMock.auth.updateUser.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('validates identifier and posts /api/account/password-reset when Supabase is enabled', async () => {
    expect(await requestPasswordReset(' ')).toEqual({
      sent: false,
      error: 'Please enter a valid email address or username.',
    });
    expect(await requestPasswordReset('a@')).toEqual({
      sent: false,
      error: 'Please enter a valid email address or username.',
    });

    // Local demo mode returns sent without network call
    expect(await requestPasswordReset('Metternich')).toEqual({
      sent: true,
      error: null,
    });

    useSupabase = true;
    const fetchSpy = vi.fn(
      async () =>
        new Response(JSON.stringify({ sent: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    );
    vi.stubGlobal('fetch', fetchSpy);

    expect(await requestPasswordReset('Metternich')).toEqual({
      sent: true,
      error: null,
    });
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringMatching(/\/account\/password-reset$/),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          identifier: 'Metternich',
          redirect_to: 'http://localhost:5173',
        }),
      }),
    );

    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ detail: 'Too many requests.' }), {
        status: 429,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    expect(await requestPasswordReset('Metternich')).toEqual({
      sent: false,
      error: 'Too many requests.',
    });
  });

  it('validates and updates password via Supabase Auth', async () => {
    expect(await updateAccountPassword('short', 'short')).toEqual({
      error: 'Password must be at least 6 characters.',
    });
    expect(await updateAccountPassword('secret123', 'mismatch')).toEqual({
      error: 'Passwords do not match.',
    });

    useSupabase = true;
    supabaseMock.auth.updateUser.mockResolvedValueOnce({ error: null });
    expect(await updateAccountPassword('secret123', 'secret123')).toEqual({
      error: null,
    });
    expect(supabaseMock.auth.updateUser).toHaveBeenCalledWith({
      password: 'secret123',
    });
  });

  it('validates and updates email in Supabase and local demo modes', async () => {
    expect(await updateAccountEmail('bad-email', 'old@eu.test')).toEqual({
      error: 'Please enter a valid email address.',
    });
    expect(await updateAccountEmail('OLD@eu.test', 'old@eu.test')).toEqual({
      error: 'Please enter a different email address.',
    });

    setLocalStoredUser({
      id: 'local_1',
      email: 'old@eu.test',
      displayName: 'Talleyrand',
      isLocalDemo: true,
    });
    const localRes = await updateAccountEmail('new@eu.test', 'old@eu.test');
    expect(localRes.error).toBeNull();
    expect(localRes.user?.email).toBe('new@eu.test');
    expect(getLocalStoredUser()?.email).toBe('new@eu.test');

    useSupabase = true;
    supabaseMock.auth.updateUser.mockResolvedValueOnce({ error: null });
    const sbRes = await updateAccountEmail('new@eu.test', 'old@eu.test');
    expect(sbRes.error).toBeNull();
    expect(sbRes.message).toContain(
      'both your current and new email addresses',
    );
    expect(supabaseMock.auth.updateUser).toHaveBeenCalledWith(
      { email: 'new@eu.test' },
      { emailRedirectTo: 'http://localhost:5173' },
    );
  });

  it('detects password-capable vs OAuth-only accounts', () => {
    expect(
      hasPasswordIdentity({
        id: 'u1',
        email: 'a@b.eu',
        displayName: 'Talleyrand',
        authProviders: ['google'],
      }),
    ).toBe(false);
    expect(
      hasPasswordIdentity({
        id: 'u1',
        email: 'a@b.eu',
        displayName: 'Talleyrand',
        authProviders: ['google', 'email'],
      }),
    ).toBe(true);
    expect(
      hasPasswordIdentity({
        id: 'local_oauth_discord',
        email: 'commander.discord@diplomacy.local',
        displayName: 'Envoy',
      }),
    ).toBe(false);
    expect(
      hasPasswordIdentity({
        id: 'u1',
        email: 'a@b.eu',
        displayName: 'Talleyrand',
      }),
    ).toBe(true);
  });
});
