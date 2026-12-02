import type { PasskeyListItem } from '@supabase/supabase-js';
import type { AuthUser } from '../types/diplomacy';
import { isSupabaseConfigured, mapSupabaseUser, supabase } from './supabase';

/**
 * Passkey sign-in and management through Supabase Auth's built-in passkeys (beta).
 *
 * A passkey sign-in ends in an ordinary Supabase session, so the backend verifies its token
 * like any other. Passkeys only work on the relying party's domain set in the Supabase
 * dashboard, so on any other host (localhost, a Cloud Run URL) the browser refuses the
 * ceremony and `describePasskeyFailure` explains why.
 */

export type Passkey = PasskeyListItem;

export const PASSKEY_NAME_MAX_LENGTH = 120;

export interface PasskeySignInResult {
  user: AuthUser | null;
  error: string | null;
  /** The player dismissed the browser prompt, or the request was aborted. Not an error. */
  cancelled?: boolean;
  /** The challenge ran out before a passkey was picked; asking again fetches a new one. */
  expired?: boolean;
}

interface PasskeyFailure {
  error: string | null;
  cancelled?: boolean;
  expired?: boolean;
}

/** Passkeys need a real Supabase project and a browser with WebAuthn. Local demo auth has neither. */
export function passkeysSupported(): boolean {
  return (
    isSupabaseConfigured &&
    supabase !== null &&
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential !== 'undefined'
  );
}

/** Whether the browser can offer passkeys in the email field's autofill list. */
export async function conditionalPasskeyAvailable(): Promise<boolean> {
  if (!passkeysSupported()) return false;
  try {
    const check = window.PublicKeyCredential.isConditionalMediationAvailable;
    return typeof check === 'function' ? await check() : false;
  } catch {
    return false;
  }
}

/**
 * Turns a failed passkey call into what the player should see. `WebAuthnError` carries the
 * browser's reason in `code` (and the raw DOMException in `cause`); `AuthError` carries the
 * server's `code`.
 */
export function describePasskeyFailure(err: unknown): PasskeyFailure {
  const e = (err ?? {}) as {
    code?: string;
    message?: string;
    name?: string;
    cause?: { name?: string };
  };
  const causeName = e.cause?.name ?? e.name;
  if (
    e.code === 'ERROR_CEREMONY_ABORTED' ||
    causeName === 'AbortError' ||
    causeName === 'NotAllowedError'
  ) {
    // NotAllowedError is what browsers raise when the player closes the prompt or it times out.
    return { error: null, cancelled: true };
  }
  if (e.code === 'webauthn_challenge_expired') {
    return {
      error: 'That passkey request expired. Please try again.',
      expired: true,
    };
  }
  if (
    e.code === 'ERROR_INVALID_DOMAIN' ||
    e.code === 'ERROR_INVALID_RP_ID' ||
    causeName === 'SecurityError'
  ) {
    const host =
      typeof window !== 'undefined' ? window.location.hostname : 'this site';
    return {
      error: `Passkeys aren't set up for ${host}. Open the game at its main address to use them.`,
    };
  }
  if (e.code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED') {
    return {
      error: 'This device already has a passkey for your account.',
    };
  }
  return { error: e.message || 'Passkey request failed.' };
}

function unavailable(): PasskeyFailure {
  return { error: 'Passkeys are not available here.' };
}

export async function signInWithPasskey(
  options: { conditional?: boolean; signal?: AbortSignal } = {},
): Promise<PasskeySignInResult> {
  if (!passkeysSupported() || !supabase)
    return { user: null, ...unavailable() };
  try {
    const { data, error } = await supabase.auth.signInWithPasskey({
      options: {
        signal: options.signal,
        ...(options.conditional ? { mediation: 'conditional' } : {}),
      },
    });
    if (error) return { user: null, ...describePasskeyFailure(error) };
    if (data?.user) return { user: mapSupabaseUser(data.user), error: null };
    return { user: null, error: 'Unable to sign in with that passkey.' };
  } catch (err) {
    return { user: null, ...describePasskeyFailure(err) };
  }
}

/** Adds a passkey for the signed-in player on this device. Needs an active session. */
export async function registerPasskey(): Promise<{
  passkey: Passkey | null;
  error: string | null;
  cancelled?: boolean;
}> {
  if (!passkeysSupported() || !supabase)
    return { passkey: null, ...unavailable() };
  try {
    const { data, error } = await supabase.auth.registerPasskey();
    if (error) {
      const failure = describePasskeyFailure(error);
      return {
        passkey: null,
        error: failure.error,
        cancelled: failure.cancelled,
      };
    }
    return { passkey: data, error: null };
  } catch (err) {
    const failure = describePasskeyFailure(err);
    return {
      passkey: null,
      error: failure.error,
      cancelled: failure.cancelled,
    };
  }
}

/**
 * The signed-in player's passkeys. A failed read returns an `error` and `passkeys: null`,
 * never an empty list, so the UI cannot mistake an outage for "no passkeys".
 */
export async function listPasskeys(): Promise<{
  passkeys: Passkey[] | null;
  error: string | null;
}> {
  if (!passkeysSupported() || !supabase)
    return { passkeys: null, ...unavailable() };
  try {
    const { data, error } = await supabase.auth.passkey.list();
    if (error) return { passkeys: null, error: error.message };
    return { passkeys: data ?? [], error: null };
  } catch (err) {
    return {
      passkeys: null,
      error: err instanceof Error ? err.message : 'Unable to load passkeys.',
    };
  }
}

export async function renamePasskey(
  passkeyId: string,
  friendlyName: string,
): Promise<{ passkey: Passkey | null; error: string | null }> {
  const clean = friendlyName.trim().replace(/\s+/g, ' ');
  if (!clean) return { passkey: null, error: 'Give the passkey a name.' };
  if (clean.length > PASSKEY_NAME_MAX_LENGTH) {
    return {
      passkey: null,
      error: `Passkey names can be at most ${PASSKEY_NAME_MAX_LENGTH} characters.`,
    };
  }
  if (!passkeysSupported() || !supabase)
    return { passkey: null, ...unavailable() };
  try {
    const { data, error } = await supabase.auth.passkey.update({
      passkeyId,
      friendlyName: clean,
    });
    if (error) return { passkey: null, error: error.message };
    return { passkey: data, error: null };
  } catch (err) {
    return {
      passkey: null,
      error: err instanceof Error ? err.message : 'Unable to rename passkey.',
    };
  }
}

export async function deletePasskey(
  passkeyId: string,
): Promise<{ error: string | null }> {
  if (!passkeysSupported() || !supabase) return unavailable();
  try {
    const { error } = await supabase.auth.passkey.delete({ passkeyId });
    return { error: error ? error.message : null };
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : 'Unable to remove passkey.',
    };
  }
}
