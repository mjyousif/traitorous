import { VenetianMask } from 'lucide-react';
import type React from 'react';
import { useEffect, useRef } from 'react';
import { showsAbbreviations } from '../../../data/provinceAbbreviations';
import { getPowerMeta } from '../../../map/mapPackStore';
import type {
  GameParticipant,
  Power,
  PressMessage,
  ProvinceInfo,
} from '../../../types/diplomacy';
import { cx } from '../../../utils/cx';
import { powerShortName } from '../../../utils/powerHelpers';
import { sameTurn, splitProvinceRefs } from '../../../utils/pressHelpers';
import { provinceName, turnMiddotLabel } from '../../../utils/turnFormat';
import { PowerFlag } from '../../ui/PowerFlag';
import scrollbarStyles from '../../ui/Scrollbars.module.css';
import { Spinner } from '../../ui/Spinner';
import styles from '../PressSection.module.css';
import {
  PressSuggestionCard,
  type PressSuggestionContext,
} from './PressSuggestionCard';

export interface PressMessageListProps {
  messages: PressMessage[];
  /** The reader's seat; null for a spectator, who wrote none of them and is sent no suggestion. */
  viewer: Power | null;
  provinces: Record<string, ProvinceInfo>;
  /** The match's seats, which name the player behind each signed message. */
  participants?: Record<string, GameParticipant>;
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
}

function timeOf(sentAt: string): string {
  const date = new Date(sentAt);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/** A message's text, with each province it names linked to the map. */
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
      {splitProvinceRefs(body, provinces).map((part, i) =>
        part.kind === 'text' ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed string
          <span key={i}>{part.text}</span>
        ) : (
          <button
            // biome-ignore lint/suspicious/noArrayIndexKey: parts of one fixed string
            key={i}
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
      )}
    </p>
  );
};

/** The messages of one channel, oldest first, with a divider wherever the turn changes. */
export const PressMessageList: React.FC<PressMessageListProps> = ({
  messages,
  viewer,
  provinces,
  participants,
  emptyText,
  loading = false,
  onHighlightProvinces,
  onProvincePicked,
  listRef,
  suggestions,
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const lastId = messages.length ? messages[messages.length - 1].id : null;

  // Follow the conversation: a new message, or another channel, shows its newest line.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && lastId !== null) el.scrollTop = el.scrollHeight;
  }, [lastId]);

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
      {messages.length === 0 && (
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
        const mine = viewer !== null && message.sender === viewer;
        const hidden = message.sender === null;
        const color = message.sender
          ? getPowerMeta(message.sender)?.fillColor
          : undefined;
        // Only a signed message is named: a hidden author has no seat to look up.
        const playerName =
          message.sender && !mine
            ? participants?.[message.sender]?.display_name
            : undefined;
        return (
          <div key={message.id} className={styles.messageWrap}>
            {(!previous || !sameTurn(previous, message)) && (
              <div className={styles.turnDivider}>
                <span>{turnMiddotLabel(message)}</span>
              </div>
            )}
            <article
              className={styles.message}
              data-testid="press-message"
              data-surface="telegram"
              data-mine={mine ? 'true' : undefined}
              data-anonymous={message.anonymous ? 'true' : undefined}
              style={color ? { borderLeftColor: color } : undefined}
            >
              <header className={styles.messageHeader}>
                <span className={styles.messageAuthor}>
                  {message.sender ? (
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
                        : powerShortName(message.sender as Power)}
                  </span>
                  {playerName && (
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
                  {timeOf(message.sent_at)}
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
            </article>
          </div>
        );
      })}
    </div>
  );
};
