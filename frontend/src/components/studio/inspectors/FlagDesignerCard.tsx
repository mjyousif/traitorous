import { Crown, Shield, Star } from 'lucide-react';
import { useRef, useState } from 'react';
import type {
  FlagDesign,
  FlagEmblem,
  FlagPattern,
} from '../../../types/mapPack';
import fieldStyles from '../../ui/FormField.module.css';
import {
  IconSelectDropdown,
  type IconSelectOption,
} from '../../ui/IconSelectDropdown';
import styles from './StudioInspector.module.css';

export interface FlagDesignerCardProps {
  /** The nation's applied design, if it has one. */
  applied?: FlagDesign | null;
  primaryColor: string;
  onApply: (design: FlagDesign) => void;
  /** Optional live change callback (e.g. inside the New Nation card). */
  onChange?: (design: FlagDesign) => void;
}

type ColorSlot =
  | 'primaryColor'
  | 'secondaryColor'
  | 'tertiaryColor'
  | 'emblemColor';

const PATTERN_OPTIONS: IconSelectOption<FlagPattern>[] = [
  { value: 'vertical-tricolor', label: 'Vertical Tricolor' },
  { value: 'horizontal-tricolor', label: 'Horizontal Tricolor' },
  { value: 'bicolor-horizontal', label: 'Bicolor' },
  { value: 'nordic-cross', label: 'Nordic Cross' },
  { value: 'saltire', label: 'Saltire' },
  { value: 'canton', label: 'Canton' },
];

const EMBLEM_OPTIONS: IconSelectOption<FlagEmblem>[] = [
  { value: 'none', label: 'None' },
  { value: 'star', label: 'Star', icon: <Star size={14} aria-hidden="true" /> },
  {
    value: 'crown',
    label: 'Crown',
    icon: <Crown size={14} aria-hidden="true" />,
  },
  {
    value: 'shield',
    label: 'Shield',
    icon: <Shield size={14} aria-hidden="true" />,
  },
];

export function FlagDesignerCard({
  applied,
  primaryColor,
  onApply,
  onChange,
}: FlagDesignerCardProps) {
  const [design, setDesign] = useState<FlagDesign>(
    applied ?? {
      pattern: 'vertical-tricolor',
      primaryColor,
      secondaryColor: '#f8fafc',
      tertiaryColor: '#1e293b',
      emblem: 'star',
      emblemColor: '#fbbf24',
    },
  );
  const [selectedSlot, setSelectedSlot] = useState<ColorSlot | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRefs = useRef<Record<ColorSlot, HTMLInputElement | null>>({
    primaryColor: null,
    secondaryColor: null,
    tertiaryColor: null,
    emblemColor: null,
  });

  const change = (patch: Partial<FlagDesign>) =>
    setDesign((prev) => {
      const next = { ...prev, ...patch };
      if (onChange) {
        onChange(next);
      } else {
        onApply(next);
      }
      return next;
    });

  const pickColor = (slot: ColorSlot, anchorEl?: Element | null, clientX?: number, clientY?: number) => {
    const input = inputRefs.current[slot];
    const container = containerRef.current;
    if (!input) return;
    if (container) {
      const cRect = container.getBoundingClientRect();
      if (typeof clientX === 'number' && typeof clientY === 'number') {
        input.style.left = `${clientX - cRect.left}px`;
        input.style.top = `${clientY - cRect.top}px`;
      } else if (anchorEl) {
        const aRect = anchorEl.getBoundingClientRect();
        input.style.left = `${aRect.left + aRect.width / 2 - cRect.left}px`;
        input.style.top = `${aRect.top + aRect.height / 2 - cRect.top}px`;
      }
    }
    setSelectedSlot(slot);
    input.click();
  };

  const outlineProps = (slot: ColorSlot) =>
    selectedSlot === slot
      ? {
          stroke: '#fbbf24',
          strokeWidth: 1.5,
          strokeLinejoin: 'round' as const,
          style: { cursor: 'pointer' as const, paintOrder: 'stroke' as const },
        }
      : {
          style: { cursor: 'pointer' as const },
        };

  const clickable = (slot: ColorSlot, label: string) => ({
    ...outlineProps(slot),
    role: 'button' as const,
    tabIndex: 0,
    'aria-label': `Change ${label} color`,
    onClick: (e: React.MouseEvent<SVGElement>) =>
      pickColor(slot, e.currentTarget, e.clientX, e.clientY),
    onKeyDown: (e: React.KeyboardEvent<SVGElement>) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        pickColor(slot, e.currentTarget);
      }
    },
  });

  const {
    pattern,
    primaryColor: c1,
    secondaryColor: c2,
    tertiaryColor: c3,
    emblem,
    emblemColor,
  } = design;

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '14px',
        paddingTop: '4px',
      }}
    >
      <h4 className={styles.edgesSubhead}>Flag</h4>

      <div
        ref={containerRef}
        style={{
          width: '100%',
          maxWidth: '210px',
          margin: '0 auto',
          aspectRatio: '3 / 2',
          borderRadius: 'var(--radius-sm)',
          overflow: 'hidden',
          border: '1px solid var(--border-slate)',
          position: 'relative',
        }}
        title="Click any color or emblem on the flag to change it"
      >
        <svg
          viewBox="0 0 60 40"
          style={{ width: '100%', height: '100%', display: 'block' }}
        >
          {pattern === 'vertical-tricolor' && (
            <>
              <rect
                width="20"
                height="40"
                fill={c1}
                {...clickable('primaryColor', 'primary')}
              />
              <rect
                x="20"
                width="20"
                height="40"
                fill={c2}
                {...clickable('secondaryColor', 'secondary')}
              />
              <rect
                x="40"
                width="20"
                height="40"
                fill={c3}
                {...clickable('tertiaryColor', 'tertiary')}
              />
            </>
          )}
          {pattern === 'horizontal-tricolor' && (
            <>
              <rect
                width="60"
                height="13.4"
                fill={c1}
                {...clickable('primaryColor', 'primary')}
              />
              <rect
                y="13.3"
                width="60"
                height="13.4"
                fill={c2}
                {...clickable('secondaryColor', 'secondary')}
              />
              <rect
                y="26.6"
                width="60"
                height="13.4"
                fill={c3}
                {...clickable('tertiaryColor', 'tertiary')}
              />
            </>
          )}
          {pattern === 'bicolor-horizontal' && (
            <>
              <rect
                width="60"
                height="20"
                fill={c1}
                {...clickable('primaryColor', 'primary')}
              />
              <rect
                y="20"
                width="60"
                height="20"
                fill={c2}
                {...clickable('secondaryColor', 'secondary')}
              />
            </>
          )}
          {pattern === 'nordic-cross' && (
            <>
              <rect
                width="60"
                height="40"
                fill={c1}
                {...clickable('primaryColor', 'primary')}
              />
              <rect
                x="18"
                width="10"
                height="40"
                fill={c2}
                {...clickable('secondaryColor', 'secondary')}
              />
              <rect
                y="15"
                width="60"
                height="10"
                fill={c2}
                {...clickable('secondaryColor', 'secondary')}
              />
              <rect
                x="20"
                width="6"
                height="40"
                fill={c3}
                {...clickable('tertiaryColor', 'tertiary')}
              />
              <rect
                y="17"
                width="60"
                height="6"
                fill={c3}
                {...clickable('tertiaryColor', 'tertiary')}
              />
            </>
          )}
          {pattern === 'saltire' && (
            <>
              <rect
                width="60"
                height="40"
                fill={c1}
                {...clickable('primaryColor', 'primary')}
              />
              <path
                d="M0,0 L60,40 M60,0 L0,40"
                stroke={c2}
                strokeWidth="8"
                {...clickable('secondaryColor', 'secondary')}
              />
              <path
                d="M0,0 L60,40 M60,0 L0,40"
                stroke={c3}
                strokeWidth="4"
                {...clickable('tertiaryColor', 'tertiary')}
              />
            </>
          )}
          {pattern === 'canton' && (
            <>
              <rect
                width="60"
                height="40"
                fill={c1}
                {...clickable('primaryColor', 'primary')}
              />
              <rect
                y="10"
                width="60"
                height="10"
                fill={c2}
                {...clickable('secondaryColor', 'secondary')}
              />
              <rect
                y="30"
                width="60"
                height="10"
                fill={c2}
                {...clickable('secondaryColor', 'secondary')}
              />
              <rect
                width="26"
                height="20"
                fill={c3}
                {...clickable('tertiaryColor', 'tertiary')}
              />
            </>
          )}

          {emblem === 'star' && (
            <polygon
              points="30,11 32.4,17.8 39.5,17.8 33.8,22 36,28.8 30,24.6 24,28.8 26.2,22 20.5,17.8 27.6,17.8"
              fill={emblemColor}
              {...clickable('emblemColor', 'emblem')}
            />
          )}
          {emblem === 'crown' && (
            <path
              d="M21,26 L21,17 L25,21 L30,14 L35,21 L39,17 L39,26 Z"
              fill={emblemColor}
              {...clickable('emblemColor', 'emblem')}
            />
          )}
          {emblem === 'shield' && (
            <path
              d="M23,12 L37,12 L37,22 C37,27 30,30 30,30 C30,30 23,27 23,22 Z"
              fill={emblemColor}
              {...clickable('emblemColor', 'emblem')}
            />
          )}
        </svg>

        {(
          [
            ['primaryColor', c1],
            ['secondaryColor', c2],
            ['tertiaryColor', c3],
            ['emblemColor', emblemColor],
          ] as [ColorSlot, string][]
        ).map(([slot, val]) => (
          <input
            key={slot}
            ref={(el) => {
              inputRefs.current[slot] = el;
            }}
            type="color"
            tabIndex={-1}
            aria-hidden="true"
            value={val}
            onBlur={() => setSelectedSlot((cur) => (cur === slot ? null : cur))}
            onChange={(e) => change({ [slot]: e.target.value })}
            style={{
              position: 'absolute',
              width: 0,
              height: 0,
              opacity: 0,
              pointerEvents: 'none',
            }}
          />
        ))}
      </div>

      <p
        className={styles.mutedHint}
        style={{ textAlign: 'center', margin: '-4px 0 2px' }}
      >
        Click individual parts of the flag to change their colors.
      </p>

      <div className={styles.row2}>
        <div className={fieldStyles.field}>
          <label>Pattern</label>
          <IconSelectDropdown<FlagPattern>
            value={design.pattern}
            ariaLabel="Flag pattern"
            options={PATTERN_OPTIONS}
            onChange={(val) => {
              if (val) change({ pattern: val });
            }}
          />
        </div>
        <div className={fieldStyles.field}>
          <label>Emblem</label>
          <IconSelectDropdown<FlagEmblem>
            value={design.emblem}
            ariaLabel="Flag emblem"
            options={EMBLEM_OPTIONS}
            onChange={(val) => {
              if (val) change({ emblem: val });
            }}
          />
        </div>
      </div>
    </div>
  );
}
