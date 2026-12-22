import { useCallback, useEffect, useState } from 'react';
import { getInitialAuthUser, subscribeToAuthChanges } from '../lib/supabase';
import type { AuthUser } from '../types/diplomacy';

export type AuthModalTab = 'signin' | 'signup';

/**
 * Who is signed in and the sign-in modal.
 * The user is read once on mount and then follows every sign-in and sign-out, from this
 * tab or (through Supabase) another one.
 */
export function useAuthSession() {
  const [authUser, setAuthUserState] = useState<AuthUser | null>(null);
  // The first read is done (even if it failed), so `authUser` can be trusted.
  const [authReady, setAuthReady] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
  const [authModalReason, setAuthModalReason] = useState<string | null>(null);
  const [authModalTab, setAuthModalTab] = useState<AuthModalTab>('signin');
  const [passwordRecoveryOpen, setPasswordRecoveryOpen] =
    useState<boolean>(false);

  const applyAuthUser = useCallback((u: AuthUser | null) => {
    setAuthUserState(u);
  }, []);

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

  /** Opens the sign-in modal, with a banner saying why when an action needs an account. */
  const openAuthPrompt = (reason?: string, tab: AuthModalTab = 'signin') => {
    setAuthModalReason(reason || null);
    setAuthModalTab(tab);
    setAuthModalOpen(true);
  };

  return {
    authUser,
    authReady,
    setAuthUser: applyAuthUser,
    authModalOpen,
    setAuthModalOpen,
    authModalReason,
    authModalTab,
    openAuthPrompt,
    passwordRecoveryOpen,
    closePasswordRecovery,
    modalProps: {
      authUser,
      setAuthUser: applyAuthUser,
      authModalOpen,
      setAuthModalOpen,
      authModalTab,
      authModalReason,
    },
  };
}
