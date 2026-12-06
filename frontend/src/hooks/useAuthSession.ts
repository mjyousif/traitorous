import { useCallback, useEffect, useRef, useState } from 'react';
import { getInitialAuthUser, subscribeToAuthChanges } from '../lib/supabase';
import type { AuthUser } from '../types/diplomacy';

export type AuthModalTab = 'signin' | 'signup';

/**
 * Who is signed in, the sign-in modal, and the first-time username onboarding modal.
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
  const [accountModalOpen, setAccountModalOpen] = useState<boolean>(false);
  const promptedUserIdRef = useRef<string | null>(null);

  const applyAuthUser = useCallback((u: AuthUser | null) => {
    setAuthUserState(u);
    if (u?.needsUsernameSetup && promptedUserIdRef.current !== u.id) {
      promptedUserIdRef.current = u.id;
      setAccountModalOpen(true);
    } else if (!u) {
      promptedUserIdRef.current = null;
      setAccountModalOpen(false);
    }
  }, []);

  useEffect(() => {
    getInitialAuthUser()
      .then(applyAuthUser)
      .catch(() => {})
      .finally(() => setAuthReady(true));
    const unsub = subscribeToAuthChanges(applyAuthUser);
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
    accountModalOpen,
    setAccountModalOpen,
  };
}
