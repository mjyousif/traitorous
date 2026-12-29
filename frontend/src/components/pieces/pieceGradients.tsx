import { useId } from 'react';

/**
 * The gradients the themes' pieces are painted with. Each piece defines its own, under an id
 * of its own (`usePieceGradientId`), rather than sharing one set in the map's `<defs>`: icons
 * in the order panel are separate SVGs, and a gradient another SVG defines stops drawing
 * when that SVG is hidden. Gradients cost nothing while zooming, unlike filters.
 */

/** An id prefix for one piece's gradients, safe inside `url(#…)`. */
export function usePieceGradientId(): string {
  return `pg${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
}

/** The light on a wooden block's face, from the upper left. */
export function BlockLightGradient({ id }: { id: string }) {
  return (
    <linearGradient id={id} x1="0" y1="0" x2="0.55" y2="1">
      <stop offset="0" stopColor="#ffffff" stopOpacity="0.3" />
      <stop offset="0.35" stopColor="#ffffff" stopOpacity="0.06" />
      <stop offset="1" stopColor="#000000" stopOpacity="0.2" />
    </linearGradient>
  );
}

/** A block's side, darker toward the map it stands on. */
export function BlockSideGradient({
  id,
  from,
  to,
}: {
  id: string;
  from: string;
  to: string;
}) {
  return (
    <linearGradient id={id} x1="0" y1="0.75" x2="0" y2="1">
      <stop offset="0" stopColor={from} />
      <stop offset="1" stopColor={to} />
    </linearGradient>
  );
}

/** The brass band around a player's own blocks. */
export function BrassGradient({ id }: { id: string }) {
  return (
    <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stopColor="#ffeaa6" />
      <stop offset="0.45" stopColor="#dcac3c" />
      <stop offset="1" stopColor="#966619" />
    </linearGradient>
  );
}

/** A soap bubble's rainbow film, running corner to corner. */
export function FilmGradient({ id }: { id: string }) {
  return (
    <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stopColor="#7ff6ff" />
      <stop offset="0.3" stopColor="#d59cff" />
      <stop offset="0.55" stopColor="#fff3a0" />
      <stop offset="0.8" stopColor="#8affc8" />
      <stop offset="1" stopColor="#7fd8ff" />
    </linearGradient>
  );
}

/** A bubble's glass: clear in the middle, thickening to a pale rim. */
export function GlassGradient({ id }: { id: string }) {
  return (
    <radialGradient id={id} cx="0.5" cy="0.5" r="0.5">
      <stop offset="0.7" stopColor="#ffffff" stopOpacity="0.08" />
      <stop offset="1" stopColor="#e6fbff" stopOpacity="0.55" />
    </radialGradient>
  );
}
