import { KeyRound, Map as MapIcon, PlusCircle } from 'lucide-react';
import type React from 'react';
import { Button } from '../ui/Button';
import styles from './LobbyActionRow.module.css';

export interface LobbyActionRowProps {
  onHostGame: () => void;
  onJoinWithCode: () => void;
  onOpenStudio?: () => void;
}

/** The action buttons above the game lists that open Map Studio, Join with code, and Host dialogs. */
export const LobbyActionRow: React.FC<LobbyActionRowProps> = ({
  onHostGame,
  onJoinWithCode,
  onOpenStudio,
}) => (
  <div className={styles.row} data-testid="lobby-action-row">
    {onOpenStudio && (
      <Button
        variant="secondary"
        className={styles.action}
        data-testid="lobby-open-studio-btn"
        onClick={onOpenStudio}
      >
        <MapIcon size={15} />
        <span>Map Studio</span>
      </Button>
    )}
    <Button
      variant="secondary"
      className={styles.action}
      onClick={onJoinWithCode}
    >
      <KeyRound size={15} />
      <span>Join with code</span>
    </Button>
    <Button variant="primary" className={styles.action} onClick={onHostGame}>
      <PlusCircle size={16} />
      <span>Host game</span>
    </Button>
  </div>
);
