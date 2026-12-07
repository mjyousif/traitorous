import type React from 'react';

interface BrandMarkProps {
  /** Width and height of the mark, in pixels. */
  size?: number;
  className?: string;
}

/**
 * The 1900s field-gun logo (black iron on wooden wheels). It is the same
 * file as the browser tab icon, `public/favicon.svg`, so the top bar, the
 * tab, the home-screen icon and the link preview all show one drawing.
 */
export const BrandMark: React.FC<BrandMarkProps> = ({
  size = 30,
  className,
}) => (
  <img
    src="/favicon.svg"
    width={size}
    height={size}
    className={className}
    alt=""
    aria-hidden="true"
    draggable={false}
  />
);
