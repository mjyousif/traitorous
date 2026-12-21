import { stripCssComments } from '../test/ratchet';

/*
 * What the theme ratchets (themeRatchets.test.ts) count. Each is a spot a theme can't fully
 * reach; a file may lose them, never gain them.
 */

/** `var(--legacy-*)`: a one-off colour from theme-bridge.css. Move the look onto a shared
 * component's tokens or a semantic palette token instead. */
export const countLegacyColours = (css: string) =>
  (stripCssComments(css).match(/var\(--legacy-/g) ?? []).length;

// Properties that only place or size a button. Anything else restyles it.
const LAYOUT_PROPERTY =
  /^(margin|flex|width|height|min-|max-|gap|align|justify|order|grid|position|inset|top|left|right|bottom|display|z-index|place-|overflow|white-space|text-overflow|box-sizing|aspect-ratio|cursor|transition|pointer-events|visibility|--)/;

/** Rules whose selector names `button.<class>` and set a property other than layout: a
 * component re-skinning a button, where a variant, size or token of the primitive belongs. */
export const countButtonRestyles = (css: string) =>
  Array.from(
    stripCssComments(css).matchAll(/([^{}]+)\{([^{}]*)\}/g),
    ([, selector, body]) =>
      /\bbutton\.[\w-]+/.test(selector) &&
      body
        .split(';')
        .map((decl) => decl.split(':')[0].trim())
        .some((prop) => prop && !LAYOUT_PROPERTY.test(prop)),
  ).filter(Boolean).length;

/** A literal `min-height: 40px` / `44px` touch height. The phone tap size is one token,
 * `--touch-target`, owned by the primitives. */
export const countTouchLiterals = (css: string) =>
  (stripCssComments(css).match(/min-height:\s*(?:40|44)px/g) ?? []).length;
