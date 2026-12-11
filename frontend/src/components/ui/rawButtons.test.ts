import { countPerFile, describeRatchet, readSources } from '../../test/ratchet';
import baseline from './rawButtons.baseline.json';

/*
 * A theme restyles only what goes through a shared component, so every hand-made <button> is a
 * spot a theme cannot reach. Ratchet (test/ratchet.ts): a file may lose raw buttons, never gain
 * them. Use `Button` or `IconButton` from components/ui, or add the missing primitive there.
 */

// The primitives themselves (components/ui) are where raw <button> elements belong.
const primitivesDir = 'components/ui/';

const sources = Object.fromEntries(
  Object.entries(readSources('.tsx')).filter(
    ([path]) => !path.startsWith(primitivesDir),
  ),
);

describeRatchet(
  'hand-made buttons',
  countPerFile(sources, (src) => (src.match(/<button\b/g) ?? []).length),
  baseline as Record<string, number>,
);
