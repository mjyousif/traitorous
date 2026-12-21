import { AlertTriangle, Compass } from 'lucide-react';
// The shell's stylesheet also holds the two full-screen states, so they stay with its height rules.
import styles from '../App.module.css';
import boundaryStyles from './ErrorBoundary.module.css';
import { Button } from './ui/Button';
import { spinIconClass } from './ui/Spinner';

/** Shown while the first board loads. */
export function LoadingScreen() {
  return (
    <div className={styles.loadingScreen}>
      <Compass className={spinIconClass} size={38} aria-hidden="true" />
      <h2>Unrolling 1901 Imperial War Atlas...</h2>
    </div>
  );
}

/** Shown when the backend cannot be reached and there is no board to draw. */
export function ErrorScreen({
  message,
  onRetry,
}: {
  message: string | null;
  onRetry: () => void;
}) {
  return (
    <div className={styles.errorScreen}>
      <AlertTriangle size={36} />
      <h2>Backend Connection Required</h2>
      <p>{message}</p>
      <button type="button" onClick={onRetry}>
        Retry Connection
      </button>
    </div>
  );
}

/** Shown by the top-level ErrorBoundary when a render error escapes panel boundaries. */
export function AppCrashScreen({
  onReload,
  onBackToLobby,
}: {
  onReload: () => void;
  onBackToLobby: () => void;
}) {
  return (
    <div
      className={styles.errorScreen}
      role="alert"
      data-testid="app-error-fallback"
    >
      <AlertTriangle size={36} aria-hidden="true" />
      <h2>Something went wrong</h2>
      <p className={boundaryStyles.appCrashCopy}>
        Your orders are already saved on the server, so reloading loses nothing.
      </p>
      <div className={boundaryStyles.appCrashActions}>
        <Button variant="primary" onClick={onReload}>
          Reload
        </Button>
        <Button variant="secondary" onClick={onBackToLobby}>
          Back to lobby
        </Button>
      </div>
    </div>
  );
}
