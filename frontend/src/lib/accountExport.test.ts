// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadOwnData, EXPORT_FILE_NAME } from './accountExport';

const authedFetch = vi.fn();
const listPasskeys = vi.fn();
const passkeysSupported = vi.fn(() => true);

vi.mock('./supabase', () => ({
  authedFetch: (...args: unknown[]) => authedFetch(...args),
}));
vi.mock('./passkeys', () => ({
  listPasskeys: () => listPasskeys(),
  passkeysSupported: () => passkeysSupported(),
}));

const EXPORT = {
  format_version: 1,
  exported_at: '2026-12-12T00:00:00Z',
  account: { user_id: 'user-1', email: 'me@example.com' },
  games: [],
  sandboxes: [],
};

describe('account data export', () => {
  let saved: Blob | null;
  let clicked: string | null;

  beforeEach(() => {
    vi.clearAllMocks();
    saved = null;
    clicked = null;
    URL.createObjectURL = vi.fn((blob: Blob) => {
      saved = blob;
      return 'blob:export';
    });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked = this.download;
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it('saves the server export with passkey names but no key material', async () => {
    authedFetch.mockResolvedValue(
      new Response(JSON.stringify(EXPORT), { status: 200 }),
    );
    listPasskeys.mockResolvedValue({
      passkeys: [
        {
          id: 'pk-1',
          friendly_name: 'Laptop',
          created_at: '2026-01-01T00:00:00Z',
          last_used_at: null,
          credential_id: 'secret-credential',
        },
      ],
      error: null,
    });

    expect(await downloadOwnData()).toEqual({ error: null });

    expect(authedFetch).toHaveBeenCalledTimes(1);
    expect(String(authedFetch.mock.calls[0][0])).toMatch(/\/account\/export$/);
    expect(clicked).toBe(EXPORT_FILE_NAME);
    const text = await (saved as unknown as Blob).text();
    const file = JSON.parse(text);
    expect(file.account.passkeys).toEqual([
      {
        name: 'Laptop',
        created_at: '2026-01-01T00:00:00Z',
        last_used_at: null,
      },
    ]);
    expect(text).not.toContain('secret-credential');
    expect(text).not.toContain('pk-1');
  });

  it('saves nothing and reports the reason when the server refuses', async () => {
    authedFetch.mockResolvedValue(
      new Response(
        JSON.stringify({ detail: 'Your data was exported moments ago.' }),
        { status: 429 },
      ),
    );

    expect(await downloadOwnData()).toEqual({
      error: 'Your data was exported moments ago.',
    });
    expect(clicked).toBeNull();
    expect(listPasskeys).not.toHaveBeenCalled();
  });
});
