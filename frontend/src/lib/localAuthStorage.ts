import type { AuthUser } from '../types/diplomacy';

const LOCAL_AUTH_STORAGE_KEY = 'traitorous_local_auth_user';
export type AuthListener = (user: AuthUser | null) => void;
const localListeners = new Set<AuthListener>();

function notifyLocalListeners(user: AuthUser | null) {
  localListeners.forEach((cb) => cb(user));
}

export function getLocalStoredUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem(LOCAL_AUTH_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as AuthUser;
  } catch {
    return null;
  }
}

export function setLocalStoredUser(user: AuthUser | null) {
  try {
    if (user) {
      localStorage.setItem(LOCAL_AUTH_STORAGE_KEY, JSON.stringify(user));
    } else {
      localStorage.removeItem(LOCAL_AUTH_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
  notifyLocalListeners(user);
}

export function extractAuthProviders(sbUser: any): string[] {
  const appProviders = Array.isArray(sbUser?.app_metadata?.providers)
    ? sbUser.app_metadata.providers
    : [];
  const identityProviders = Array.isArray(sbUser?.identities)
    ? sbUser.identities.map((id: any) => id?.provider)
    : [];
  const raw = [
    ...appProviders,
    ...identityProviders,
    sbUser?.app_metadata?.provider,
  ].filter((p): p is string => typeof p === 'string' && p.length > 0);
  return [...new Set(raw)];
}

export function subscribeLocalAuth(callback: AuthListener): () => void {
  localListeners.add(callback);
  return () => {
    localListeners.delete(callback);
  };
}
