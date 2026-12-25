import type {
  BorderInk,
  HighlightInk,
  HighlightsDef,
} from '../../../types/mapLook';

/** Every ink a lit province can be drawn in, with nothing left to fall back on. */
export interface HighlightInks {
  move: HighlightInk;
  moveSea: HighlightInk;
  convoy: HighlightInk;
  farConvoy: BorderInk;
  seaHover: string;
  seaHoverOpacity: number;
}

const GREEN = {
  color: '#4ade80',
  hoverColor: '#22c55e',
  line: '#15803d',
  lineWidth: 3.5,
};

/** The standard inks: green for a move, blue for a convoy, white under the pointer at sea. */
export const STANDARD_HIGHLIGHTS: HighlightInks = {
  move: { ...GREEN, opacity: 0.32, hoverOpacity: 0.55 },
  moveSea: { ...GREEN, opacity: 0.25, hoverOpacity: 0.42 },
  convoy: {
    color: '#38bdf8',
    opacity: 0.34,
    hoverColor: '#0ea5e9',
    hoverOpacity: 0.54,
    line: '#0284c7',
    lineWidth: 3.5,
  },
  // Thicker than the others, so an outline with no tint still reads.
  farConvoy: { color: '#0284c7', width: 5.5 },
  seaHover: '#ffffff',
  seaHoverOpacity: 0.22,
};

/** The look's inks (`theme.highlights`) over the standard ones. */
export function highlightInks(
  look: HighlightsDef | null | undefined,
): HighlightInks {
  if (!look) return STANDARD_HIGHLIGHTS;
  const standard = STANDARD_HIGHLIGHTS;
  return {
    move: look.move ?? standard.move,
    moveSea: look.moveSea ?? standard.moveSea,
    convoy: look.convoy ?? standard.convoy,
    farConvoy: look.farConvoy ?? standard.farConvoy,
    seaHover: look.seaHover ?? standard.seaHover,
    seaHoverOpacity: look.seaHoverOpacity ?? standard.seaHoverOpacity,
  };
}

/** A lit province's tint: `ink` at rest, or under the pointer. */
export function litFill(ink: HighlightInk, hovered: boolean) {
  return hovered
    ? { fill: ink.hoverColor ?? ink.color, fillOpacity: ink.hoverOpacity }
    : { fill: ink.color, fillOpacity: ink.opacity };
}
