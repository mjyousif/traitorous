import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { execSync } from 'child_process';

// CI stamps the full `github.sha`; a local build stamps the same full hash so the footer's
// version badge is as long here as it is in production (a short local stamp hid #712).
let commitHash = process.env.VITE_GIT_COMMIT || '';
if (!commitHash) {
  try {
    commitHash = execSync('git rev-parse HEAD').toString().trim();
  } catch {
    commitHash = 'dev';
  }
}

// The default theme's first-paint fonts (Inter for body text, Cinzel for the header's wordmark;
// one variable file each, Latin), preloaded so the browser fetches them alongside the stylesheet
// instead of after it. The files are self-hosted (src/styles/fonts.css) and named with a content
// hash, so the tags are written at build time.
const PRELOADED_FONTS = [
  /\/inter-latin-wght-normal-[\w-]+\.woff2$/,
  /\/cinzel-latin-wght-normal-[\w-]+\.woff2$/,
];

function preloadFonts(): Plugin {
  return {
    name: 'preload-fonts',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        const files = Object.keys(ctx.bundle ?? {});
        return PRELOADED_FONTS.map((pattern) => {
          const file = files.find((name) => pattern.test(`/${name}`));
          if (!file)
            throw new Error(`preload-fonts: no built font matches ${pattern}`);
          return {
            tag: 'link',
            attrs: {
              rel: 'preload',
              href: `/${file}`,
              as: 'font',
              type: 'font/woff2',
              crossorigin: '',
            },
            injectTo: 'head' as const,
          };
        });
      },
    },
  };
}

const apiTarget = process.env.VITE_API_TARGET || 'http://127.0.0.1:8000';

export default defineConfig({
  plugins: [react(), preloadFonts()],
  css: {
    // Module class names are written in kebab-case and read as `styles.camelCase`.
    modules: { localsConvention: 'camelCaseOnly' },
  },
  define: {
    __COMMIT_HASH__: JSON.stringify(commitHash),
  },
  server: {
    port: Number(process.env.VITE_PORT || 5173),
    proxy: {
      '/api': {
        target: apiTarget,
        changeOrigin: true,
      },
      '/ws': {
        target: apiTarget,
        ws: true,
        changeOrigin: true,
      },
    },
  },
  // @ts-expect-error vitest options
  test: {
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    exclude: ['e2e/**', 'node_modules/**'],
    // Tests run in node unless a file opts into the DOM with `// @vitest-environment jsdom`.
    setupFiles: ['src/test/setup.ts'],
  },
});
