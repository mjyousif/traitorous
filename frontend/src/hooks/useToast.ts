import { useCallback, useEffect, useRef, useState } from 'react';

/** How long a toast stays up, in milliseconds. */
export const TOAST_DURATION_MS = 4500;

/**
 * The one toast banner. A new message replaces the one showing and gets its own full time;
 * a tap on the toast (`dismissToast`) clears it at once. Only one timer is ever pending.
 */
export function useToast() {
  const [toastBanner, setToastBanner] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelTimer = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  const triggerToast = useCallback(
    (msg: string) => {
      cancelTimer();
      setToastBanner(msg);
      timer.current = setTimeout(() => {
        timer.current = null;
        setToastBanner(null);
      }, TOAST_DURATION_MS);
    },
    [cancelTimer],
  );

  const dismissToast = useCallback(() => {
    cancelTimer();
    setToastBanner(null);
  }, [cancelTimer]);

  useEffect(() => cancelTimer, [cancelTimer]);

  return { toastBanner, triggerToast, dismissToast };
}
