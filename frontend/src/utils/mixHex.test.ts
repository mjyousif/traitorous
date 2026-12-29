import { describe, expect, it } from 'vitest';
import { mixHex } from './mixHex';

describe('mixHex', () => {
  it('stirs one colour into another', () => {
    expect(mixHex('#ffffff', '#000000', 0)).toBe('#ffffff');
    expect(mixHex('#ffffff', '#000000', 1)).toBe('#000000');
    expect(mixHex('#204060', '#000000', 0.5)).toBe('#102030');
  });

  it('keeps a colour it cannot read', () => {
    expect(mixHex('var(--gold)', '#000000', 0.5)).toBe('var(--gold)');
  });
});
