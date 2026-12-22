// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { withTerritoryNames } from '../data/provinceAbbreviations';
import type { Power, PressMessage, ProvinceInfo } from '../types/diplomacy';
import {
  BACKCHANNEL,
  buildChannels,
  channelOf,
  containsUrl,
  destinationOf,
  loadReadMarks,
  MAX_READ_MARK_GAMES,
  mergeMessages,
  PUBLIC_CHANNEL,
  pressAuthor,
  sameDivider,
  saveReadMarks,
  splitProvinceRefs,
  splitTraitorousLinks,
  threadKey,
  totalUnread,
} from './pressHelpers';

const msg = (
  seq: number,
  sender: Power | null,
  recipients: Power[] = [],
  extra: Partial<PressMessage> = {},
): PressMessage => ({
  id: `m${seq}`,
  seq,
  sender,
  anonymous: sender === null,
  recipients,
  body: `message ${seq}`,
  sent_at: '2026-11-13T12:00:00+00:00',
  season: 'Spring',
  year: 1901,
  phase: 'Movement',
  orders: [],
  ...extra,
});

const province = (id: string, name: string): ProvinceInfo =>
  ({ id, name }) as ProvinceInfo;
const PROVINCES: Record<string, ProvinceInfo> = {
  BUR: province('BUR', 'Burgundy'),
  PAR: province('PAR', 'Paris'),
  WAR: province('WAR', 'Warsaw'),
  NTH: province('NTH', 'North Sea'),
  NAO: province('NAO', 'North Atlantic Ocean'),
  RUM: province('RUM', 'Rum'),
};

beforeEach(() => localStorage.clear());

describe('channels', () => {
  it('names a thread by its powers, whoever writes', () => {
    expect(threadKey(['GERMANY', 'FRANCE'])).toBe(
      threadKey(['FRANCE', 'GERMANY']),
    );
    expect(channelOf(msg(1, 'FRANCE', ['GERMANY']))).toBe(
      channelOf(msg(2, 'GERMANY', ['FRANCE'])),
    );
  });

  it('keeps a group apart from the one-to-one threads inside it', () => {
    expect(channelOf(msg(1, 'FRANCE', ['GERMANY', 'ITALY']))).not.toBe(
      channelOf(msg(2, 'FRANCE', ['GERMANY'])),
    );
  });

  it('puts public press, anonymous or not, in the public box', () => {
    expect(channelOf(msg(1, 'FRANCE'))).toBe(PUBLIC_CHANNEL);
    expect(channelOf(msg(2, null))).toBe(PUBLIC_CHANNEL);
  });

  it('puts an anonymous private message in its thread, hidden or revealed', () => {
    const thread = threadKey(['FRANCE', 'GERMANY', 'ITALY']);
    // While the author is hidden the server lists the whole thread as the recipients.
    expect(channelOf(msg(1, null, ['FRANCE', 'GERMANY', 'ITALY']))).toBe(
      thread,
    );
    expect(
      channelOf(msg(2, 'GERMANY', ['FRANCE', 'ITALY'], { anonymous: true })),
    ).toBe(thread);
  });

  it('routes incoming one-to-one anonymous messages to the Backchannel inbox', () => {
    expect(channelOf(msg(1, null, ['FRANCE']))).toBe(BACKCHANNEL);
    // The sender still sees their own sent message in their thread with the recipient.
    expect(channelOf(msg(2, 'FRANCE', ['GERMANY'], { anonymous: true }))).toBe(
      threadKey(['FRANCE', 'GERMANY']),
    );
  });

  it('places Backchannel right after Public when incoming anonymous DMs exist', () => {
    const channels = buildChannels(
      [msg(1, 'GERMANY', ['FRANCE']), msg(2, null, ['FRANCE'])],
      'FRANCE',
      {},
    );
    expect(channels.map((c) => c.key)).toEqual([
      PUBLIC_CHANNEL,
      BACKCHANNEL,
      'FRANCE+GERMANY',
    ]);
    expect(channels[1].kind).toBe('backchannel');
    expect(channels[1].members).toEqual([]);
  });

  it('says where a message being written will land', () => {
    expect(destinationOf([], 'FRANCE')).toBe(PUBLIC_CHANNEL);
    expect(destinationOf(['GERMANY'], 'FRANCE')).toBe(
      threadKey(['FRANCE', 'GERMANY']),
    );
  });

  it('lists the public box first and the busiest threads next', () => {
    const channels = buildChannels(
      [
        msg(1, null, ['FRANCE', 'GERMANY', 'ITALY']),
        msg(2, 'ITALY', ['FRANCE']),
        msg(3, 'GERMANY', ['FRANCE']),
      ],
      'FRANCE',
      {},
    );
    expect(channels.map((c) => c.key)).toEqual([
      PUBLIC_CHANNEL,
      'FRANCE+GERMANY',
      'FRANCE+ITALY',
      'FRANCE+GERMANY+ITALY',
    ]);
    expect(channels[1].members).toEqual(['FRANCE', 'GERMANY']);
  });

  it('lists a thread that was just opened while it is still empty', () => {
    const keys = buildChannels([], 'FRANCE', {}, 'FRANCE+TURKEY').map(
      (c) => c.key,
    );
    expect(keys).toEqual([PUBLIC_CHANNEL, 'FRANCE+TURKEY']);
  });

  it("counts other players' messages past the read mark as unread, never the player's own", () => {
    const messages = [
      msg(1, 'GERMANY'),
      msg(2, 'FRANCE'),
      msg(3, 'GERMANY'),
      msg(4, 'GERMANY', ['FRANCE']),
    ];
    const [publicBox, thread] = buildChannels(messages, 'FRANCE', {
      [PUBLIC_CHANNEL]: 1,
    });
    expect(publicBox.unread).toBe(1);
    expect(thread.unread).toBe(1);
    expect(totalUnread(messages, 'FRANCE', { [PUBLIC_CHANNEL]: 1 })).toBe(2);
  });
});

describe('mergeMessages', () => {
  it('adds new messages in order and ignores ones already held', () => {
    const held = [msg(1, 'FRANCE'), msg(3, 'FRANCE')];
    const merged = mergeMessages(held, [msg(3, 'FRANCE'), msg(2, 'GERMANY')]);
    expect(merged.map((m) => m.seq)).toEqual([1, 2, 3]);
    expect(mergeMessages(held, [msg(1, 'FRANCE')])).toBe(held);
  });
});

describe('splitProvinceRefs', () => {
  const refs = (body: string) =>
    splitProvinceRefs(body, PROVINCES)
      .filter((p) => p.kind === 'province')
      .map((p) => (p.kind === 'province' ? p.province : ''));

  it('links codes in capitals and full names in any case', () => {
    expect(
      refs('Support me into BUR from Paris, then burgundy holds.'),
    ).toEqual(['BUR', 'PAR', 'BUR']);
  });

  it('leaves ordinary words alone', () => {
    expect(refs('This means war. A bur under the saddle; drink rum.')).toEqual(
      [],
    );
    expect(refs('BURN the SPAR')).toEqual([]);
  });

  it('prefers the longest name', () => {
    expect(refs('Sail to the North Atlantic Ocean, not the North Sea')).toEqual(
      ['NAO', 'NTH'],
    );
  });

  it('still links full names when the table shows abbreviations', () => {
    const abbreviated = withTerritoryNames(PROVINCES, 'abbreviated');
    const ids = splitProvinceRefs('Burgundy and the North Sea', abbreviated)
      .filter((p) => p.kind === 'province')
      .map((p) => (p.kind === 'province' ? p.province : ''));
    expect(ids).toEqual(['BUR', 'NTH']);
  });

  it('gives back the whole text, in order', () => {
    const body = 'A PAR - BUR (please)';
    const parts = splitProvinceRefs(body, PROVINCES);
    expect(parts.map((p) => p.text).join('')).toBe(body);
    expect(splitProvinceRefs(body, {})).toEqual([{ kind: 'text', text: body }]);
  });
});

describe('read marks', () => {
  it('are remembered per game and seat', () => {
    saveReadMarks('g1', 'FRANCE', { public: 4 });
    expect(loadReadMarks('g1', 'FRANCE')).toEqual({ public: 4 });
    expect(loadReadMarks('g1', 'GERMANY')).toEqual({});
    expect(loadReadMarks('g2', 'FRANCE')).toEqual({});
  });

  it('ignore anything that is not a count', () => {
    localStorage.setItem(
      'traitorous_press_read_v2:g1:FRANCE',
      JSON.stringify({ public: 'x', notes: -1, 'FRANCE+ITALY': 2 }),
    );
    expect(loadReadMarks('g1', 'FRANCE')).toEqual({ 'FRANCE+ITALY': 2 });
    localStorage.setItem('traitorous_press_read_v2:g1:FRANCE', 'not json');
    expect(loadReadMarks('g1', 'FRANCE')).toEqual({});
  });

  it('keep only the most recent games, every seat of an old game going together', () => {
    saveReadMarks('old', 'FRANCE', { public: 1 });
    for (let i = 0; i < MAX_READ_MARK_GAMES - 1; i++) {
      saveReadMarks(`g${i}`, 'FRANCE', { public: i });
    }
    expect(loadReadMarks('old', 'FRANCE')).toEqual({ public: 1 });
    // Using an old game again makes it recent, so the next new game pushes out another.
    saveReadMarks('old', 'GERMANY', { public: 2 });
    saveReadMarks('newest', 'FRANCE', { public: 3 });
    expect(loadReadMarks('g0', 'FRANCE')).toEqual({});
    expect(loadReadMarks('old', 'FRANCE')).toEqual({ public: 1 });
    expect(loadReadMarks('newest', 'FRANCE')).toEqual({ public: 3 });
    const kept = Object.keys(localStorage).filter((k) =>
      k.startsWith('traitorous_press_read_v2:'),
    );
    expect(new Set(kept.map((k) => k.split(':')[1])).size).toBe(
      MAX_READ_MARK_GAMES,
    );
  });

  it('drop marks saved before there was an index first, and leave other keys alone', () => {
    localStorage.setItem(
      'traitorous_press_read_v2:legacy:FRANCE',
      '{"public":1}',
    );
    localStorage.setItem('unrelated', 'keep');
    for (let i = 0; i < MAX_READ_MARK_GAMES; i++) {
      saveReadMarks(`g${i}`, 'FRANCE', { public: 1 });
    }
    expect(loadReadMarks('legacy', 'FRANCE')).toEqual({});
    expect(loadReadMarks('g0', 'FRANCE')).toEqual({ public: 1 });
    expect(localStorage.getItem('unrelated')).toBe('keep');
  });
});

describe('containsUrl', () => {
  it('detects URLs and domain links without flagging normal Diplomacy prose', () => {
    expect(containsUrl('https://example.com')).toBe(true);
    expect(containsUrl('Check http://evil.org/phish')).toBe(true);
    expect(containsUrl('Go to www.google.com')).toBe(true);
    expect(containsUrl('Join discord.gg/abc123')).toBe(true);
    expect(containsUrl('Visit example.com.')).toBe(true);
    expect(containsUrl('https://traitoro.us@evil.com/phish')).toBe(true);
    expect(containsUrl('https://nottraitoro.us/game/mp_123')).toBe(true);
    expect(containsUrl('http://example.com\\@traitoro.us')).toBe(true);
    expect(containsUrl('http://example.com\\.traitoro.us')).toBe(true);
    expect(containsUrl('example.com\\@traitoro.us')).toBe(true);
    expect(containsUrl('https://traitoro.us/game/mp_123')).toBe(false);
    expect(containsUrl('Check out www.traitoro.us/game/mp_123!')).toBe(false);
    expect(containsUrl('Join traitoro.us/game/mp_abc')).toBe(false);
    expect(containsUrl('Move to St. Petersburg.')).toBe(false);
    expect(containsUrl('Spring 1901. Let us ally.')).toBe(false);
    expect(containsUrl('U.S. player here.')).toBe(false);
  });
});

describe('splitTraitorousLinks', () => {
  it('extracts Traitorous game links and general traitoro.us links', () => {
    expect(
      splitTraitorousLinks(
        'Join https://traitoro.us/game/mp_abc123 or check traitoro.us/stats!',
      ),
    ).toEqual([
      { kind: 'text', text: 'Join ' },
      {
        kind: 'gameLink',
        text: 'https://traitoro.us/game/mp_abc123',
        gameId: 'mp_abc123',
        href: '/game/mp_abc123',
      },
      { kind: 'text', text: ' or check ' },
      {
        kind: 'link',
        text: 'traitoro.us/stats',
        href: 'https://traitoro.us/stats',
      },
      { kind: 'text', text: '!' },
    ]);
  });
});

describe('waiting room messages', () => {
  const seat = (name: string, joinedAt: string) => ({
    user_id: name,
    email: '',
    display_name: name,
    power: 'FRANCE' as Power,
    joined_at: joinedAt,
  });
  const early = msg(1, 'FRANCE', [], {
    waiting_room: true,
    seat_since: 't1',
  });

  it('names the author while they still hold the seat', () => {
    const participants = { FRANCE: seat('Ada', 't1') };
    expect(pressAuthor(early, 'GERMANY', participants)).toEqual({
      mine: false,
      playerName: 'Ada',
    });
    expect(pressAuthor(early, 'FRANCE', participants)).toEqual({
      mine: true,
    });
  });

  it('never credits a later holder of the seat with the message', () => {
    const participants = { FRANCE: seat('Bea', 't2') };
    expect(pressAuthor(early, 'FRANCE', participants)).toEqual({
      mine: false,
      playerName: 'former player',
    });
    expect(pressAuthor(early, 'GERMANY', {})).toEqual({
      mine: false,
      playerName: 'former player',
    });
  });

  it('names a message from the game by whoever holds the seat, as before', () => {
    const participants = { FRANCE: seat('Bea', 't2') };
    expect(pressAuthor(msg(2, 'FRANCE'), 'GERMANY', participants)).toEqual({
      mine: false,
      playerName: 'Bea',
    });
  });

  it('keeps the waiting room under one divider, apart from the turns', () => {
    const later = { ...early, id: 'x', season: 'Fall' };
    expect(sameDivider(early, later)).toBe(true);
    expect(sameDivider(early, msg(3, 'FRANCE'))).toBe(false);
    expect(sameDivider(msg(3, 'FRANCE'), msg(4, 'GERMANY'))).toBe(true);
  });
});

describe('waiting room messages of a drawn game', () => {
  const seat = (name: string, power: Power, joinedAt: string) => ({
    user_id: name,
    email: '',
    display_name: name,
    power,
    joined_at: joinedAt,
  });
  // Sent from the pool's first place (FRANCE); the draw then gave Ada Germany.
  const early = msg(1, 'FRANCE', [], {
    waiting_room: true,
    seat_since: 't1',
  });
  const drawn = {
    FRANCE: seat('Bea', 'FRANCE', 't2'),
    GERMANY: seat('Ada', 'GERMANY', 't1'),
  };

  it('names the author by their sign-up, whatever seat they hold now, without a country', () => {
    expect(pressAuthor(early, 'FRANCE', drawn, true)).toEqual({
      mine: false,
      playerName: 'Ada',
      nameOnly: true,
    });
    expect(pressAuthor(early, 'GERMANY', drawn, true)).toEqual({
      mine: true,
      playerName: undefined,
      nameOnly: true,
    });
  });

  it('calls an author who left the pool a former player', () => {
    expect(
      pressAuthor(early, 'FRANCE', { FRANCE: drawn.FRANCE }, true),
    ).toEqual({ mine: false, playerName: 'former player', nameOnly: true });
  });

  it('names a message from the game by its seat, as in any game', () => {
    expect(pressAuthor(msg(2, 'FRANCE'), 'GERMANY', drawn, true)).toEqual({
      mine: false,
      playerName: 'Bea',
    });
  });
});

describe('seat takeover and replacement player attribution', () => {
  const seat = (name: string, power: Power, joinedAt: string) => ({
    user_id: name,
    email: '',
    display_name: name,
    power,
    joined_at: joinedAt,
  });

  it('credits in-game messages to the current holder only when seat_since matches', () => {
    const participants = {
      FRANCE: seat('Carol', 'FRANCE', '2026-12-01T12:00:00+00:00'),
    };
    const oldSigned = msg(1, 'FRANCE', ['GERMANY'], {
      seat_since: '2026-11-01T00:00:00+00:00',
    });
    const oldAnon = msg(2, 'FRANCE', ['GERMANY'], {
      anonymous: true,
      seat_since: '2026-11-01T00:00:00+00:00',
    });
    const legacyOld = msg(3, 'FRANCE', [], {
      sent_at: '2026-11-15T00:00:00+00:00',
    });
    const newMsg = msg(4, 'FRANCE', ['GERMANY'], {
      sent_at: '2026-12-01T12:05:00+00:00',
      seat_since: '2026-12-01T12:00:00+00:00',
    });

    expect(pressAuthor(oldSigned, 'FRANCE', participants)).toEqual({
      mine: false,
      playerName: 'former player',
    });
    expect(pressAuthor(oldSigned, 'GERMANY', participants)).toEqual({
      mine: false,
      playerName: 'former player',
    });
    expect(pressAuthor(oldAnon, 'FRANCE', participants)).toEqual({
      mine: false,
      playerName: 'former player',
    });
    expect(pressAuthor(legacyOld, 'FRANCE', participants)).toEqual({
      mine: false,
      playerName: 'former player',
    });
    expect(pressAuthor(oldSigned, 'GERMANY', {})).toEqual({
      mine: false,
      playerName: 'former player',
    });

    expect(pressAuthor(newMsg, 'FRANCE', participants)).toEqual({
      mine: true,
    });
    expect(pressAuthor(newMsg, 'GERMANY', participants)).toEqual({
      mine: false,
      playerName: 'Carol',
    });
  });

  it('counts inherited messages from the former holder as unread for the replacement', () => {
    const joinedAt = '2026-12-01T12:00:00+00:00';
    const messages = [
      msg(1, 'FRANCE', [], { seat_since: '2026-11-01T00:00:00+00:00' }),
      msg(2, 'FRANCE', ['GERMANY'], {
        anonymous: true,
        seat_since: '2026-11-01T00:00:00+00:00',
      }),
      msg(3, 'GERMANY', ['FRANCE'], {
        seat_since: '2026-11-01T00:00:00+00:00',
      }),
      msg(4, 'FRANCE', ['GERMANY'], { seat_since: joinedAt }),
    ];
    const channels = buildChannels(messages, 'FRANCE', {}, undefined, joinedAt);
    const publicBox = channels.find((c) => c.key === PUBLIC_CHANNEL);
    const thread = channels.find((c) => c.key === 'FRANCE+GERMANY');
    expect(publicBox?.unread).toBe(1);
    expect(thread?.unread).toBe(2);
    expect(totalUnread(messages, 'FRANCE', {}, joinedAt)).toBe(3);
  });
});
