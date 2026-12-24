import { useCallback, useEffect, useRef, useState } from 'react';
import { loadOwnDisplayName } from '../lib/portraits';
import { getInitialAuthUser, subscribeToAuthChanges } from '../lib/supabase';
import type { AuthUser } from '../types/diplomacy';
import { isGeneratedName } from '../utils/generatedName';

export type AuthModalTab = 'signin' | 'signup';

/** Redirects signed-out users to the default login page (`GuestLanding`) with an optional toast. */
export function useOpenAuthPrompt(
  setViewMode: (mode: 'lobby') => void,
  triggerToast: (msg: string) => void,
) {
  return useCallback(
    (reason?: string, _tab?: AuthModalTab) => {
      setViewMode('lobby');
      if (reason) triggerToast(reason);
    },
    [setViewMode, triggerToast],
  );
}

/**
 * Who is signed in and the password recovery dialog state.
 * The user is read once on mount and then follows every sign-in and sign-out, from this
 * tab or (through Supabase) another one. The session's copy of the username can differ from
 * the stored one (a name that was taken at sign-up), so the profile's name wins once read.
 */
export function useAuthSession() {
  const [authUser, setAuthUserState] = useState<AuthUser | null>(null);
  // The first read is done (even if it failed), so `authUser` can be trusted.
  const [authReady, setAuthReady] = useState(false);
  const [passwordRecoveryOpen, setPasswordRecoveryOpen] =
    useState<boolean>(false);

  // The profile's name for one session name, so a repeated auth event does not undo it.
  const storedName = useRef({ id: '', sessionName: '', name: '' });

  const applyAuthUser = useCallback((u: AuthUser | null) => {
    const known = storedName.current;
    if (
      !u ||
      known.id !== u.id ||
      known.sessionName !== u.displayName ||
      known.name === u.displayName
    ) {
      setAuthUserState(u);
      return;
    }
    setAuthUserState({
      ...u,
      displayName: known.name,
      needsUsernameSetup: isGeneratedName(known.name),
    });
  }, []);

  useEffect(() => {
    if (!authUser || authUser.isLocalDemo) return;
    const { id, displayName } = authUser;
    const known = storedName.current;
    if (known.id === id && known.name === displayName) return;
    let cancelled = false;
    loadOwnDisplayName().then((name) => {
      if (cancelled || !name) return;
      storedName.current = { id, sessionName: displayName, name };
      if (name !== displayName) applyAuthUser(authUser);
    });
    return () => {
      cancelled = true;
    };
  }, [authUser, applyAuthUser]);

  const closePasswordRecovery = useCallback(() => {
    setPasswordRecoveryOpen(false);
  }, []);

  useEffect(() => {
    getInitialAuthUser()
      .then(applyAuthUser)
      .catch(() => {})
      .finally(() => setAuthReady(true));
    const unsub = subscribeToAuthChanges(applyAuthUser, () =>
      setPasswordRecoveryOpen(true),
    );
    return () => unsub();
  }, [applyAuthUser]);

  return {
    authUser,
    authReady,
    setAuthUser: applyAuthUser,
    passwordRecoveryOpen,
    closePasswordRecovery,
    modalProps: {
      authUser,
    },
  };
}
