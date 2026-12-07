import { Fingerprint } from 'lucide-react';
import type React from 'react';
import { Button } from '../ui/Button';
import { Spinner } from '../ui/Spinner';
import styles from './GuestLanding.module.css';
import { DiscordMark, GoogleMark } from './ProviderMarks';

const OAUTH_PROVIDERS = [
  { id: 'google', label: 'Continue with Google', Mark: GoogleMark },
  { id: 'discord', label: 'Continue with Discord', Mark: DiscordMark },
] as const;

export interface GuestProviderStackProps {
  busyAction: 'passkey' | 'google' | 'discord' | 'submit' | null;
  submitting: boolean;
  onPasskey: () => void;
  onOAuth: (provider: 'google' | 'discord') => void;
}

export const GuestProviderStack: React.FC<GuestProviderStackProps> = ({
  busyAction,
  submitting,
  onPasskey,
  onOAuth,
}) => (
  <div className={styles.providerStack}>
    <Button
      type="button"
      variant="secondary"
      fullWidth
      className={styles.pillBtn}
      onClick={onPasskey}
      disabled={submitting}
      data-testid="landing-passkey-btn"
    >
      {busyAction === 'passkey' ? (
        <Spinner size={16} />
      ) : (
        <Fingerprint size={17} />
      )}
      <span>
        {busyAction === 'passkey'
          ? 'Waiting for passkey…'
          : 'Sign in with a passkey'}
      </span>
    </Button>

    {OAUTH_PROVIDERS.map(({ id, label, Mark }) => (
      <Button
        key={id}
        type="button"
        variant="secondary"
        fullWidth
        className={styles.pillBtn}
        onClick={() => onOAuth(id)}
        disabled={submitting}
        data-testid={`landing-${id}-btn`}
      >
        {busyAction === id ? <Spinner size={16} /> : <Mark />}
        <span>{busyAction === id ? 'Connecting…' : label}</span>
      </Button>
    ))}

    <div className={styles.divider} aria-hidden="true">
      <span>or</span>
    </div>
  </div>
);
