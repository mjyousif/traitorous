import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright E2E configuration for Traitorous LLM-driven testing.
 * Defaults to Google Chrome (`channel: 'chrome'`), with optional override via
 * `PLAYWRIGHT_CHANNEL` (set `PLAYWRIGHT_CHANNEL=none` or `chromium` to use bundled Chromium).
 */
const rawChannel = process.env.PLAYWRIGHT_CHANNEL;
const browserChannel =
  rawChannel === undefined
    ? 'chrome'
    : rawChannel.toLowerCase() === 'none' || rawChannel.toLowerCase() === 'chromium' || rawChannel === ''
      ? undefined
      : rawChannel;

export default defineConfig({
  testDir: './e2e',
  timeout: 45000,
  expect: {
    timeout: 10000,
  },
  // Spec files run in parallel, each in its own worker; the tests inside one file still run in
  // order, since they share that file's players. Every spec makes its own games and users, so
  // files never touch each other's state.
  fullyParallel: false,
  workers: process.env.E2E_WORKERS
    ? Number(process.env.E2E_WORKERS)
    : process.env.CI
      ? 2
      : '50%',
  // A retry on CI keeps a one-off timing blip from failing the build; the report still lists
  // the test as flaky.
  retries: process.env.CI ? 1 : 0,
  // When something breaks the whole environment, every test times out in turn and the job hits
  // its time limit before the reporter prints a single error. Stopping early prints them.
  maxFailures: process.env.CI ? 6 : 0,
  reporter: [
    ['list'],
    ['json', { outputFile: '../artifacts/e2e/test-results.json' }],
  ],
  use: {
    baseURL: process.env.E2E_BASE_URL || 'http://localhost:5173',
    ...(browserChannel ? { channel: browserChannel } : {}),
    viewport: { width: 1440, height: 900 },
    ignoreHTTPSErrors: true,
    // Motion stays on: reduced motion makes the camera jump, which changes when the app moves
    // on (the next build slot opens before a tap that would otherwise come first). Wait for an
    // element to settle with `waitForSettled` instead of a fixed sleep.
    video: 'off',
    screenshot: 'only-on-failure',
    trace: 'retain-on-first-failure',
  },
  projects: [
    {
      name: 'desktop-chrome',
      use: {
        ...devices['Desktop Chrome'],
        ...(browserChannel ? { channel: browserChannel } : {}),
        viewport: { width: 1440, height: 900 },
      },
    },
  ],
});
