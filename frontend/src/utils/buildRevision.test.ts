import { describe, expect, it } from 'vitest';
import { parseBuildRevision } from './buildRevision';

describe('parseBuildRevision', () => {
  it('links a clean build to its commit', () => {
    expect(parseBuildRevision('abc1234')).toEqual({
      label: 'abc1234',
      short: 'abc1234',
      commit: 'abc1234',
      shortCommit: 'abc1234',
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

  it('shortens a full CI hash for the badge but keeps it whole for the link (#712)', () => {
    const sha = '2f025d4cb9fb521112ea4e835c1858c74b9bc12b';
    const rev = parseBuildRevision(sha);
    expect(rev.short).toBe('2f025d4');
    expect(rev.label).toBe(sha);
    expect(rev.url).toBe(
      `https://github.com/mjyousif/traitorous/commit/${sha}`,
    );
    expect(parseBuildRevision(`${sha}-dirty`).short).toBe('2f025d4-dirty');
    expect(parseBuildRevision('dev').short).toBe('dev');
  });

  it('gives no link when the build names no commit', () => {
    expect(parseBuildRevision('').url).toBeUndefined();
    expect(parseBuildRevision(undefined).label).toBe('dev');
    expect(parseBuildRevision('dev').url).toBeUndefined();
    expect(parseBuildRevision('dev-dirty').url).toBeUndefined();
  });
});
