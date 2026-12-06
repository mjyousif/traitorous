import type React from 'react';

interface BrandMarkProps {
  /** Width and height of the SVG mark, in pixels. */
  size?: number;
  className?: string;
}

/**
 * Original 1900s field-gun silhouette mark (Option 3: Elevated Crest)
 * used in the top-bar BrandEmblem and generated favicon/social assets.
 */
export const BrandMark: React.FC<BrandMarkProps> = ({
  size = 22,
  className,
}) => (
  <svg
    viewBox="0 0 64 64"
    width={size}
    height={size}
    className={className}
    aria-hidden="true"
  >
    <circle
      cx="27"
      cy="41"
      r="14"
      fill="none"
      stroke="currentColor"
      strokeWidth="4"
    />
    <circle cx="27" cy="41" r="3.5" fill="currentColor" />
    <path
      d="M27 27v28M13 41h28M17.1 31.1l19.8 19.8M36.9 31.1L17.1 50.9"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
    />
    <path d="M18 41L5 52.5V55h6l11-9.5z" fill="currentColor" />
    <path d="M31.5 16.5l5 1-2.5 22h-4.5z" fill="currentColor" />
    <path d="M20.5 29.5L57 15.5l2 5.2L22.5 34.5z" fill="currentColor" />
    <path d="M34 30.5l17-6.5 1.2 3-17 6.5z" fill="currentColor" />
  </svg>
);
