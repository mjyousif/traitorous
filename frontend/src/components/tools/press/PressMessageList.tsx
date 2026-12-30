import type React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSuggestionState } from '../../../hooks/useSuggestion';
import type {
  GameParticipant,
  Order,
  Power,
  PressMessage,
  ProvinceInfo,
} from '../../../types/diplomacy';
import { cx } from '../../../utils/cx';
import {
  accessiblePowerColor,
  powerShortName,
} from '../../../utils/powerHelpers';
import { pressAuthor, sameDivider } from '../../../utils/pressHelpers';
import { turnLabel } from '../../../utils/turnFormat';
import { Button } from '../../ui/Button';
import { PowerFlag } from '../../ui/PowerFlag';
import scrollbarStyles from '../../ui/Scrollbars.module.css';
import { Spinner } from '../../ui/Spinner';
import styles from '../PressSection.module.css';
import {
  matchesActiveProposal,
  PressDrawCard,
  type PressDrawContext,
} from './PressDrawCard';
import { type PressAdminContext, PressEventCard } from './PressEventCard';
import { formatPressTime, PressBody } from './PressMessageBody';
import { formatReplyLabel, PressMessageHeader } from './PressMessageHeader';
import {
  PressSuggestionCard,
  type PressSuggestionContext,
} from './PressSuggestionCard';

export { formatPressTime };

export interface PendingPressMessage {
  id: string;
  channelKey: string;
  body: string;
  anonymous: boolean;
  orders: Order[];
  createdAt: number;
}

export interface PressMessageListProps {
  messages: PressMessage[];
  /** Optimistic messages currently in flight for this channel. */
  pendingMessages?: PendingPressMessage[];
  /** The reader's seat; null for a spectator, who wrote none of them and is sent no suggestion. */
  viewer: Power | null;
  provinces: Record<string, ProvinceInfo>;
  /** The match's seats, which name the player behind each signed message. */
  participants?: Record<string, GameParticipant>;
  /** The countries were drawn at Start (#318): a waiting-room message is named by its sender's sign-up, without a country. */
  drawnSeats?: boolean;
  /** Shown when the channel has no messages. */
  emptyText: string;
  /** True while the initial press feed is loading. */
  loading?: boolean;
  onHighlightProvinces: (ids: string[]) => void;
  /** A province link was tapped or clicked (the phone closes its drawer to show the map). */
  onProvincePicked?: () => void;
  listRef?: React.Ref<HTMLDivElement>;
  /** For the messages that suggest moves. */
  suggestions: PressSuggestionContext;
  /** For messages announcing a draw proposal. */
  draw?: PressDrawContext;
  /** For host-only links on administrative event cards. */
  admin?: PressAdminContext;
}

/** The messages of one channel, oldest first, with a divider wherever the turn changes. */
export const PressMessageList: React.FC<PressMessageListProps> = ({
  messages,
  pendingMessages = [],
  viewer,
  provinces,
  participants,
  drawnSeats = false,
  emptyText,
  loading = false,
  onHighlightProvinces,
  onProvincePicked,
  listRef,
  suggestions,
  draw,
  admin,
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const messageRefs = useRef<Record<string, HTMLElement | null>>({});

  const latestDrawMessageId = useMemo(() => {
    if (!draw?.proposal) return null;
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (
        m.draw_powers &&
        m.draw_powers.length > 0 &&
        matchesActiveProposal(m, draw.proposal)
      ) {
        return m.id;
      }
    }
    return null;
  }, [messages, draw?.proposal]);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const lastId = messages.length ? messages[messages.length - 1].id : null;
  const lastPendingId = pendingMessages.length
    ? pendingMessages[pendingMessages.length - 1].id
    : null;

  const { dismissedIds } = useSuggestionState();

  const declinedSuggestionIds = useMemo(() => {
    const ids = new Set<string>(dismissedIds);
    for (const m of messages) {
      if (m.suggestion_action === 'decline' && m.reply_to_id) {
        ids.add(m.reply_to_id);
      }
    }
    return ids;
  }, [messages, dismissedIds]);

  const messagesById = useMemo(() => {
    const map = new Map<string, PressMessage>();
    for (const m of messages) map.set(m.id, m);
    return map;
  }, [messages]);

  const supersededSuggestionIds = useMemo(() => {
    const ids = new Set<string>();
    const latestPrivateByTurn = new Map<string, string>();
    const latestPublicBySender = new Map<string, string>();
    for (const m of messages) {
      if (m.orders.length === 0) continue;
      if (m.reply_to_id) {
        const orig = messagesById.get(m.reply_to_id);
        if (orig && orig.sender !== null && orig.sender === m.sender) {
          ids.add(m.reply_to_id);
        }
      }
      const msgTurn = turnLabel(m);
      if (msgTurn !== suggestions.turn) continue;
      // Anonymous backchannels may come from different hidden senders: never supersede each other.
      if (m.sender === null) continue;
      if (m.recipients.length === 0) {
        const key = `${msgTurn}:${m.sender}`;
        const prev = latestPublicBySender.get(key);
        if (prev) ids.add(prev);
        latestPublicBySender.set(key, m.id);
      } else {
        const prev = latestPrivateByTurn.get(msgTurn);
        if (prev) ids.add(prev);
        latestPrivateByTurn.set(msgTurn, m.id);
      }
    }
    return ids;
  }, [messages, messagesById, suggestions.turn]);

  useEffect(() => {
    if (!highlightedId) return;
    const timer = setTimeout(() => setHighlightedId(null), 1600);
    return () => clearTimeout(timer);
  }, [highlightedId]);

  const jumpToMessage = (targetId: string) => {
    const el = messageRefs.current[targetId];
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    setHighlightedId(targetId);
  };

  // Follow the conversation: a new message, or another channel, shows its newest line.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && (lastId !== null || lastPendingId !== null)) {
      el.scrollTop = el.scrollHeight;
    }
  }, [lastId, lastPendingId]);

  return (
    <div
      className={cx(styles.messageList, scrollbarStyles.thin)}
      data-testid="press-messages"
      role="log"
      aria-live="polite"
      ref={(el) => {
        scrollRef.current = el;
        if (typeof listRef === 'function') listRef(el);
        else if (listRef) listRef.current = el;
      }}
    >
      {messages.length === 0 && pendingMessages.length === 0 && (
        <p
          className={styles.emptyText}
          data-loading={loading ? 'true' : undefined}
        >
          {loading && <Spinner size={13} />}
          <span>{emptyText}</span>
        </p>
      )}
      {messages.map((message, i) => {
        const previous = messages[i - 1];
        const divider =
          !previous || !sameDivider(previous, message) ? (
            <div className={styles.turnDivider}>
              <span>
                {message.waiting_room ? 'Waiting room' : turnLabel(message)}
              </span>
            </div>
          ) : null;
        if (message.event_kind) {
          return (
            <div key={message.id} className={styles.messageWrap}>
              {divider}
              <PressEventCard
                message={message}
                timeLabel={formatPressTime(message.sent_at)}
                participants={participants}
                admin={admin}
                pastTurns={suggestions.pastTurns}
                onAction={onProvincePicked}
              />
            </div>
          );
        }
        const repliedTo = message.reply_to_id
          ? messagesById.get(message.reply_to_id)
          : undefined;
        const repliedToMine = repliedTo
          ? pressAuthor(repliedTo, viewer, participants, drawnSeats).mine
          : false;
        const isDrawReply = Boolean(
          message.draw_action ||
            (repliedTo?.draw_powers && repliedTo.draw_powers.length > 0),
        );
        const isSelfUpdate = Boolean(
          repliedTo &&
            message.orders.length > 0 &&
            repliedTo.sender !== null &&
            repliedTo.sender === message.sender,
        );
        const replyLabel = formatReplyLabel(
          repliedTo,
          repliedToMine,
          isDrawReply,
          message.suggestion_action === 'decline',
          isSelfUpdate,
        );
        const replyLink = message.reply_to_id ? (
          <Button
            variant="ghost"
            className={styles.replyLink}
            data-testid="press-reply-link"
            onClick={() => {
              if (message.reply_to_id) jumpToMessage(message.reply_to_id);
            }}
          >
            <span className={styles.replySpine} aria-hidden="true" />
            {repliedTo?.sender && (
              <PowerFlag
                power={repliedTo.sender}
                width={13}
                height={9}
                aria-hidden="true"
              />
            )}
            <span className={styles.replyLabel}>{replyLabel}</span>
          </Button>
        ) : null;

        const isStandaloneDraw =
          !message.body &&
          Boolean(message.draw_powers && message.draw_powers.length > 0);
        if (isStandaloneDraw) {
          return (
            <div
              key={message.id}
              ref={(el) => {
                messageRefs.current[message.id] = el;
              }}
              className={styles.messageWrap}
              data-reply-highlight={
                highlightedId === message.id ? 'true' : undefined
              }
            >
              {divider}
              <PressDrawCard
                message={message}
                viewer={viewer}
                draw={draw}
                isLatestProposal={message.id === latestDrawMessageId}
                placement="feed"
                timeLabel={formatPressTime(message.sent_at)}
                onShowMap={onProvincePicked}
              />
            </div>
          );
        }
        const isStandaloneSuggestion =
          !message.body &&
          (message.orders.length > 0 || Boolean(message.suggestion_action));
        if (isStandaloneSuggestion) {
          return (
            <div
              key={message.id}
              ref={(el) => {
                messageRefs.current[message.id] = el;
              }}
              className={styles.messageWrap}
              data-reply-highlight={
                highlightedId === message.id ? 'true' : undefined
              }
            >
              {divider}
              {replyLink}
              <PressSuggestionCard
                {...suggestions}
                message={message}
                viewer={viewer}
                provinces={provinces}
                declined={declinedSuggestionIds.has(message.id)}
                superseded={supersededSuggestionIds.has(message.id)}
                placement="feed"
                timeLabel={formatPressTime(message.sent_at)}
                onShowMap={onProvincePicked}
              />
            </div>
          );
        }
        // Only a signed message is named: a hidden author has no seat to look up.
        const { mine, playerName, nameOnly } = pressAuthor(
          message,
          viewer,
          participants,
          drawnSeats,
        );
        const hidden = message.sender === null;
        const color =
          !nameOnly && message.sender
            ? accessiblePowerColor(message.sender)
            : undefined;
        return (
          <div key={message.id} className={styles.messageWrap}>
            {divider}
            {replyLink}
            <article
              ref={(el) => {
                messageRefs.current[message.id] = el;
              }}
              className={styles.message}
              data-testid="press-message"
              data-surface="telegram"
              data-mine={mine ? 'true' : undefined}
              data-anonymous={message.anonymous ? 'true' : undefined}
              data-reply-highlight={
                highlightedId === message.id ? 'true' : undefined
              }
              style={color ? { borderLeftColor: color } : undefined}
            >
              <PressMessageHeader
                iconPower={message.sender}
                authorLabel={
                  hidden
                    ? 'Anonymous'
                    : mine
                      ? 'You'
                      : nameOnly
                        ? (playerName ?? '')
                        : powerShortName(message.sender as Power)
                }
                playerName={playerName}
                nameOnly={nameOnly}
                showAnonymousTag={Boolean(message.anonymous && !hidden)}
                anonymousTitle="Sent anonymously"
                sentAt={message.sent_at}
                timeLabel={formatPressTime(message.sent_at)}
              />
              {message.body && (
                <PressBody
                  body={message.body}
                  provinces={provinces}
                  onHighlightProvinces={onHighlightProvinces}
                  onProvincePicked={onProvincePicked}
                />
              )}
              {message.orders.length > 0 && (
                <PressSuggestionCard
                  {...suggestions}
                  message={message}
                  viewer={viewer}
                  provinces={provinces}
                  declined={declinedSuggestionIds.has(message.id)}
                  superseded={supersededSuggestionIds.has(message.id)}
                  onShowMap={onProvincePicked}
                />
              )}
              {message.draw_powers && message.draw_powers.length > 0 && (
                <PressDrawCard
                  message={message}
                  viewer={viewer}
                  draw={draw}
                  isLatestProposal={message.id === latestDrawMessageId}
                  onShowMap={onProvincePicked}
                />
              )}
            </article>
          </div>
        );
      })}
      {pendingMessages.map((pending) => {
        const color = viewer ? accessiblePowerColor(viewer) : undefined;
        return (
          <div key={pending.id} className={styles.messageWrap}>
            <article
              className={styles.message}
              data-testid="press-message-pending"
              data-surface="telegram"
              data-mine="true"
              data-pending="true"
              data-anonymous={pending.anonymous ? 'true' : undefined}
              style={color ? { borderLeftColor: color } : undefined}
            >
              <PressMessageHeader
                iconPower={viewer}
                authorLabel="You"
                showAnonymousTag={Boolean(pending.anonymous)}
                anonymousTitle="Sending anonymously"
              />
              {pending.body && (
                <PressBody
                  body={pending.body}
                  provinces={provinces}
                  onHighlightProvinces={onHighlightProvinces}
                  onProvincePicked={onProvincePicked}
                />
              )}
            </article>
          </div>
        );
      })}
    </div>
  );
};
