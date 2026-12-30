import { Swords } from 'lucide-react';
import type React from 'react';
import { useRef } from 'react';
import { showsAbbreviations } from '../../../data/provinceAbbreviations';
import { useGameLinkName } from '../../../lib/gameLinkCache';
import type { ProvinceInfo } from '../../../types/diplomacy';
import {
  splitProvinceRefs,
  splitTraitorousLinks,
} from '../../../utils/pressHelpers';
import { provinceName } from '../../../utils/turnFormat';
import styles from '../PressSection.module.css';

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

export interface PressBodyProps {
  body: string;
  provinces: Record<string, ProvinceInfo>;
  onHighlightProvinces: (ids: string[]) => void;
  onProvincePicked?: () => void;
}

/** A message's text, with each province and Traitorous game URL linked. */
export const PressBody: React.FC<PressBodyProps> = ({
  body,
  provinces,
  onHighlightProvinces,
  onProvincePicked,
}) => {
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
