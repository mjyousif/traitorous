import { describe, expect, it } from 'vitest';
import { sanitizeDisplayPrefs } from './displayPrefs';
import { sanitizeMapLooks } from './mapLookPrefs';

describe('sanitizeMapLooks', () => {
  it('keeps well-formed map and look ids', () => {
    expect(
      sanitizeMapLooks({ europe_1901: 'survey', ancient_greece: 'classic' }),
    ).toEqual({ europe_1901: 'survey', ancient_greece: 'classic' });
  });

  it('drops anything a player could have edited into the saved value', () => {
    expect(
      sanitizeMapLooks({
        europe_1901: 'Survey',
        'Bad Map': 'survey',
        ok_map: 42,
        other: '<script>',
        __proto__: 'x',
      }),
    ).toEqual({});
    expect(sanitizeMapLooks(['survey'])).toEqual({});
    expect(sanitizeMapLooks('survey')).toEqual({});
    expect(sanitizeMapLooks(null)).toEqual({});
  });

  it('caps how many maps it keeps', () => {
    const many = Object.fromEntries(
      Array.from({ length: 100 }, (_, i) => [`map_${i}`, 'survey']),
    );
    expect(Object.keys(sanitizeMapLooks(many))).toHaveLength(64);
  });

  it('is part of the sanitized display preferences, empty by default', () => {
    expect(sanitizeDisplayPrefs({}).mapLooks).toEqual({});
    expect(
      sanitizeDisplayPrefs({ mapLooks: { europe_1901: 'survey' } }).mapLooks,
    ).toEqual({ europe_1901: 'survey' });
  });
});
