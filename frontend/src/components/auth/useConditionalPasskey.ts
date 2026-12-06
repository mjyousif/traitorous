import { useCallback, useEffect, useRef } from 'react';
import {
  conditionalPasskeyAvailable,
  signInWithPasskey,
} from '../../lib/passkeys';
import type { AuthUser } from '../../types/diplomacy';

interface ConditionalPasskeyHandlers {
  onSignedIn: (user: AuthUser) => void;
  onError: (message: string) => void;
}

/**
 * Offers the player's passkeys in the email field's autofill list (WebAuthn conditional UI)
 * while `enabled` is true. The field needs `autocomplete="username webauthn"`.
 *
 * The request stays pending until the player picks a passkey, so it is aborted whenever
 * `enabled` turns false (modal closed, tab changed) or the component unmounts. Only one
 * WebAuthn request can run at a time: call the returned `abort` before starting a modal
 * passkey prompt. If the challenge expired before the player picked, the request is
 * started once more so the next pick works.
 */
export function useConditionalPasskey(
  enabled: boolean,
  handlers: ConditionalPasskeyHandlers,
): () => void {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    controllerRef.current = controller;

    const run = async () => {
      if (!(await conditionalPasskeyAvailable())) return;
      let retried = false;
      while (!controller.signal.aborted) {
        const res = await signInWithPasskey({
          conditional: true,
          signal: controller.signal,
        });
        if (controller.signal.aborted || res.cancelled) return;
        if (res.user) {
          handlersRef.current.onSignedIn(res.user);
          return;
        }
        if (res.expired && !retried) {
          retried = true;
          continue;
        }
        if (res.error) handlersRef.current.onError(res.error);
        return;
      }
    };
    void run();

    return () => {
      controller.abort();
      if (controllerRef.current === controller) controllerRef.current = null;
    };
  }, [enabled]);

  return useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
  }, []);
}
