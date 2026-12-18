// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { authedFetch } from './supabase';

describe('authedFetch origin scoping', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('attaches Authorization to same-origin paths and omits it for cross-origin URLs', async () => {
    const exp = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem(
      'traitorous_local_auth_user',
      JSON.stringify({
        id: 'local_dev_test',
        email: 'test@local.test',
        displayName: 'Test',
        isLocalDemo: true,
        exp,
      }),
    );

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('{}', { status: 200 }));

    await authedFetch('/api/games/mine');
    const sameOriginHeaders = fetchSpy.mock.calls[0]?.[1]?.headers as Record<
      string,
      string
    >;
    expect(sameOriginHeaders.Authorization).toMatch(/^Bearer /);

    await authedFetch('https://evil.supabase.co/storage/v1/object/x.svg');
    const crossOriginHeaders = fetchSpy.mock.calls[1]?.[1]?.headers as Record<
      string,
      string
    >;
    expect(crossOriginHeaders.Authorization).toBeUndefined();

    await authedFetch('//evil.supabase.co/protocol-relative.svg');
    const protoRelHeaders = fetchSpy.mock.calls[2]?.[1]?.headers as Record<
      string,
      string
    >;
    expect(protoRelHeaders.Authorization).toBeUndefined();
  });
});
