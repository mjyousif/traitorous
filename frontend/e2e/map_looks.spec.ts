// @scenario map_looks
// @description Each interface theme draws Europe in its own map look, on desktop and phone: Default in Classic, 1901 in Lamplit (brass relief contours on the umber desk) and Frutiger Aero in Pearl (vivid countries over pearl land with baked relief and shimmer, a deep blue sea).
import { type Browser, expect, type Page, test } from './fixtures';
import { ScenarioRecorder } from './helpers';
import { createSandbox, openSandbox, type SandboxBoard } from './sandbox';

const LOOKS = [
  { theme: 'default', look: 'Classic', art: 'art/background.webp' },
  { theme: '1901', look: 'Lamplit', art: 'art/skins/lamplit/background.webp' },
  { theme: 'aero', look: 'Pearl', art: 'art/skins/pearl/background.webp' },
] as const;

/** A desktop or phone browser whose saved display preferences pick `theme`. */
async function openIn(
  browser: Browser,
  board: SandboxBoard,
  theme: string,
  phone: boolean,
): Promise<Page> {
  const context = await browser.newContext(
    phone
      ? {
          viewport: { width: 390, height: 844 },
          hasTouch: true,
          isMobile: true,
        }
      : { viewport: { width: 1440, height: 900 } },
  );
  await context.addInitScript((picked) => {
    localStorage.setItem(
      'traitorous_display_prefs',
      JSON.stringify({ theme: picked }),
    );
  }, theme);
  const page = await context.newPage();
  await openSandbox(page, board);
  await page.waitForSelector('[data-testid="unit-token"]', { timeout: 15000 });
  return page;
}

test.describe('Map looks', () => {
  test('each theme draws its own look on desktop and phone', async ({
    browser,
  }) => {
    test.setTimeout(120000);
    const recorder = new ScenarioRecorder('map_looks');
    const board = await createSandbox();
    try {
      for (const phone of [false, true]) {
        for (const { theme, look, art } of LOOKS) {
          const page = await openIn(browser, board, theme, phone);
          recorder.attachListeners(page);
          // The look's background art is the one under the fills.
          await expect(page.locator(`image[href*="${art}"]`)).toHaveCount(1);
          // Give the art time to paint before the picture (skipped when pictures are off).
          await recorder.recordStep(
            page,
            `${phone ? 'phone' : 'desktop'}_${theme}_${look.toLowerCase()}`,
            { settleMs: 800 },
          );
          await page.context().close();
        }
      }
      recorder.finalize('PASSED');
    } catch (err) {
      recorder.finalize('FAILED');
      throw err;
    }
  });
});
