import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { sendPress, usePressState, usePressSync } from '../../hooks/usePress';
import { pressStore } from '../../lib/pressStore';
import type { GameParticipant, Power } from '../../types/diplomacy';
import { PUBLIC_CHANNEL } from '../../utils/pressHelpers';
import { PressComposer } from '../tools/press/PressComposer';
import { PressMessageList } from '../tools/press/PressMessageList';
import styles from './WaitingRoomChat.module.css';

export interface WaitingRoomChatProps {
  gameId: string;
  /** The reader's seat. Only seated players have the chat. */
  power: Power;
  participants: Record<string, GameParticipant>;
  /** The match has no press, so the chat ends at the start instead of carrying over. */
  noPress: boolean;
  /** The countries are drawn at Start, so its messages are named by player alone. */
  drawnSeats?: boolean;
  /** Hide the internal heading when rendered inside a drawer that already has one. */
  hideTitle?: boolean;
}

const NO_SUGGESTIONS = {
  unitsByProvince: {},
  turn: '',
  boardFree: false,
  viewingId: null,
};
const NO_PROVINCES = {};
const ignore = () => {};

/**
 * The waiting room's chat: the game's public press box before the start, for the seated players
 * alone, signed and plain. It is the same press the board shows once the game starts (in a match
 * with no press, the server deletes it then).
 */
export const WaitingRoomChat: React.FC<WaitingRoomChatProps> = ({
  gameId,
  power,
  participants,
  noPress,
  drawnSeats = false,
  hideTitle = false,
}) => {
  usePressSync({ gameId, power });
  const press = usePressState();
  const ready =
    press.gameId === gameId &&
    press.power === power &&
    press.status === 'ready';
  const messages = ready ? press.messages : [];
  const lastSeq = messages.length ? messages[messages.length - 1].seq : 0;

  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Only what the player can see counts as read: on a phone the chat sits below the seats.
  const listRef = useRef<HTMLDivElement | null>(null);
  const [onScreen, setOnScreen] = useState(false);
  useEffect(() => {
    const el = listRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) =>
      setOnScreen(entry.isIntersecting),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (ready && onScreen && lastSeq > 0) {
      pressStore.markRead(PUBLIC_CHANNEL, lastSeq);
    }
  }, [ready, onScreen, lastSeq]);

  const send = async () => {
    const body = draft.trim();
    if (!body) return;
    setSending(true);
    setError(null);
    // Emptied now, not once it is sent: the next message can be typed in the meantime.
    setDraft('');
    try {
      await sendPress(gameId, {
        power,
        recipients: [],
        anonymous: false,
        body,
        orders: [],
      });
    } catch (ex) {
      setDraft((next) => (next ? `${body}\n${next}` : body));
      setError(
        ex instanceof Error ? ex.message : 'The message could not be sent.',
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <section
      className={styles.chat}
      aria-label="Chat"
      data-testid="waiting-room-chat"
    >
      {!hideTitle && (
        <h2 className={styles.title}>
          <span>Chat</span>
        </h2>
      )}
      <PressMessageList
        messages={messages}
        viewer={power}
        provinces={NO_PROVINCES}
        participants={participants}
        drawnSeats={drawnSeats}
        emptyText="No messages yet."
        loading={press.status === 'loading'}
        onHighlightProvinces={ignore}
        listRef={listRef}
        suggestions={NO_SUGGESTIONS}
      />
      <PressComposer
        draft={draft}
        onDraftChange={setDraft}
        anonymous={false}
        onAnonymousChange={ignore}
        destination={
          noPress
            ? 'To everyone seated. Cleared when the game starts.'
            : 'To everyone seated. Kept as public press.'
        }
        blocked={ready ? null : 'Loading the chat…'}
        sending={sending}
        error={error}
        plainOnly
        onSend={() => void send()}
      />
    </section>
  );
};
