import { test as base } from '@playwright/test';

export * from '@playwright/test';

/**
 * Playwright's `test`, plus one rule for every spec: a browser context a test opens itself
 * (`browser.newContext()`, as the `openAs` helpers do) is closed when the test ends. Left open,
 * its pages keep their sockets and timers running in the worker's browser for the rest of the
 * run, which slows the specs that share that worker. Specs import `test` and `expect` from here.
 */
export const test = base.extend<{ closeOwnContexts: void }>({
  closeOwnContexts: [
    async ({ browser }, use) => {
      const before = new Set(browser.contexts());
      await use();
      await Promise.all(
        browser
          .contexts()
          .filter((context) => !before.has(context))
          .map((context) => context.close().catch(() => {})),
      );
    },
    { auto: true },
  ],
});
