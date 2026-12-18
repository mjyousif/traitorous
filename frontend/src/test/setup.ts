/**
 * Runs before every test file. Tests stay in node unless a file starts with
 * `// @vitest-environment jsdom`, which is how hook and component tests get a DOM.
 */
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterAll, afterEach, vi } from 'vitest';
import { setLoadedMapPack } from '../map/mapPackStore';
import { loadMapPackFromDisk } from './loadMapPackFromDisk';

// Hydrate the active map pack synchronously from `maps/europe_1901/` for all unit/component tests,
// in its Classic look (the pack's own art and style), so a change to the default look never
// changes what the tests draw. A test of a look loads it itself.
setLoadedMapPack(loadMapPackFromDisk('europe_1901', 'default'));

// Vitest globals are off, so Testing Library can't register its own cleanup.
// With `isolate: false`, clear web storage between tests and reset env/global
// stubs after each file so module-level `vi.stubGlobal` survives within a file.
afterEach(() => {
  cleanup();
  if (
    typeof localStorage !== 'undefined' &&
    typeof localStorage.clear === 'function'
  ) {
    localStorage.clear();
  }
  if (
    typeof sessionStorage !== 'undefined' &&
    typeof sessionStorage.clear === 'function'
  ) {
    sessionStorage.clear();
  }
});

afterAll(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
