import { describe, expect, it } from 'vitest';
import { bearerSubject } from './tokenSubject';

const b64url = (value: object) =>
  btoa(JSON.stringify(value))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
const jwt = (claims: object) =>
  `${b64url({ alg: 'none' })}.${b64url(claims)}.sig`;

describe('bearerSubject', () => {
  it('reads the user id from a bearer token', () => {
    expect(bearerSubject(`Bearer ${jwt({ sub: 'user-1', exp: 1 })}`)).toBe(
      'user-1',
    );
  });

  it('reads an unsigned dev token, whose signature is empty', () => {
    expect(
      bearerSubject(`Bearer ${jwt({ sub: 'dev-7' })}`.replace(/sig$/, '')),
    ).toBe('dev-7');
  });

  it('reads a payload whose base64url uses - and _ without padding', () => {
    // '>>>' and '???' encode to characters that base64url swaps for - and _.
    const sub = 'a>>>b???c';
    expect(bearerSubject(`Bearer ${jwt({ sub })}`)).toBe(sub);
  });

  it('is null with no header, a malformed token or no subject', () => {
    expect(bearerSubject(undefined)).toBeNull();
    expect(bearerSubject('Bearer tok')).toBeNull();
    expect(bearerSubject('Bearer a.%%%.b')).toBeNull();
    expect(bearerSubject(`Bearer ${jwt({ exp: 1 })}`)).toBeNull();
  });
});
