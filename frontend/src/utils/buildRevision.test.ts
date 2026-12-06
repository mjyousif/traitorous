import { describe, expect, it } from 'vitest';
import { parseBuildRevision } from './buildRevision';

describe('parseBuildRevision', () => {
  it('links a clean build to its commit', () => {
    expect(parseBuildRevision('abc1234')).toEqual({
      label: 'abc1234',
      commit: 'abc1234',
      dirty: false,
      url: 'https://github.com/mjyousif/traitorous/commit/abc1234',
    });
  });

  it('links a dirty build to the commit it was built on, never to "<sha>-dirty"', () => {
    const rev = parseBuildRevision('abc1234-dirty');
    expect(rev.dirty).toBe(true);
    expect(rev.label).toBe('abc1234-dirty');
    expect(rev.url).toBe(
      'https://github.com/mjyousif/traitorous/commit/abc1234',
    );
  });

  it('gives no link when the build names no commit', () => {
    expect(parseBuildRevision('').url).toBeUndefined();
    expect(parseBuildRevision(undefined).label).toBe('dev');
    expect(parseBuildRevision('dev').url).toBeUndefined();
    expect(parseBuildRevision('dev-dirty').url).toBeUndefined();
  });
});
