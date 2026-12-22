import { useRef } from 'react';
import { useFocusHandoff } from '../../hooks/useFocusHandoff';

/**
 * The order panel's draw and Hypothetical Mode buttons swap the whole panel, themselves included.
 * This keeps keyboard focus on their counterparts: the exit button of the panel that opened, and
 * the button that opened it on return (or when the server refused).
 */
export function useSidebarFocusHandoff({
  setDrawOpen,
  onToggleSandboxMode,
}: {
  setDrawOpen: (open: boolean) => void;
  onToggleSandboxMode?: () => void;
}) {
  const handOff = useFocusHandoff();
  const drawButtonRef = useRef<HTMLButtonElement | null>(null);
  const drawExitRef = useRef<HTMLButtonElement | null>(null);
  const sandboxButtonRef = useRef<HTMLButtonElement | null>(null);
  const sandboxExitRef = useRef<HTMLButtonElement | null>(null);

  return {
    drawButtonRef,
    drawExitRef,
    sandboxButtonRef,
    sandboxExitRef,
    openDraw: () => {
      handOff(() => drawExitRef.current);
      setDrawOpen(true);
    },
    closeDraw: () => {
      handOff(() => drawButtonRef.current);
      setDrawOpen(false);
    },
    toggleSandboxMode: onToggleSandboxMode
      ? () => {
          handOff(() => sandboxExitRef.current ?? sandboxButtonRef.current);
          onToggleSandboxMode();
        }
      : undefined,
  };
}
