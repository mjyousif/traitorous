import { Lightbulb } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { suggestionStore } from '../../../lib/suggestionStore';
import type {
  Power,
  PressMessage,
  ProvinceInfo,
  Unit,
} from '../../../types/diplomacy';
import { powerShortName } from '../../../utils/powerHelpers';
import { turnLabel } from '../../../utils/turnFormat';
import { Button } from '../../ui/Button';
import styles from './PressSuggestion.module.css';

/** What the message list needs to draw and act on the move suggestions in it. */
export interface PressSuggestionContext {
  unitsByProvince: Record<string, Unit>;
  /** The turn being played, e.g. "Spring 1901 Movement". */
  turn: string;
  /** False while the board shows something else (Hypothetical Mode, a past turn, Direct-Edit). */
  boardFree: boolean;
  /** The suggestion on the map now, if it is a message's. */
  viewingId: string | null;
  /** Opens a passed turn in the turn selector, so a suggestion for it can be looked at there. */
  pastTurns?: PastTurnOpener;
}

/** Opens the turn a passed suggestion was for. */
export interface PastTurnOpener {
  /** The message's turn is in the turn selector's list. */
  has: (message: PressMessage) => boolean;
  show: (message: PressMessage) => void;
}

export interface PressSuggestionCardProps extends PressSuggestionContext {
  message: PressMessage;
  viewer: Power | null;
  provinces: Record<string, ProvinceInfo>;
  /** The map was asked for (the phone closes its drawer to show it). */
  onShowMap?: () => void;
}

function suggestionSummaryText(
  message: PressMessage,
  viewer: Power | null,
): string {
  if (viewer !== null && message.sender === viewer) {
    return 'You sent suggested orders.';
  }
  if (message.sender === null) {
    return 'Anonymous suggested orders.';
  }
  const senderName = powerShortName(message.sender);
  if (message.recipients.length === 0) {
    return `${senderName} shared suggested orders.`;
  }
  return `${senderName} has sent you suggested orders.`;
}

/**
 * Compact press attachment for a message carrying suggested orders: shows who
 * sent them and a "View" button that loads them into the right sidebar/map.
 */
export const PressSuggestionCard: React.FC<PressSuggestionCardProps> = ({
  message,
  viewer,
  turn,
  boardFree,
  viewingId,
  pastTurns,
  onShowMap,
}) => {
  const current = turnLabel(message) === turn;
  const shown = viewingId === message.id;
  const myOrders =
    viewer === null ? [] : message.orders.filter((o) => o.power === viewer);
  const [adopting, setAdopting] = useState(false);
  const [adoptError, setAdoptError] = useState<string | null>(null);

  const handleUseOrders = async () => {
    if (adopting || myOrders.length === 0) return;
    setAdopting(true);
    setAdoptError(null);
    const problem = await suggestionStore.adopt(myOrders);
    setAdopting(false);
    if (problem) {
      setAdoptError(problem);
      return;
    }
    if (shown) suggestionStore.clear();
  };

  return (
    <div className={styles.card} data-testid="press-suggestion">
      <div className={styles.cardRow}>
        <Lightbulb size={13} className={styles.cardIcon} aria-hidden="true" />
        <span className={styles.cardSummary}>
          {suggestionSummaryText(message, viewer)}
        </span>
      </div>
      {current && (
        <div className={styles.cardActions}>
          <Button
            variant="ghost"
            className={styles.cardBtn}
            data-testid="suggestion-show"
            aria-pressed={shown}
            disabled={!boardFree}
            title={
              boardFree
                ? undefined
                : 'Return to the live board to view these orders'
            }
            onClick={() => {
              if (shown) suggestionStore.clear();
              else {
                const isIncomingAnonDm =
                  message.sender === null && message.recipients.length > 0;
                if (viewer !== null && !isIncomingAnonDm) {
                  const members =
                    message.recipients.length === 0
                      ? []
                      : Array.from(
                          new Set(
                            [message.sender, ...message.recipients].filter(
                              (p): p is Power => Boolean(p) && p !== viewer,
                            ),
                          ),
                        );
                  const anonymous =
                    message.recipients.length === 1 && message.anonymous;
                  suggestionStore.startDraft(
                    members,
                    turn,
                    anonymous,
                    message.orders,
                    message.id,
                    message.sender,
                  );
                } else {
                  suggestionStore.view(message);
                }
                onShowMap?.();
              }
            }}
          >
            {shown ? 'Hide' : 'View'}
          </Button>
          {myOrders.length > 0 && (
            <Button
              variant="primary"
              className={styles.cardBtn}
              data-adopt="true"
              data-testid="suggestion-use-orders"
              disabled={!boardFree || adopting}
              title={
                boardFree
                  ? 'Copy these orders to your units in the live game'
                  : 'Return to the live board to use these orders'
              }
              onClick={handleUseOrders}
            >
              {adopting ? 'Using…' : 'Use orders'}
            </Button>
          )}
        </div>
      )}
      {adoptError && (
        <p className={styles.cardError} data-testid="suggestion-use-error">
          {adoptError}
        </p>
      )}
      {!current && (
        <p className={styles.cardStale} data-testid="suggestion-stale">
          For {message.season} {message.year}, which has passed.
        </p>
      )}
      {/* A passed suggestion can no longer be used, but it can be looked at on its own turn (#668). */}
      {!current && pastTurns && (
        <div className={styles.cardActions}>
          <Button
            variant="ghost"
            className={styles.cardBtn}
            data-testid="suggestion-show-past"
            aria-pressed={shown}
            disabled={!shown && !pastTurns.has(message)}
            title={
              shown
                ? undefined
                : `Show these orders on the board of ${message.season} ${message.year}`
            }
            onClick={() => {
              if (shown) {
                suggestionStore.clear();
                return;
              }
              pastTurns.show(message);
              suggestionStore.view(message);
              onShowMap?.();
            }}
          >
            {shown ? 'Hide' : 'View'}
          </Button>
        </div>
      )}
    </div>
  );
};
