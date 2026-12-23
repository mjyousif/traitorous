import type { SVGProps } from 'react';
import { cleanSvg } from '../../map/cleanSvg';

export interface InlineSvgProps
  extends Omit<SVGProps<SVGGElement>, 'children' | 'dangerouslySetInnerHTML'> {
  markup: string;
}

/** Draws a map's own SVG markup inside a `<g>`. Every inline SVG string goes through here. */
export function InlineSvg({ markup, ...props }: InlineSvgProps) {
  return (
    <g {...props} dangerouslySetInnerHTML={{ __html: cleanSvg(markup) }} />
  );
}
