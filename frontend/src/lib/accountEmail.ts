import type { AuthUser } from '../types/diplomacy';
import { apiUrl, readErrorDetail } from './api';
import {
  completeLocalMagicLink,
  mapSupabaseUser,
  signInWithEmailPassword,
  supabase,
} from './supabase';

const LOCAL_KNOWN_EMAILS_KEY = 'traitorous_local_known_emails';

export interface LocalAccountRecord {
  displayName: string;
  provider?: string;
}

function inferLocalProvider(email: string, explicit?: unknown): string {
  if (typeof explicit === 'string' && explicit) return explicit;
  if (email === 'commander.google@diplomacy.local') return 'google';
  if (email === 'commander.discord@diplomacy.local') return 'discord';
  return 'email';
}

function readLocalKnownEmails(): Record<string, LocalAccountRecord> {
  try {
    const raw = localStorage.getItem(LOCAL_KNOWN_EMAILS_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return Object.fromEntries(
        parsed
          .filter((e): e is string => typeof e === 'string')
          .map((e) => [
            e,
            { displayName: 'Envoy', provider: inferLocalProvider(e) },
          ]),
      );
    }
    if (parsed && typeof parsed === 'object') {
      const result: Record<string, LocalAccountRecord> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'string') {
          result[k] = { displayName: v, provider: inferLocalProvider(k) };
        } else if (v && typeof v === 'object') {
          const rec = v as { displayName?: unknown; provider?: unknown };
          result[k] = {
            displayName:
              typeof rec.displayName === 'string' && rec.displayName.trim()
                ? rec.displayName
                : 'Envoy',
            provider: inferLocalProvider(k, rec.provider),
          };
        }
      }
      return result;
    }
  } catch {
    // ignore storage errors
  }
  return {};
}

export function getLocalKnownName(email: string): string | null {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) return null;
  const known = readLocalKnownEmails();
  return Object.hasOwn(known, cleanEmail)
    ? known[cleanEmail].displayName || null
    : null;
}

export function rememberLocalEmail(
  email: string,
  displayName?: string,
  provider?: string,
): void {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) return;
  try {
    const known = readLocalKnownEmails();
    const prev = known[cleanEmail];
    known[cleanEmail] = {
      displayName: displayName?.trim() || prev?.displayName || 'Envoy',
      provider: provider ?? prev?.provider,
    };
    localStorage.setItem(LOCAL_KNOWN_EMAILS_KEY, JSON.stringify(known));
  } catch {
    // ignore storage errors
  }
}

export async function sendIdentifierMagicLink(
  identifier: string,
): Promise<{ sent: boolean; error: string | null }> {
  const clean = identifier.trim().replace(/\s+/g, ' ');
  if (!clean || (clean.includes('@') && clean.length < 3)) {
    return {
      sent: false,
      error: 'Please enter a valid email address or username.',
    };
  }
  if (!supabase) {
    return { sent: true, error: null };
  }
  try {
    const res = await fetch(apiUrl('/account/magic-link'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: clean,
        redirect_to: window.location.origin,
      }),
    });
    if (!res.ok) {
      return {
        sent: false,
        error: await readErrorDetail(
          res,
          'Unable to send sign-in link right now.',
        ),
      };
    }
    return { sent: true, error: null };
  } catch {
    return { sent: false, error: 'Unable to reach the server.' };
  }
}

export function completeLocalMagicLinkByIdentifier(identifier: string): {
  sent: boolean;
  error: string | null;
} {
  const clean = identifier.trim().replace(/\s+/g, ' ');
  if (clean.includes('@')) {
    return completeLocalMagicLink(clean);
  }
  const target = clean.toLowerCase();
  const known = readLocalKnownEmails();
  const match = Object.entries(known).find(
    ([, rec]) => rec.displayName.trim().toLowerCase() === target,
  );
  if (!match) {
    return {
      sent: false,
      error: 'No local account found for that username.',
    };
  }
  return completeLocalMagicLink(match[0]);
}

export async function loginWithIdentifier(
  identifier: string,
  password: string,
): Promise<{ user: AuthUser | null; error: string | null }> {
  const clean = identifier.trim().replace(/\s+/g, ' ');
  if (!clean) {
    return { user: null, error: 'Please enter your email or username.' };
  }
  if (!password || password.length < 6) {
    return { user: null, error: 'Password must be at least 6 characters.' };
  }

  if (!supabase) {
    if (clean.includes('@')) {
      return signInWithEmailPassword(clean, password);
    }
    const target = clean.toLowerCase();
    const known = readLocalKnownEmails();
    const match = Object.entries(known).find(
      ([, rec]) => rec.displayName.trim().toLowerCase() === target,
    );
    if (!match) {
      return { user: null, error: 'Invalid credentials.' };
    }
    return signInWithEmailPassword(match[0], password);
  }

  try {
    const res = await fetch(apiUrl('/account/login'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: clean, password }),
    });
    if (!res.ok) {
      return {
        user: null,
        error: await readErrorDetail(res, 'Invalid credentials.'),
      };
    }
    const data = (await res.json()) as {
      access_token?: string;
      refresh_token?: string;
    };
    if (!data.access_token || !data.refresh_token) {
      return { user: null, error: 'Unable to sign in.' };
    }
    const { data: sessionData, error } = await supabase.auth.setSession({
      access_token: data.access_token,
      refresh_token: data.refresh_token,
    });
    if (error) return { user: null, error: error.message };
    if (sessionData.user) {
      return { user: mapSupabaseUser(sessionData.user), error: null };
    }
    return { user: null, error: 'Unable to sign in.' };
  } catch {
    return { user: null, error: 'Unable to reach the server.' };
  }
}
