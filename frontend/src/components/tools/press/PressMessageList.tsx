import { Swords, VenetianMask } from 'lucide-react';
import type React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { showsAbbreviations } from '../../../data/provinceAbbreviations';
import { useGameLinkName } from '../../../lib/gameLinkCache';
import { getPowerMeta } from '../../../map/mapPackStore';
import type {
  GameParticipant,
  Order,
  Power,
  PressMessage,
  ProvinceInfo,
} from '../../../types/diplomacy';
import { cx } from '../../../utils/cx';
import { powerShortName } from '../../../utils/powerHelpers';
import {
  pressAuthor,
  sameDivider,
  splitProvinceRefs,
  splitTraitorousLinks,
} from '../../../utils/pressHelpers';
import { provinceName, turnMiddotLabel } from '../../../utils/turnFormat';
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
import {
  PressSuggestionCard,
  type PressSuggestionContext,
} from './PressSuggestionCard';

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
}

export function formatPressTime(
  sentAt: string,
  now: Date = new Date(),
): string {
  const date = new Date(sentAt);
  if (Number.isNaN(date.getTime())) return '';
  const sameYear = date.getFullYear() === now.getFullYear();
  const day = date.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
  const time = date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
  return `${day}, ${time}`;
}

const GameLinkChip: React.FC<{
  gameId: string;
  href: string;
  fallback: string;
}> = ({ gameId, href, fallback }) => {
  const gameName = useGameLinkName(gameId);
  return (
    <a
      className={styles.gameLink}
      data-testid="press-game-link"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title={fallback}
    >
      <Swords size={11} aria-hidden="true" />
      <span>{gameName ?? fallback}</span>
    </a>
  );
};

/** A message's text, with each province and Traitorous game URL linked. */
const PressBody: React.FC<
  Pick<
    PressMessageListProps,
    'provinces' | 'onHighlightProvinces' | 'onProvincePicked'
  > & { body: string }
> = ({ body, provinces, onHighlightProvinces, onProvincePicked }) => {
  // A picked province stays lit after the pointer leaves, until another is hovered.
  const pinned = useRef(false);
  return (
    <p className={styles.messageBody}>
      {splitTraitorousLinks(body).map((segment, segIdx) => {
        if (segment.kind === 'gameLink') {
          return (
            <GameLinkChip
              // biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed string
              key={segIdx}
              gameId={segment.gameId}
              href={segment.href}
              fallback={segment.text}
            />
          );
        }
        if (segment.kind === 'link') {
          return (
            <a
              // biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed string
              key={segIdx}
              className={styles.gameLink}
              href={segment.href}
              target="_blank"
              rel="noopener noreferrer"
            >
              {segment.text}
            </a>
          );
        }
        return splitProvinceRefs(segment.text, provinces).map((part, i) =>
          part.kind === 'text' ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed string
            <span key={`${segIdx}-${i}`}>{part.text}</span>
          ) : (
            <button
              // biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed string
              key={`${segIdx}-${i}`}
              type="button"
              className={styles.provinceLink}
              data-testid="press-province-link"
              data-province={part.province}
              title={`Show ${provinceName(provinces, part.province)} on the map`}
              onPointerEnter={(e) => {
                if (e.pointerType === 'touch') return;
                pinned.current = false;
                onHighlightProvinces([part.province]);
              }}
              onPointerLeave={(e) => {
                if (e.pointerType === 'touch' || pinned.current) return;
                onHighlightProvinces([]);
              }}
              onClick={() => {
                pinned.current = true;
                onHighlightProvinces([part.province]);
                onProvincePicked?.();
              }}
            >
              {/* As typed, unless this reader chose abbreviations. */}
              {showsAbbreviations(provinces)
                ? provinceName(provinces, part.province)
                : part.text}
            </button>
          ),
        );
      })}
    </p>
  );
};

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

  const messagesById = useMemo(() => {
    const map = new Map<string, PressMessage>();
    for (const m of messages) map.set(m.id, m);
    return map;
  }, [messages]);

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
            ? getPowerMeta(message.sender)?.fillColor
            : undefined;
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
        const replyLabel = repliedTo
          ? isDrawReply
            ? repliedTo.sender === null
              ? 'Response to draw proposal'
              : repliedToMine
                ? 'Response to your draw proposal'
                : `Response to ${powerShortName(repliedTo.sender)}'s draw proposal`
            : repliedTo.sender === null
              ? 'Counter-suggestion to anonymous orders'
              : repliedToMine
                ? 'Counter-suggestion to your orders'
                : `Counter-suggestion to ${powerShortName(repliedTo.sender)}'s orders`
          : isDrawReply
            ? 'Response to draw proposal'
            : 'Counter-suggestion';
        return (
          <div key={message.id} className={styles.messageWrap}>
            {(!previous || !sameDivider(previous, message)) && (
              <div className={styles.turnDivider}>
                <span>
                  {message.waiting_room
                    ? 'Waiting room'
                    : turnMiddotLabel(message)}
                </span>
              </div>
            )}
            {message.reply_to_id && (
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
            )}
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
              <header className={styles.messageHeader}>
                <span className={styles.messageAuthor}>
                  {nameOnly ? null : message.sender ? (
                    <PowerFlag
                      power={message.sender}
                      width={17}
                      height={12}
                      aria-hidden="true"
                    />
                  ) : (
                    <VenetianMask size={13} aria-hidden="true" />
                  )}
                  <span data-testid="press-author">
                    {hidden
                      ? 'Anonymous'
                      : mine
                        ? 'You'
                        : nameOnly
                          ? playerName
                          : powerShortName(message.sender as Power)}
                  </span>
                  {playerName && !nameOnly && (
                    <span
                      className={styles.playerName}
                      data-testid="press-player-name"
                      title={playerName}
                    >
                      · {playerName}
                    </span>
                  )}
                  {message.anonymous && !hidden && (
                    <span
                      className={styles.anonymousTag}
                      title="Sent anonymously"
                    >
                      <VenetianMask size={11} aria-hidden="true" />
                      anonymously
                    </span>
                  )}
                </span>
                <time className={styles.messageTime} dateTime={message.sent_at}>
                  {formatPressTime(message.sent_at)}
                </time>
              </header>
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
        const color = viewer ? getPowerMeta(viewer)?.fillColor : undefined;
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
              <header className={styles.messageHeader}>
                <span className={styles.messageAuthor}>
                  {viewer ? (
                    <PowerFlag
                      power={viewer}
                      width={17}
                      height={12}
                      aria-hidden="true"
                    />
                  ) : (
                    <VenetianMask size={13} aria-hidden="true" />
                  )}
                  <span data-testid="press-author">You</span>
                  {pending.anonymous && (
                    <span
                      className={styles.anonymousTag}
                      title="Sending anonymously"
                    >
                      <VenetianMask size={11} aria-hidden="true" />
                      anonymously
                    </span>
                  )}
                </span>
              </header>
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
