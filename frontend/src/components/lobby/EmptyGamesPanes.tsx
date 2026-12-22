import { FlaskConical, KeyRound, PlusCircle } from 'lucide-react';
import type React from 'react';
import styles from '../LobbyView.module.css';

export interface EmptyGamesPanesProps {
  onJoinGame: () => void;
  onHostGame?: () => void;
  onNewSandbox?: () => void;
}

/** Three full-height action panes shown on Games when the user has no active matches. */
export const EmptyGamesPanes: React.FC<EmptyGamesPanesProps> = ({
  onJoinGame,
  onHostGame,
  onNewSandbox,
}) => {
  const panes = [
    {
      key: 'join',
      title: 'Join Game',
      desc: 'Browse open multiplayer lobbies or enter a private Game ID and passcode.',
      testId: 'btn-join-game',
      image: '/lobby/join-game.jpg',
      icon: <KeyRound size={22} />,
      onClick: onJoinGame,
      disabled: false,
    },
    {
      key: 'host',
      title: 'Host Game',
      desc: 'Configure maps, turn clocks, and press rules for a new campaign.',
      testId: 'btn-host-game',
      image: '/lobby/host-game.jpg',
      icon: <PlusCircle size={22} />,
      onClick: () => onHostGame?.(),
      disabled: !onHostGame,
    },
    {
      key: 'sandbox',
      title: 'Sandbox',
      desc: 'Test openings, convoys, and multi-power maneuvers solo.',
      testId: 'btn-new-sandbox',
      image: '/lobby/sandbox.jpg',
      icon: <FlaskConical size={22} />,
      onClick: () => onNewSandbox?.(),
      disabled: !onNewSandbox,
    },
  ];

  return (
    <div className={styles.emptyPanesGrid} data-testid="empty-games-panes">
      {panes.map((pane) => (
        <article
          key={pane.key}
          className={styles.emptyPaneCard}
          data-testid={pane.testId}
          data-disabled={pane.disabled ? 'true' : undefined}
          role="button"
          tabIndex={pane.disabled ? -1 : 0}
          aria-label={pane.title}
          aria-disabled={pane.disabled || undefined}
          onClick={() => {
            if (!pane.disabled) pane.onClick();
          }}
          onKeyDown={(e) => {
            if (!pane.disabled && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault();
              pane.onClick();
            }
          }}
        >
          <div className={styles.emptyPaneMedia}>
            <img
              className={styles.emptyPaneArtwork}
              src={pane.image}
              alt=""
              decoding="async"
            />
            <span className={styles.emptyPaneBadge} aria-hidden="true">
              {pane.icon}
            </span>
          </div>
          <div className={styles.emptyPanePanel}>
            <h2 className={styles.emptyPaneTitle}>{pane.title}</h2>
            <p className={styles.emptyPaneDesc}>{pane.desc}</p>
          </div>
        </article>
      ))}
    </div>
  );
};
