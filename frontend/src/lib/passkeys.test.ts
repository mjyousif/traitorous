import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  conditionalPasskeyAvailable,
  deletePasskey,
  describePasskeyFailure,
  listPasskeys,
  PASSKEY_NAME_MAX_LENGTH,
  passkeysSupported,
  registerPasskey,
  renamePasskey,
  signInWithPasskey,
} from './passkeys';

const state = vi.hoisted(() => ({ configured: true }));
const auth = vi.hoisted(() => ({
  signInWithPasskey: vi.fn(),
  registerPasskey: vi.fn(),
  passkey: { list: vi.fn(), update: vi.fn(), delete: vi.fn() },
}));

vi.mock('./supabase', () => ({
  get isSupabaseConfigured() {
    return state.configured;
  },
  get supabase() {
    return state.configured ? { auth } : null;
  },
  mapSupabaseUser: (u: { id: string; email: string }) => ({
    id: u.id,
    user_id: u.id,
    email: u.email,
    displayName: 'Envoy',
    isLocalDemo: false,
  }),
}));

const isConditionalMediationAvailable = vi.fn(async () => true);

function stubWebAuthn(present = true) {
  vi.stubGlobal('window', {
    location: { hostname: 'localhost' },
    ...(present
      ? { PublicKeyCredential: { isConditionalMediationAvailable } }
      : {}),
  });
}

describe('passkeys', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.configured = true;
    stubWebAuthn();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('passkeysSupported', () => {
    it('is true with Supabase and WebAuthn', () => {
      expect(passkeysSupported()).toBe(true);
    });

    it('is false in local demo auth', () => {
      state.configured = false;
      expect(passkeysSupported()).toBe(false);
    });

    it('is false without WebAuthn in the browser', () => {
      stubWebAuthn(false);
      expect(passkeysSupported()).toBe(false);
    });
  });

  it('reports conditional UI from the browser', async () => {
    expect(await conditionalPasskeyAvailable()).toBe(true);
    isConditionalMediationAvailable.mockResolvedValueOnce(false);
    expect(await conditionalPasskeyAvailable()).toBe(false);
  });

  describe('describePasskeyFailure', () => {
    it('treats an aborted ceremony as cancelled', () => {
      expect(
        describePasskeyFailure({ code: 'ERROR_CEREMONY_ABORTED' }),
      ).toEqual({ error: null, cancelled: true });
    });

    it('treats a dismissed prompt (NotAllowedError) as cancelled', () => {
      expect(
        describePasskeyFailure({
          code: 'ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY',
          message: 'The operation either timed out or was not allowed.',
          cause: { name: 'NotAllowedError' },
        }),
      ).toEqual({ error: null, cancelled: true });
    });

    it('flags an expired challenge', () => {
      expect(
        describePasskeyFailure({ code: 'webauthn_challenge_expired' }),
      ).toMatchObject({ expired: true });
    });

    it('explains a host the passkeys do not belong to', () => {
      expect(
        describePasskeyFailure({ code: 'ERROR_INVALID_RP_ID' }).error,
      ).toContain("Passkeys aren't set up for localhost");
    });

    it('passes other messages through', () => {
      expect(describePasskeyFailure({ message: 'boom' })).toEqual({
        error: 'boom',
      });
    });
  });

  describe('signInWithPasskey', () => {
    it('maps the signed-in user', async () => {
      auth.signInWithPasskey.mockResolvedValue({
        data: { user: { id: 'u1', email: 'a@b.eu' }, session: {} },
        error: null,
      });
      const res = await signInWithPasskey();
      expect(res).toMatchObject({ user: { id: 'u1' }, error: null });
      expect(auth.signInWithPasskey).toHaveBeenCalledWith({
        options: { signal: undefined },
      });
    });

    it('asks for conditional mediation for autofill', async () => {
      auth.signInWithPasskey.mockResolvedValue({
        data: { user: { id: 'u1', email: 'a@b.eu' }, session: {} },
        error: null,
      });
      const controller = new AbortController();
      await signInWithPasskey({
        conditional: true,
        signal: controller.signal,
      });
      expect(auth.signInWithPasskey).toHaveBeenCalledWith({
        options: { signal: controller.signal, mediation: 'conditional' },
      });
    });

    it('returns cancelled, not an error, when the prompt is dismissed', async () => {
      auth.signInWithPasskey.mockResolvedValue({
        data: { user: null, session: null },
        error: { code: 'ERROR_CEREMONY_ABORTED', message: 'aborted' },
      });
      expect(await signInWithPasskey()).toEqual({
        user: null,
        error: null,
        cancelled: true,
      });
    });

    it('returns expired for a stale challenge', async () => {
      auth.signInWithPasskey.mockResolvedValue({
        data: { user: null, session: null },
        error: { code: 'webauthn_challenge_expired', message: 'expired' },
      });
      expect(await signInWithPasskey()).toMatchObject({
        user: null,
        expired: true,
      });
    });

    it('does nothing in local demo auth', async () => {
      state.configured = false;
      const res = await signInWithPasskey();
      expect(res.user).toBeNull();
      expect(res.error).toBeTruthy();
      expect(auth.signInWithPasskey).not.toHaveBeenCalled();
    });
  });

  it('registers a passkey', async () => {
    auth.registerPasskey.mockResolvedValue({
      data: { id: 'pk1', created_at: '2026-12-01T00:00:00Z' },
      error: null,
    });
    expect(await registerPasskey()).toEqual({
      passkey: { id: 'pk1', created_at: '2026-12-01T00:00:00Z' },
      error: null,
    });
  });

  it('reports a failed list read as an error, not an empty list', async () => {
    auth.passkey.list.mockResolvedValue({
      data: null,
      error: { message: 'network down' },
    });
    expect(await listPasskeys()).toEqual({
      passkeys: null,
      error: 'network down',
    });
  });

  it('lists passkeys', async () => {
    auth.passkey.list.mockResolvedValue({ data: [], error: null });
    expect(await listPasskeys()).toEqual({ passkeys: [], error: null });
  });

  it('trims a new name and rejects an empty or too long one', async () => {
    auth.passkey.update.mockResolvedValue({
      data: { id: 'pk1', friendly_name: 'Laptop' },
      error: null,
    });
    await renamePasskey('pk1', '  Laptop  ');
    expect(auth.passkey.update).toHaveBeenCalledWith({
      passkeyId: 'pk1',
      friendlyName: 'Laptop',
    });

    expect((await renamePasskey('pk1', '   ')).error).toBeTruthy();
    expect(
      (await renamePasskey('pk1', 'x'.repeat(PASSKEY_NAME_MAX_LENGTH + 1)))
        .error,
    ).toBeTruthy();
    expect(auth.passkey.update).toHaveBeenCalledTimes(1);
  });

  it('deletes a passkey', async () => {
    auth.passkey.delete.mockResolvedValue({ data: null, error: null });
    expect(await deletePasskey('pk1')).toEqual({ error: null });
    expect(auth.passkey.delete).toHaveBeenCalledWith({ passkeyId: 'pk1' });
  });
});
