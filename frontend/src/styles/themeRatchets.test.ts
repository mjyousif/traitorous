import { describe, expect, it } from 'vitest';
import { countPerFile, describeRatchet, readSources } from '../test/ratchet';
import buttonRestyles from './ratchets/buttonRestyles.baseline.json';
import legacyColours from './ratchets/legacyColours.baseline.json';
import touchLiterals from './ratchets/touchLiterals.baseline.json';
import {
  countButtonRestyles,
  countLegacyColours,
  countTouchLiterals,
} from './themeRatchets';

/*
 * A theme restyles only what goes through a shared component or a token
 * (docs/frontend/styling-and-themes.md#theme-packages). These ratchets hold the spots it can't
 * reach to what they were, so the migration only moves one way. See test/ratchet.ts.
 */

const css = readSources('.css');
const bridgePath = 'styles/theme-bridge.css';
const bridge = css[bridgePath];
const outsideBridge = Object.fromEntries(
  Object.entries(css).filter(([path]) => path !== bridgePath),
);
const modules = Object.fromEntries(
  Object.entries(css).filter(([path]) => path.endsWith('.module.css')),
);
const featureModules = Object.fromEntries(
  Object.entries(modules).filter(
    ([path]) => !path.startsWith('components/ui/'),
  ),
);

describeRatchet(
  'legacy bridge colours (var(--legacy-*))',
  countPerFile(outsideBridge, countLegacyColours),
  legacyColours as Record<string, number>,
);

describeRatchet(
  'button.<class> rules that restyle a button',
  countPerFile(modules, countButtonRestyles),
  buttonRestyles as Record<string, number>,
);

describeRatchet(
  'literal 40px / 44px phone touch heights outside components/ui',
  countPerFile(featureModules, countTouchLiterals),
  touchLiterals as Record<string, number>,
);

describe('the theme bridge', () => {
  it('defines only legacy colours a stylesheet still uses', () => {
    const used = new Set(
      Object.values(outsideBridge).flatMap((source) =>
        Array.from(source.matchAll(/var\((--legacy-[\w-]+)\)/g), (m) => m[1]),
      ),
    );
    const defined = new Set(
      Array.from(bridge.matchAll(/(--legacy-[\w-]+)\s*:/g), (m) => m[1]),
    );
    expect([...defined].filter((name) => !used.has(name))).toEqual([]);
  });

  it('defines every legacy colour a stylesheet uses', () => {
    const defined = new Set(
      Array.from(bridge.matchAll(/(--legacy-[\w-]+)\s*:/g), (m) => m[1]),
    );
    const missing = Object.entries(outsideBridge).flatMap(([path, source]) =>
      Array.from(source.matchAll(/var\((--legacy-[\w-]+)\)/g), (m) => m[1])
        .filter((name) => !defined.has(name))
        .map((name) => `${path}: ${name}`),
    );
    expect(missing).toEqual([]);
  });
});
