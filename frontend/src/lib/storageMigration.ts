/**
 * Renames this browser's saved keys from the project's old names to `traitorous_`, so a
 * player's display settings, local sign-in, compact-orders choice and press read marks
 * survive the rename (#596). `main.tsx` imports this module first, so it runs before
 * anything reads storage.
 *
 * A key that already exists under its new name wins, and the old copy is dropped.
 */
export const LEGACY_KEY_PREFIXES: readonly string[] = [
  'sloplomacy_',
  'diplomacy_1901_',
];
export const KEY_PREFIX = 'traitorous_';

/** The new name for a legacy key, or null when the key is not a legacy one. */
export function renamedKey(key: string): string | null {
  for (const prefix of LEGACY_KEY_PREFIXES) {
    if (key.startsWith(prefix)) return KEY_PREFIX + key.slice(prefix.length);
  }
  return null;
}

export function migrateLegacyStorageKeys(storage: Storage): void {
  const legacy: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key !== null && renamedKey(key) !== null) legacy.push(key);
  }
  for (const key of legacy) {
    const next = renamedKey(key) as string;
    const value = storage.getItem(key);
    if (value !== null && storage.getItem(next) === null) {
      storage.setItem(next, value);
    }
    storage.removeItem(key);
  }
}

try {
  if (typeof window !== 'undefined')
    migrateLegacyStorageKeys(window.localStorage);
} catch {
  // Storage can be unavailable (privacy modes, sandboxed frames); nothing to migrate then.
}
