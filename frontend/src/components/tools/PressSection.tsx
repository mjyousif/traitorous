import type React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { sendPress, usePressState } from '../../hooks/usePress';
import { finishedOrders, useSuggestionState } from '../../hooks/useSuggestion';
import { pressStore } from '../../lib/pressStore';
import { suggestionStore } from '../../lib/suggestionStore';
import type {
  GameParticipant,
  Power,
  PressRule,
  ProvinceInfo,
  Unit,
} from '../../types/diplomacy';
import { indexActiveUnitsByProvince } from '../../utils/orderProgress';
import { formatPowerList } from '../../utils/powerHelpers';
import {
  buildChannels,
  containsUrl,
  destinationOf,
  PUBLIC_CHANNEL,
} from '../../utils/pressHelpers';
import { CollapsibleSection } from '../ui/CollapsibleSection';
import { CountBadge } from '../ui/CountBadge';
import styles from './PressSection.module.css';
import { PressChannelTabs } from './press/PressChannelTabs';
import { PressComposer } from './press/PressComposer';
import type { PressDrawContext } from './press/PressDrawCard';
import type { PressAdminContext } from './press/PressEventCard';
import {
  type PendingPressMessage,
  PressMessageList,
} from './press/PressMessageList';
import { PressRecipientBar } from './press/PressRecipientBar';
import type { PastTurnOpener } from './press/PressSuggestionCard';
import { SpectatorPress } from './press/SpectatorPress';

export interface PressSectionProps {
  /** The match (never a private sandbox copy's id). */
  gameId: string;
  /** The seat the player writes from; null while watching, which shows the public box alone. */
  power: Power | null;
  /** The player surrendered this seat, so they can read but no longer write. */
  surrendered: boolean;
  provinces: Record<string, ProvinceInfo>;
  /** The units on the live board, which name the units a move suggestion is for. */
  units: Unit[];
  /** Match seats so the mobile recipient strip can disable unclaimed countries. */
  participants?: Record<string, GameParticipant>;
  /** The countries were drawn at Start (#318): a waiting-room message is named by its sender's sign-up, without a country. */
  drawnSeats?: boolean;
  /** The turn being played, e.g. "Spring 1901 Movement". */
  turn: string;
  /**
   * The same turn while moves can be suggested, shown and taken: a Movement phase of a game
   * still on, with the live board on screen. Null otherwise.
   */
  suggestTurn: string | null;
  /** The match's press rule (`GameRules.press`); a classic game's is `full`. */
  pressRule?: PressRule;
  /** With quiet phases, when press reopens (`pressReopens`); null while it is open. */
  quietUntil?: string | null;
  /** The game has a winner or a shared draw, which opens the public box under every rule. */
  gameOver?: boolean;
  onHighlightProvinces: (ids: string[]) => void;
  /** A province link was picked (the phone closes the drawer or sheet to show the map). */
  onProvincePicked?: () => void;
  /** False while the section cannot be seen (a closed drawer or sheet), so nothing is marked read. */
  visible?: boolean;
  /** 'section' sits inside the sidebar's collapsible box; 'sheet' fills the phone Press sheet. */
  variant?: 'section' | 'sheet';
  /** Active draw proposal actions for private draw-proposal threads. */
  draw?: PressDrawContext;
  /** Host-only navigation for administrative press event cards. */
  admin?: PressAdminContext;
  /** Opens a passed turn so a suggestion made for it can be looked at; absent while the board is taken. */
  pastTurns?: PastTurnOpener;
}

/**
 * Press: the public box and private threads of a match. The letter buttons on the Diplomatic
 * Standing rows pick the conversation: none lit is the public box, lit countries are a private
 * thread with exactly those powers. The mask hides the author in whichever one is open;
 * incoming one-to-one anonymous notes land in the receive-only Backchannel inbox. The store
 * (`lib/pressStore`) holds the messages.
 * A signed private thread can also carry a move suggestion: the lamp button starts one, it is
 * written on the map (`lib/suggestionStore` holds the draft) and goes out with the next message.
 */
export const PressSection: React.FC<PressSectionProps> = (props) =>
  props.power === null ? (
    <SpectatorPress key={`spectator:${props.gameId}`} {...props} />
  ) : (
    <PlayerPressSection
      key={`${props.gameId}:${props.power}`}
      {...props}
      power={props.power}
    />
  );

const PlayerPressSection: React.FC<PressSectionProps & { power: Power }> = ({
  gameId,
  power,
  surrendered,
  provinces,
  units,
  participants,
  drawnSeats,
  turn,
  suggestTurn,
  pressRule = 'full',
  quietUntil = null,
  gameOver = false,
  onHighlightProvinces,
  onProvincePicked,
  visible = true,
  variant = 'section',
  draw,
  pastTurns,
  admin,
}) => {
  const press = usePressState();
  const { draft, viewing } = useSuggestionState();
  // A conversation picked from its chip that the recipients do not lead to: (after the game) a
  // thread the player was never in.
  const [browseKey, setBrowseKey] = useState<string | null>(null);
  const recipients = press.recipients;
  const [pendingMessages, setPendingMessages] = useState<PendingPressMessage[]>(
    [],
  );
  const [onScreen, setOnScreen] = useState(true);
  const listRef = useRef<HTMLDivElement | null>(null);

  const ready = press.gameId === gameId && press.power === power;
  // Picking a country on the standings leads to its conversation.
  // Reset during render, so the list never shows the old conversation for a frame.
  const [seenRecipients, setSeenRecipients] = useState(recipients);
  if (seenRecipients !== recipients) {
    setSeenRecipients(recipients);
    setBrowseKey(null);
  }
  const activeKey = browseKey ?? destinationOf(recipients, power);
  const viewerJoinedAt = participants?.[power]?.joined_at ?? press.seatJoinedAt;
  const channels = useMemo(
    () =>
      buildChannels(
        ready ? press.messages : [],
        power,
        press.lastRead,
        activeKey,
        viewerJoinedAt,
      ),
    [ready, press.messages, press.lastRead, power, activeKey, viewerJoinedAt],
  );
  const active = channels.find((c) => c.key === activeKey) ?? channels[0];
  // The draft is the open conversation's own: what is written to one country must never be
  // sitting in the box when the public one opens.
  const written = ready ? press.drafts[active.key] : undefined;
  const text = written?.text ?? '';
  const sendAnonymous = written?.anonymous ?? (ready && press.anonymous);
  const unread = channels.reduce((sum, c) => sum + c.unread, 0);
  const unreadByThread = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const channel of channels) {
      counts[channel.key] = channel.unread;
    }
    return counts;
  }, [channels]);
  const isSheet = variant === 'sheet';

  // Only what the player can actually see counts as read: on a phone the sheet may be hidden,
  // and on desktop the left sidebar is always visible when expanded.
  useEffect(() => {
    const el = listRef.current;
    if (!isSheet || !el || typeof IntersectionObserver === 'undefined') {
      setOnScreen(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) =>
      setOnScreen(entry.isIntersecting),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [isSheet]);
  useEffect(() => {
    if (ready && visible && (!isSheet || onScreen) && active.lastSeq > 0) {
      pressStore.markRead(active.key, active.lastSeq);
    }
  }, [ready, visible, isSheet, onScreen, active.key, active.lastSeq]);

  const selectChannel = (key: string) => {
    const channel = channels.find((c) => c.key === key);
    if (ready && visible && channel && channel.lastSeq > 0) {
      pressStore.markRead(channel.key, channel.lastSeq);
    }
    const mine = channel?.kind === 'thread' && channel.members.includes(power);
    pressStore.setRecipients(
      mine ? (channel?.members ?? []).filter((p) => p !== power) : [],
    );
    // Set after the recipients, whose change clears it.
    setSeenRecipients(pressStore.getState().recipients);
    setBrowseKey(mine || key === PUBLIC_CHANNEL ? null : key);
  };
  const changeAnonymous = (next: boolean) => {
    pressStore.setAnonymous(active.key, next);
    setBrowseKey(null);
  };

  const inOwnThread =
    active.kind !== 'thread' || active.members.includes(power);
  const rule = pressRuleNote(pressRule, gameOver);
  let blocked: string | null = null;
  if (!rule.anyAllowed) blocked = rule.note;
  else if (quietUntil)
    blocked = `Press is closed during retreats and builds. It reopens ${quietUntil}.`;
  else if (!rule.privateAllowed && recipients.length > 0)
    blocked = 'This match allows public press only.';
  else if (active.kind === 'backchannel')
    blocked =
      'Select a power in Diplomatic Standing to send an anonymous message.';
  else if (!inOwnThread) blocked = 'You are not in this thread.';

  let destination = sendAnonymous
    ? 'To everyone, unsigned.'
    : 'To everyone, in the public box.';
  if (recipients.length === 1) {
    destination = sendAnonymous
      ? `Unsigned, to ${formatPowerList(recipients)} (one-way backchannel).`
      : `Private to ${formatPowerList(recipients)}.`;
  } else if (recipients.length > 1) {
    destination = sendAnonymous
      ? `Unsigned, to the thread with ${formatPowerList(recipients)}.`
      : `Private to ${formatPowerList(recipients)}.`;
  }

  const unitsByProvince = useMemo(
    () => indexActiveUnitsByProvince(units),
    [units],
  );

  // A suggestion is written for one channel (public, signed thread, or 1-to-1 anonymous).
  // Switching countries or toggling the mask into an anonymous group thread discards it.
  const draftIsHere =
    draft !== null &&
    (Boolean(draft.sourceMessageId) ||
      Boolean(draft.anonymous) === sendAnonymous) &&
    (!sendAnonymous || recipients.length <= 1) &&
    draft.members.length === recipients.length &&
    draft.members.every((p) => recipients.includes(p));
  useEffect(() => {
    if (draft && !draftIsHere) suggestionStore.clear();
  }, [draft, draftIsHere]);
  const draftOrders = draftIsHere && draft ? Object.values(draft.orders) : [];
  const sendable = finishedOrders(draftIsHere && draft ? draft.orders : {});
  const canSuggest =
    suggestTurn !== null &&
    !blocked &&
    (!sendAnonymous || recipients.length <= 1) &&
    (active.kind === 'public' ||
      (active.kind === 'thread' && recipients.length > 0));
  const startSuggestion = () => {
    if (!draftIsHere && suggestTurn) {
      suggestionStore.startDraft(recipients, suggestTurn, sendAnonymous);
    }
    onProvincePicked?.();
  };

  const handleSend = async () => {
    const body = text.trim();
    if ((!body && sendable.length === 0) || blocked) return;
    const channelKey = active.key;
    const requestAnonymous = sendAnonymous;
    if (body && containsUrl(body)) {
      pressStore.failDraft(gameId, power, channelKey, {
        text,
        anonymous: requestAnonymous,
        error: 'Links and URLs are not allowed in press messages.',
      });
      return;
    }
    const now = Date.now();
    const pendingId = `pending-${now}-${Math.random().toString(36).slice(2, 8)}`;
    const requestRecipients = [...recipients];
    const requestOrders = [...sendable];
    const requestReplyTo =
      draftIsHere && draft?.sourceMessageId ? draft.sourceMessageId : undefined;
    const sentDraft = draftIsHere ? draft : null;

    setPendingMessages((prev) => [
      ...prev,
      {
        id: pendingId,
        channelKey,
        body,
        anonymous: requestAnonymous,
        orders: requestOrders,
        createdAt: now,
      },
    ]);
    pressStore.setDraft(channelKey, '');

    try {
      await sendPress(gameId, {
        power,
        recipients: requestRecipients,
        anonymous: requestAnonymous,
        body,
        // A plain message is sent exactly as before.
        ...(requestOrders.length > 0 ? { orders: requestOrders } : {}),
        ...(requestReplyTo ? { reply_to_id: requestReplyTo } : {}),
      });
      if (sentDraft && suggestionStore.getState().draft === sentDraft) {
        suggestionStore.clear();
      }
    } catch (ex) {
      pressStore.failDraft(gameId, power, channelKey, {
        text: body,
        anonymous: requestAnonymous,
        error:
          ex instanceof Error ? ex.message : 'The message could not be sent.',
      });
    } finally {
      setPendingMessages((prev) => prev.filter((p) => p.id !== pendingId));
    }
  };

  const activePending = useMemo(() => {
    const channelPending = pendingMessages.filter(
      (p) => p.channelKey === active.key,
    );
    if (channelPending.length === 0) return channelPending;
    // If the WebSocket broadcast delivers the confirmed message before the HTTP
    // response finishes, hide the matching pending item immediately to avoid a duplicate.
    const usedIds = new Set<string>();
    return channelPending.filter((p) => {
      const match = active.messages.find((m) => {
        if (usedIds.has(m.id)) return false;
        if (m.sender !== power || m.anonymous !== p.anonymous) return false;
        if (m.body !== p.body) return false;
        const sentMs = Date.parse(m.sent_at);
        return Number.isNaN(sentMs) || sentMs >= p.createdAt - 5000;
      });
      if (match) {
        usedIds.add(match.id);
        return false;
      }
      return true;
    });
  }, [pendingMessages, active.key, active.messages, power]);

  const pressContent = (
    <div
      className={styles.press}
      data-testid="press-section"
      data-press-sheet={isSheet ? 'true' : undefined}
    >
      {rule.note && (
        <p className={styles.ruleNote} data-testid="press-rule-note">
          {rule.note}
        </p>
      )}
      {isSheet && !surrendered && rule.privateAllowed && (
        <PressRecipientBar
          viewer={power}
          recipients={recipients}
          participants={participants}
          unreadByThread={unreadByThread}
          onSelectPublic={() => selectChannel(PUBLIC_CHANNEL)}
          onTogglePower={(targetPower) =>
            pressStore.toggleRecipient(targetPower)
          }
        />
      )}
      <PressChannelTabs
        channels={channels}
        activeKey={active.key}
        viewer={power}
        onSelect={selectChannel}
      />
      <PressMessageList
        listRef={listRef}
        messages={active.messages}
        pendingMessages={activePending}
        viewer={power}
        provinces={provinces}
        participants={participants}
        drawnSeats={drawnSeats}
        emptyText={
          press.status === 'loading'
            ? 'Reading the dispatches…'
            : press.status === 'error'
              ? 'Press could not be loaded. It will be tried again.'
              : 'No messages yet.'
        }
        loading={press.status === 'loading'}
        onHighlightProvinces={onHighlightProvinces}
        onProvincePicked={onProvincePicked}
        suggestions={{
          unitsByProvince,
          turn,
          boardFree: suggestTurn !== null,
          viewingId: viewing?.id ?? draft?.sourceMessageId ?? null,
          pastTurns,
        }}
        draw={draw}
        admin={admin}
      />
      {rule.anyAllowed && (
        <PressComposer
          plainOnly={surrendered}
          draft={text}
          onDraftChange={(next) => pressStore.setDraft(active.key, next)}
          anonymous={sendAnonymous}
          onAnonymousChange={changeAnonymous}
          destination={destination}
          blocked={blocked}
          sending={false}
          error={written?.error ?? null}
          onSend={handleSend}
          suggest={
            canSuggest || draftIsHere
              ? {
                  active: draftIsHere,
                  count: sendable.length,
                  incomplete: sendable.length < draftOrders.length,
                  onStart: startSuggestion,
                }
              : undefined
          }
        />
      )}
    </div>
  );

  if (isSheet) return pressContent;

  return (
    <CollapsibleSection
      title="Press"
      className={styles.pressSectionHost}
      contentClassName={styles.pressSectionContent}
      collapsible={false}
      badge={
        unread > 0 ? (
          <CountBadge
            count={unread}
            size="md"
            testId="press-unread-total"
            role="status"
            ariaLabel={`${unread} unread press ${unread === 1 ? 'message' : 'messages'}`}
          />
        ) : undefined
      }
    >
      {pressContent}
    </CollapsibleSection>
  );
};

/**
 * What the match's press rule lets a seated player send now, and the line that says so (null
 * for full press). The server holds the same rule (`api/press.py`).
 */
export function pressRuleNote(
  rule: PressRule,
  gameOver: boolean,
): { anyAllowed: boolean; privateAllowed: boolean; note: string | null } {
  if (rule === 'full')
    return { anyAllowed: true, privateAllowed: true, note: null };
  if (rule === 'quiet') {
    return {
      anyAllowed: true,
      privateAllowed: true,
      note: gameOver
        ? null
        : 'Quiet phases: no press during retreats and builds.',
    };
  }
  if (rule === 'public') {
    return {
      anyAllowed: true,
      privateAllowed: false,
      note: 'Public press only: every message goes to the public box.',
    };
  }
  return gameOver
    ? {
        anyAllowed: true,
        privateAllowed: false,
        note: 'No press was allowed during this game. Now it is over, the public box is open.',
      }
    : {
        anyAllowed: false,
        privateAllowed: false,
        note: 'No press in this match until the game is over. Moves do the talking.',
      };
}
