import {
  Clock,
  Hammer,
  Pause,
  Play,
  ShieldCheck,
  SportShoe,
  Swords,
  Trophy,
  Wrench,
} from 'lucide-react';
import type React from 'react';
import type {
  GameParticipant,
  Power,
  PressEventKind,
  PressMessage,
} from '../../../types/diplomacy';
import { formatPowerList, powerShortName } from '../../../utils/powerHelpers';
import { PowerFlag } from '../../ui/PowerFlag';
import {
  PressCard,
  PressCardRow,
  type PressCardTone,
  pressCardStyles,
} from './PressCard';
import type { PastTurnOpener } from './PressSuggestionCard';

export interface PressAdminContext {
  /** True when the current viewer is the match host/creator and can open turn controls. */
  isHost: boolean;
  /** Opens the Admin Turn & Clock sidebar (`TurnControlTab`). */
  onOpenTurnControls: () => void;
}

export interface PressEventCardProps {
  message: PressMessage;
  timeLabel: string;
  participants?: Record<string, GameParticipant>;
  admin?: PressAdminContext;
  pastTurns?: PastTurnOpener;
  onAction?: () => void;
}

type EventTone = Exclude<PressCardTone, 'suggestion'>;

function stringField(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0
    ? value.trim()
    : null;
}

function stringPower(value: unknown): Power | null {
  return typeof value === 'string' && value.length > 0
    ? (value as Power)
    : null;
}

function powerList(value: unknown): Power[] {
  if (!Array.isArray(value)) return [];
  return value.filter((p): p is Power => typeof p === 'string' && p.length > 0);
}

const SEAT_EVENT_META: Partial<
  Record<
    PressEventKind,
    {
      tone: EventTone;
      withCountry: (username: string, country: string) => string;
      withoutCountry: (username: string) => string;
    }
  >
> = {
  seat_joined: {
    tone: 'join',
    withCountry: (u, c) => `${u} joined as ${c}.`,
    withoutCountry: (u) => `${u} joined.`,
  },
  seat_claimed_from_cd: {
    tone: 'join',
    withCountry: (u, c) => `${u} claimed ${c} from Civil Disorder.`,
    withoutCountry: (u) => `${u} claimed a seat from Civil Disorder.`,
  },
  seat_released: {
    tone: 'neutral',
    withCountry: (u, c) => `${u} released ${c}.`,
    withoutCountry: (u) => `${u} released their seat.`,
  },
  player_surrendered: {
    tone: 'warn',
    withCountry: (u, c) => `${u} surrendered as ${c}.`,
    withoutCountry: (u) => `${u} surrendered.`,
  },
};

const MODERATION_EVENT_META: Partial<
  Record<
    PressEventKind,
    { tone: EventTone; verb: string; icon: React.ReactNode }
  >
> = {
  player_kicked: {
    tone: 'warn',
    verb: 'kicked',
    icon: <SportShoe size={13} aria-hidden="true" />,
  },
  player_banned: {
    tone: 'warn',
    verb: 'banned',
    icon: <Hammer size={13} aria-hidden="true" />,
  },
  player_unbanned: {
    tone: 'info',
    verb: 'unbanned',
    icon: <ShieldCheck size={13} aria-hidden="true" />,
  },
};

function compactDurations(text: string): string {
  return text
    .replace(/\b(\d+)\s+min\b/gi, '$1m')
    .replace(/\b(\d+)\s+h(?:r|ours?)?\b/gi, '$1h')
    .replace(/\b(\d+)\s+d(?:ays?)?\b/gi, '$1d')
    .replace(/\b(\d+)\s+s(?:ec|econds?)?\b/gi, '$1s');
}

function formatBulletItem(raw: string): React.ReactNode {
  const clean = compactDurations(
    raw
      .trim()
      .replace(/\.+$/, '')
      .replace(/^with\s+/i, ''),
  );
  const labeled =
    clean.match(/^votes offer\s+(.+)$/i)?.[1] !== undefined
      ? {
          label: 'Vote options',
          value: clean
            .replace(/^votes offer\s+/i, '')
            .replace(/\s+or\s+pause$/i, ', Pause'),
        }
      : /^a vote lasts\s+/i.test(clean)
        ? {
            label: 'Vote duration',
            value: clean.replace(/^a vote lasts\s+/i, ''),
          }
        : /^orders run\s+/i.test(clean)
          ? { label: 'Orders', value: clean.replace(/^orders run\s+/i, '') }
          : /^retreats(?:\s+run)?\s+/i.test(clean)
            ? {
                label: 'Retreats',
                value: clean.replace(/^retreats(?:\s+run)?\s+/i, ''),
              }
            : /^builds(?:\s+run)?\s+/i.test(clean)
              ? {
                  label: 'Builds',
                  value: clean.replace(/^builds(?:\s+run)?\s+/i, ''),
                }
              : /^no vote between turns$/i.test(clean)
                ? { label: 'Turn voting', value: 'Off' }
                : null;
  if (labeled) {
    return (
      <>
        <strong>{labeled.label}:</strong> {labeled.value}
      </>
    );
  }
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

function formatAdminBullets(
  heading: string,
  detail: string,
  trailingNote: string | null,
): React.ReactNode {
  const rawItems = detail
    .split(/,\s+(?=[a-zA-Z])|\s+and\s+/i)
    .map((part) => part.trim())
    .filter(Boolean);
  if (rawItems.length < 2) {
    return `${heading}: ${detail}${trailingNote ? ` ${trailingNote}` : ''}`;
  }
  const note = trailingNote
    ? trailingNote.replace(
        /^They apply from the next vote or phase\.?$/i,
        'These settings apply next vote or phase.',
      )
    : null;
  return (
    <>
      <span>{heading}:</span>
      <ul className={pressCardStyles.cardBullets}>
        {rawItems.map((item) => (
          <li key={item}>{formatBulletItem(item)}</li>
        ))}
      </ul>
      {note && <p style={{ margin: '3px 0 0' }}>{note}</p>}
    </>
  );
}

function formatAdminAction(
  action: string | null,
  body: string,
): React.ReactNode {
  if (action === 'board_edit') {
    return 'Administrator edited the board.';
  }
  if (!body.trim()) {
    return 'Administrator updated the match.';
  }
  let text = body.trim().replace(/\.+$/, '');
  text = text
    .replace(/^Adjusted game clock to (.+?) Phase$/i, 'set turn to $1')
    .replace(/^Rolled back turn to (.+?) Phase$/i, 'rolled back to $1')
    .replace(/^Force-resolved (.+?) Phase$/i, 'force-resolved $1')
    .replace(/^Set the turn clock to /i, 'set clock to ')
    .replace(/^Added (.+?) to the turn clock$/i, 'added $1 to the clock')
    .replace(/^Took (.+?) off the turn clock$/i, 'took $1 off the clock')
    .replace(/^Turned the turn clock off.*$/i, 'turned the clock off')
    .replace(/^Paused the turn clock$/i, 'paused the clock')
    .replace(/^Resumed the turn clock.*$/i, 'resumed the clock')
    .replace(/\s+by administrator$/i, '');

  const normalized = /^administrator\b/i.test(text)
    ? text
    : `Administrator ${text.charAt(0).toLowerCase()}${text.slice(1)}`;

  const colonIdx = normalized.indexOf(':');
  if (colonIdx !== -1) {
    const heading = normalized.slice(0, colonIdx).trim();
    const rest = normalized.slice(colonIdx + 1).trim();
    const [detail, ...noteParts] = rest.split(/\.\s+/);
    const trailingNote =
      noteParts.length > 0 ? `${noteParts.join('. ')}.` : null;
    return formatAdminBullets(heading, detail, trailingNote);
  }
  return `${normalized}.`;
}

function resolveUsername(
  message: PressMessage,
  power: Power | null,
  participants?: Record<string, GameParticipant>,
): string {
  const data = message.event_data ?? {};
  const fromEvent = stringField(data.username);
  if (fromEvent) return fromEvent;
  if (power && participants?.[power]?.display_name) {
    return participants[power].display_name;
  }
  return 'A player';
}

function eventPresentation(
  kind: PressEventKind,
  message: PressMessage,
  participants?: Record<string, GameParticipant>,
): {
  tone: EventTone;
  icon: React.ReactNode;
  powerBadge: Power | null;
  summary: React.ReactNode;
} {
  const data = message.event_data ?? {};
  const power = stringPower(data.power) ?? message.sender;
  const powers = powerList(data.powers);
  const country = power ? powerShortName(power) : null;
  const username = resolveUsername(message, power, participants);

  const seatMeta = SEAT_EVENT_META[kind];
  if (seatMeta) {
    return {
      tone: seatMeta.tone,
      icon: null,
      powerBadge: power,
      summary: country
        ? seatMeta.withCountry(username, country)
        : seatMeta.withoutCountry(username),
    };
  }
  const modMeta = MODERATION_EVENT_META[kind];
  if (modMeta) {
    return {
      tone: modMeta.tone,
      icon: modMeta.icon,
      powerBadge: null,
      summary: `Administrator ${modMeta.verb} ${username}.`,
    };
  }

  switch (kind) {
    case 'match_started':
      return {
        tone: 'info',
        icon: <Swords size={13} aria-hidden="true" />,
        powerBadge: null,
        summary: 'Match started.',
      };
    case 'admin_action': {
      const action = stringField(data.action);
      return {
        tone: 'admin',
        icon: <Wrench size={13} aria-hidden="true" />,
        powerBadge: null,
        summary: formatAdminAction(action, message.body),
      };
    }
    case 'game_over': {
      const winner = stringPower(data.winner);
      const isDraw = Boolean(data.draw);
      return {
        tone: 'info',
        icon: winner ? null : <Trophy size={13} aria-hidden="true" />,
        powerBadge: winner,
        summary: winner
          ? `${powerShortName(winner)} won.`
          : isDraw && powers.length > 0
            ? `${formatPowerList(powers, undefined, '&')} have agreed to a draw.`
            : 'Game over.',
      };
    }
    case 'clock_paused':
      return {
        tone: 'admin',
        icon: <Pause size={13} aria-hidden="true" />,
        powerBadge: null,
        summary: data.by_host
          ? 'Administrator paused the clock.'
          : 'Clock paused.',
      };
    case 'clock_resumed':
      return {
        tone: data.by_host ? 'admin' : 'info',
        icon: <Play size={13} aria-hidden="true" />,
        powerBadge: null,
        summary: data.by_host
          ? 'Administrator resumed the clock.'
          : 'Clock resumed.',
      };
    case 'clock_extended':
      return {
        tone: 'info',
        icon: <Clock size={13} aria-hidden="true" />,
        powerBadge: null,
        summary: 'Clock extended.',
      };
    default:
      return {
        tone: 'neutral',
        icon: null,
        powerBadge: null,
        summary: message.body,
      };
  }
}

export const PressEventCard: React.FC<PressEventCardProps> = ({
  message,
  timeLabel,
  participants,
  pastTurns,
  onAction,
}) => {
  const kind = message.event_kind;
  if (!kind) return null;
  const info = eventPresentation(kind, message, participants);
  const canViewAdminTurn = Boolean(
    kind === 'admin_action' &&
      message.event_data?.action === 'board_edit' &&
      pastTurns?.hasAdmin?.(message) &&
      pastTurns.showAdmin,
  );
  const handleClick = canViewAdminTurn
    ? () => {
        pastTurns?.showAdmin?.(message);
        onAction?.();
      }
    : undefined;
  const isActive = Boolean(
    canViewAdminTurn && pastTurns?.isAdminOpen?.(message),
  );

  return (
    <PressCard
      placement="feed"
      tone={info.tone}
      testId="press-event-card"
      surface="telegram"
      eventKind={kind}
      active={isActive}
      title={canViewAdminTurn ? 'View Admin Edit turn' : undefined}
      onClick={handleClick}
    >
      <PressCardRow
        leading={
          info.powerBadge ? (
            <PowerFlag
              power={info.powerBadge}
              width={17}
              height={12}
              aria-hidden="true"
            />
          ) : (
            <span className={pressCardStyles.cardIcon}>{info.icon}</span>
          )
        }
        summary={info.summary}
        sentAt={message.sent_at}
        timeLabel={timeLabel}
      />
    </PressCard>
  );
};
