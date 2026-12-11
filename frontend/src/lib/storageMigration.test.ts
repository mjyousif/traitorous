// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { migrateLegacyStorageKeys, renamedKey } from './storageMigration';

describe('migrateLegacyStorageKeys', () => {
  beforeEach(() => localStorage.clear());

  it('names each legacy key under the traitorous_ prefix', () => {
    expect(renamedKey('sloplomacy_compact_orders')).toBe(
      'traitorous_compact_orders',
    );
    expect(renamedKey('diplomacy_1901_display_prefs_u1')).toBe(
      'traitorous_display_prefs_u1',
    );
    expect(renamedKey('traitorous_sidebar_widths')).toBeNull();
  });

  it('moves saved values to the new keys so preferences survive', () => {
    localStorage.setItem('diplomacy_1901_display_prefs', '{"theme":"aero"}');
    localStorage.setItem('sloplomacy_sidebar_widths', '{"left":400}');
    localStorage.setItem('sloplomacy_press_read_v2:g1:FRANCE', '{"public":3}');
    localStorage.setItem('traitorous_local_auth_user', '{}');

    migrateLegacyStorageKeys(localStorage);

    expect(localStorage.getItem('traitorous_display_prefs')).toBe(
      '{"theme":"aero"}',
    );
    expect(localStorage.getItem('traitorous_sidebar_widths')).toBe(
      '{"left":400}',
    );
    expect(localStorage.getItem('traitorous_press_read_v2:g1:FRANCE')).toBe(
      '{"public":3}',
    );
    expect(localStorage.getItem('traitorous_local_auth_user')).toBe('{}');
    expect(localStorage.length).toBe(4);
  });

  it('keeps a value already saved under the new key', () => {
    localStorage.setItem('traitorous_sidebar_widths', '{"left":320}');
    localStorage.setItem('sloplomacy_sidebar_widths', '{"left":400}');

    migrateLegacyStorageKeys(localStorage);

    expect(localStorage.getItem('traitorous_sidebar_widths')).toBe(
      '{"left":320}',
    );
    expect(localStorage.getItem('sloplomacy_sidebar_widths')).toBeNull();
  });

  it('deletes keys nothing reads any more, under old and new names', () => {
    localStorage.setItem('traitorous_compact_orders', '1');
    localStorage.setItem('sloplomacy_compact_orders', '0');
    localStorage.setItem('traitorous_sidebar_widths', '{}');

    migrateLegacyStorageKeys(localStorage);

    expect(localStorage.getItem('traitorous_compact_orders')).toBeNull();
    expect(localStorage.getItem('sloplomacy_compact_orders')).toBeNull();
    expect(localStorage.getItem('traitorous_sidebar_widths')).toBe('{}');
  });
});
