import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AuthUser } from '../types/diplomacy';
import { getLocalKnownName, rememberLocalEmail } from './accountEmail';
import { apiUrl, readErrorDetail } from './api';
import {
  type AuthListener,
  extractAuthProviders,
  getLocalStoredUser,
  setLocalStoredUser,
  subscribeLocalAuth,
} from './localAuthStorage';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim();
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

export const isSupabaseConfigured =
  Boolean(supabaseUrl) &&
  Boolean(supabaseAnonKey) &&
  !supabaseUrl.includes('your-project-ref');

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null;

export function mapSupabaseUser(sbUser: any): AuthUser {
  const email: string | null = sbUser.email || null;
  const rawMetaName =
    typeof sbUser.user_metadata?.display_name === 'string'
      ? sbUser.user_metadata.display_name.trim().replace(/\s+/g, ' ')
      : '';
  const explicitName =
    rawMetaName && !rawMetaName.includes('@') ? rawMetaName : '';
  const rawFullName =
    typeof sbUser.user_metadata?.full_name === 'string'
      ? sbUser.user_metadata.full_name.trim()
      : typeof sbUser.user_metadata?.name === 'string'
        ? sbUser.user_metadata.name.trim()
        : '';
  const needsUsernameSetup = !explicitName;
  const authProviders = extractAuthProviders(sbUser);
  return {
    id: sbUser.id,
    user_id: sbUser.id,
    email,
    displayName: explicitName || 'Envoy',
    ...(rawFullName ? { fullName: rawFullName } : {}),
    isLocalDemo: false,
    needsUsernameSetup,
    ...(authProviders.length > 0 ? { authProviders } : {}),
  };
}

export async function getAuthHeaders(): Promise<Record<string, string>> {
  if (supabase) {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (session?.access_token) {
      return {
        Authorization: `Bearer ${session.access_token}`,
      };
    }
    return {};
  }
  // Local dev mode fallback when Supabase is not configured
  const localUser = getLocalStoredUser();
  if (localUser) {
    const header = btoa(JSON.stringify({ alg: 'none', typ: 'JWT' }));
    const payload = btoa(
      JSON.stringify({
        sub: localUser.id,
        // The dev backend refuses an unsigned token that does not expire.
        exp: Math.floor(Date.now() / 1000) + 3600,
      }),
    );
    return {
      Authorization: `Bearer ${header}.${payload}.`,
    };
  }
  return {};
}

function isSameOriginUrl(url: string): boolean {
  if (url.startsWith('/') && !url.startsWith('//')) {
    return true;
  }
  if (typeof window === 'undefined' || !window.location?.origin) {
    return false;
  }
  try {
    return (
      new URL(url, window.location.origin).origin === window.location.origin
    );
  } catch {
    return false;
  }
}

/**
 * `fetch` with the signed-in player's token attached for same-origin API requests only.
 * The server finds a player's seat and their saved sandboxes from it, so a call without it
 * is treated as a stranger's; cross-origin URLs never receive the token.
 */
export async function authedFetch(
  url: string,
  init: RequestInit = {},
): Promise<Response> {
  const authHeaders = isSameOriginUrl(url) ? await getAuthHeaders() : {};
  const headers = {
    ...(init.headers as Record<string, string> | undefined),
    ...authHeaders,
  };
  return fetch(url, { ...init, headers });
}

/**
 * Signs in a throwaway local player without a form, so a local run can host and join
 * right away. It is on by default, but only on the Vite dev server with Supabase not
 * configured, so a production build never has it. `VITE_DEV_LOGIN=0` (the launcher's
 * `--no-dev-login`) turns it off, to test the signed-out experience, and Vitest never
 * runs it unless a test sets `MODE` itself. It runs once per browser profile: the player
 * is then kept in `localStorage` like a demo sign-in. Each profile (or incognito window)
 * gets its own id, so each is a different player and can hold its own seat. The backend
 * still decides whether to trust the unsigned token (`ALLOW_INSECURE_DEV_AUTH=true`).
 */
function devSignIn(): AuthUser | null {
  if (
    !import.meta.env.DEV ||
    import.meta.env.MODE === 'test' ||
    import.meta.env.VITE_DEV_LOGIN === '0' ||
    isSupabaseConfigured
  ) {
    return null;
  }
  const tag = Math.random().toString(36).slice(2, 6);
  const devUser: AuthUser = {
    id: `local_dev_${tag}`,
    email: `dev_${tag}@local.test`,
    displayName: `Dev ${tag}`,
    isLocalDemo: true,
    needsUsernameSetup: false,
  };
  setLocalStoredUser(devUser);
  return devUser;
}

export async function getInitialAuthUser(): Promise<AuthUser | null> {
  if (supabase) {
    const { data } = await supabase.auth.getSession();
    if (data.session?.user) {
      return mapSupabaseUser(data.session.user);
    }
    return null;
  }
  return getLocalStoredUser() ?? devSignIn();
}

export function subscribeToAuthChanges(
  callback: AuthListener,
  onPasswordRecovery?: () => void,
): () => void {
  if (supabase) {
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (session?.user) {
        callback(mapSupabaseUser(session.user));
      } else {
        callback(null);
      }
      if (event === 'PASSWORD_RECOVERY') {
        onPasswordRecovery?.();
      }
    });
    return () => data.subscription.unsubscribe();
  }

  return subscribeLocalAuth(callback);
}

export async function signInWithEmailPassword(
  email: string,
  password: string,
): Promise<{ user: AuthUser | null; error: string | null }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { user: null, error: 'Please enter a valid email address.' };
  }
  if (!password || password.length < 6) {
    return { user: null, error: 'Password must be at least 6 characters.' };
  }

  if (supabase) {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password,
    });
    if (error) return { user: null, error: error.message };
    if (data.user) return { user: mapSupabaseUser(data.user), error: null };
    return { user: null, error: 'Unable to sign in.' };
  }

  // Local dev mode fallback when Supabase .env credentials are not configured yet
  const savedName = getLocalKnownName(cleanEmail);
  const demoUser: AuthUser = {
    id: `local_${cleanEmail.replace(/[^a-z0-9]/g, '_')}`,
    email: cleanEmail,
    displayName: savedName || 'Envoy',
    isLocalDemo: true,
    needsUsernameSetup: !savedName,
  };
  setLocalStoredUser(demoUser);
  rememberLocalEmail(cleanEmail, savedName || undefined, 'email');
  return { user: demoUser, error: null };
}

export async function signUpWithEmailPassword(
  email: string,
  password: string,
  displayName?: string,
): Promise<{ user: AuthUser | null; error: string | null; message?: string }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { user: null, error: 'Please enter a valid email address.' };
  }
  if (!password || password.length < 6) {
    return { user: null, error: 'Password must be at least 6 characters.' };
  }

  const cleanName = (displayName || '').trim().replace(/\s+/g, ' ');
  if (cleanName) {
    if (cleanName.includes('@')) {
      return { user: null, error: 'Username cannot contain "@".' };
    }
    if (cleanName.length < 2 || cleanName.length > 24) {
      return {
        user: null,
        error: 'Username must be between 2 and 24 characters.',
      };
    }
  }

  if (supabase) {
    const { data, error } = await supabase.auth.signUp({
      email: cleanEmail,
      password,
      ...(cleanName
        ? {
            options: {
              data: {
                display_name: cleanName,
              },
            },
          }
        : {}),
    });
    if (error) return { user: null, error: error.message };
    if (data.user) {
      const mapped = mapSupabaseUser(data.user);
      return {
        user: mapped,
        error: null,
        message: data.session
          ? undefined
          : 'Check your email inbox to confirm your account.',
      };
    }
    return { user: null, error: 'Account creation failed.' };
  }

  // Local dev mode fallback
  const demoUser: AuthUser = {
    id: `local_${cleanEmail.replace(/[^a-z0-9]/g, '_')}`,
    email: cleanEmail,
    displayName: cleanName || 'Envoy',
    isLocalDemo: true,
    needsUsernameSetup: !cleanName,
  };
  setLocalStoredUser(demoUser);
  rememberLocalEmail(cleanEmail, cleanName || 'Envoy', 'email');
  return { user: demoUser, error: null };
}

export function completeLocalMagicLink(email: string): {
  error: string | null;
  sent: boolean;
} {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { error: 'Please enter a valid email address.', sent: false };
  }
  const savedName = getLocalKnownName(cleanEmail);
  const demoUser: AuthUser = {
    id: `local_${cleanEmail.replace(/[^a-z0-9]/g, '_')}`,
    email: cleanEmail,
    displayName: savedName || 'Envoy',
    isLocalDemo: true,
    needsUsernameSetup: !savedName,
  };
  setLocalStoredUser(demoUser);
  return { error: null, sent: true };
}

export async function sendMagicLink(
  email: string,
  options?: { deferLocalSignIn?: boolean },
): Promise<{ error: string | null; sent: boolean }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { error: 'Please enter a valid email address.', sent: false };
  }

  if (supabase) {
    const { error } = await supabase.auth.signInWithOtp({
      email: cleanEmail,
      options: {
        emailRedirectTo: window.location.origin,
      },
    });
    if (error) return { error: error.message, sent: false };
    return { error: null, sent: true };
  }

  if (options?.deferLocalSignIn) {
    return { error: null, sent: true };
  }
  return completeLocalMagicLink(cleanEmail);
}

export async function signInWithOAuthProvider(
  provider: 'google' | 'discord' | 'github',
): Promise<{ error: string | null }> {
  if (supabase) {
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: window.location.origin,
      },
    });
    return { error: error ? error.message : null };
  }

  // Local dev fallback
  const email = `commander.${provider}@diplomacy.local`;
  const savedName = getLocalKnownName(email);
  const demoUser: AuthUser = {
    id: `local_oauth_${provider}`,
    email,
    displayName: savedName || 'Envoy',
    isLocalDemo: true,
    needsUsernameSetup: !savedName,
    authProviders: [provider],
  };
  setLocalStoredUser(demoUser);
  rememberLocalEmail(email, savedName || 'Envoy', provider);
  return { error: null };
}

/**
 * Drops this browser's session without asking the server, for an account that no longer exists
 * (its token would only be refused).
 */
export async function forgetLocalSession(): Promise<void> {
  if (supabase) {
    await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
  }
  setLocalStoredUser(null);
}

export async function signOutUser(): Promise<void> {
  if (supabase) {
    await supabase.auth.signOut();
  }
  setLocalStoredUser(null);
}

export async function updateAccountDisplayName(
  user: AuthUser,
  displayName: string,
): Promise<{ user: AuthUser | null; error: string | null }> {
  const clean = displayName.trim().replace(/\s+/g, ' ');
  if (clean.includes('@')) {
    return {
      user: null,
      error: 'Username cannot contain "@".',
    };
  }
  if (clean.length < 2 || clean.length > 24) {
    return {
      user: null,
      error: 'Username must be between 2 and 24 characters.',
    };
  }

  const updatedUser: AuthUser = {
    ...user,
    displayName: clean,
    needsUsernameSetup: false,
  };

  // The server decides whether the name is free, so nothing is saved here before it agrees.
  try {
    const res = await authedFetch(apiUrl('/account/profile'), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ display_name: clean }),
    });
    if (!res.ok) {
      return {
        user: null,
        error: await readErrorDetail(res, 'Unable to update username.'),
      };
    }
  } catch (err) {
    if (supabase) {
      return {
        user: null,
        error: err instanceof Error ? err.message : 'Account unavailable.',
      };
    }
    // A local demo player can be renamed with no backend running.
  }

  if (supabase) {
    // A copy for the next page load. `useAuthSession` corrects it from the profile if this fails.
    await supabase.auth
      .updateUser({ data: { display_name: clean } })
      .catch(() => undefined);
  } else {
    setLocalStoredUser(updatedUser);
    if (updatedUser.email) {
      rememberLocalEmail(updatedUser.email, clean);
    }
  }

  return { user: updatedUser, error: null };
}

export async function loadOwnFullName(): Promise<string | null> {
  try {
    const res = await authedFetch(apiUrl('/account/name'));
    if (!res.ok) return null;
    const body = (await res.json()) as { full_name?: string | null };
    return body.full_name ?? null;
  } catch {
    return null;
  }
}

export async function updateAccountFullName(
  user: AuthUser,
  fullName: string,
): Promise<{
  user: AuthUser | null;
  fullName: string | null;
  error: string | null;
}> {
  const clean = fullName.trim().replace(/\s+/g, ' ');
  if (clean.length > 80) {
    return {
      user: null,
      fullName: null,
      error: 'Name must be at most 80 characters.',
    };
  }
  const nextName = clean || null;

  try {
    const res = await authedFetch(apiUrl('/account/name'), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ full_name: nextName }),
    });
    if (!res.ok) {
      return {
        user: null,
        fullName: null,
        error: await readErrorDetail(res, 'Unable to update name.'),
      };
    }
  } catch (err) {
    if (supabase) {
      return {
        user: null,
        fullName: null,
        error: err instanceof Error ? err.message : 'Account unavailable.',
      };
    }
  }

  const updatedUser: AuthUser = {
    ...user,
    fullName: nextName ?? undefined,
  };
  if (!supabase) {
    setLocalStoredUser(updatedUser);
  }
  return { user: updatedUser, fullName: nextName, error: null };
}
