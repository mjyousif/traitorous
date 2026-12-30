import { Lightbulb, X } from 'lucide-react';
import type React from 'react';
import { suggestionStore } from '../../../lib/suggestionStore';
import type {
  Power,
  PressMessage,
  ProvinceInfo,
  Unit,
} from '../../../types/diplomacy';
import { powerShortName } from '../../../utils/powerHelpers';
import { turnLabel } from '../../../utils/turnFormat';
import { PressCard, PressCardRow, pressCardStyles } from './PressCard';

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

/** Opens the turn a passed suggestion or admin action was for. */
export interface PastTurnOpener {
  /** The message's turn is in the turn selector's list. */
  has: (message: PressMessage) => boolean;
  show: (message: PressMessage) => void;
  /** True when an `"Admin"` history snapshot exists for the message's season and year. */
  hasAdmin?: (message: PressMessage) => boolean;
  /** Opens that `"Admin"` history snapshot in the turn selector. */
  showAdmin?: (message: PressMessage) => void;
  /** True when that `"Admin"` history snapshot is currently open on the board. */
  isAdminOpen?: (message: PressMessage) => boolean;
}

export interface PressSuggestionCardProps extends PressSuggestionContext {
  message: PressMessage;
  viewer: Power | null;
  provinces: Record<string, ProvinceInfo>;
  /** 'feed' renders as a top-level event row (no outer chat bubble); 'nested' sits inside a message. */
  placement?: 'nested' | 'feed';
  /** True once a decline response has been posted for this suggestion. */
  declined?: boolean;
  /** True once the same sender replaced this suggestion with an updated one. */
  superseded?: boolean;
  timeLabel?: string;
  /** The map was asked for (the phone closes its drawer to show it). */
  onShowMap?: () => void;
}

function suggestionSummaryContent(
  message: PressMessage,
  viewer: Power | null,
): React.ReactNode {
  if (viewer !== null && message.sender === viewer) {
    return message.anonymous
      ? 'You sent suggested orders anonymously.'
      : 'You sent suggested orders.';
  }
  if (message.sender === null) {
    return message.recipients.length === 0
      ? 'An anonymous player suggested orders.'
      : 'An anonymous player sent you orders.';
  }
  const sender = powerShortName(message.sender);
  return message.recipients.length === 0 ? (
    <>{sender} suggested orders.</>
  ) : (
    <>{sender} has sent you suggested orders.</>
  );
}

/**
 * Compact clickable card for move suggestions. Clicking toggles the suggestion preview on the
 * map and in the right sidebar, where the viewer can accept or decline orders for their own units.
 */
export const PressSuggestionCard: React.FC<PressSuggestionCardProps> = ({
  message,
  viewer,
  turn,
  boardFree,
  viewingId,
  pastTurns,
  placement = 'nested',
  declined = false,
  superseded = false,
  timeLabel,
  onShowMap,
}) => {
  if (message.suggestion_action === 'decline') {
    const isSelf = viewer !== null && message.sender === viewer;
    return (
      <PressCard
        placement={placement}
        tone="suggestion"
        testId="press-suggestion"
        surface={placement === 'feed' ? 'telegram' : undefined}
        muted
      >
        <PressCardRow
          leading={
            <X
              size={13}
              className={pressCardStyles.cardIcon}
              data-action="decline"
              aria-hidden="true"
            />
          }
          summary={
            isSelf
              ? 'You declined the suggestion.'
              : message.sender
                ? `${powerShortName(message.sender)} declined your suggestion.`
                : 'Suggestion was declined.'
          }
          sentAt={message.sent_at}
          timeLabel={timeLabel}
        />
      </PressCard>
    );
  }
  const current = turnLabel(message) === turn;
  const shown = viewingId === message.id;

  const handleToggleLive = () => {
    if (shown) {
      suggestionStore.clear();
      return;
    }
    const isIncomingAnon = message.sender === null;
    if (viewer !== null && !isIncomingAnon) {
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
      const anonymous = message.recipients.length === 1 && message.anonymous;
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
  };

  const handleTogglePast = () => {
    if (!pastTurns) return;
    if (shown) {
      suggestionStore.clear();
      return;
    }
    pastTurns.show(message);
    suggestionStore.view(message);
    onShowMap?.();
  };

  const canClick =
    !declined && !superseded && (current ? boardFree : Boolean(pastTurns));
  const disabled = current
    ? !boardFree
    : !shown && !(pastTurns?.has(message) ?? false);
  const onCardClick = canClick
    ? current
      ? handleToggleLive
      : handleTogglePast
    : undefined;

  return (
    <PressCard
      placement={placement}
      tone="suggestion"
      testId="press-suggestion"
      surface={placement === 'feed' ? 'telegram' : undefined}
      anonymous={message.anonymous}
      disabled={disabled}
      active={shown}
      muted={declined || superseded}
      ariaPressed={onCardClick ? shown : undefined}
      title={
        onCardClick
          ? shown
            ? 'Hide suggested orders'
            : current
              ? 'View suggested orders'
              : `Show these orders on the board of ${message.season} ${message.year}`
          : undefined
      }
      onClick={onCardClick}
    >
      <PressCardRow
        leading={
          <Lightbulb
            size={13}
            className={pressCardStyles.cardIcon}
            aria-hidden="true"
          />
        }
        summary={suggestionSummaryContent(message, viewer)}
        sentAt={message.sent_at}
        timeLabel={timeLabel}
      />
      {!current && (
        <p className={pressCardStyles.cardNote} data-testid="suggestion-stale">
          For {message.season} {message.year}, which has passed.
        </p>
      )}
    </PressCard>
  );
};
