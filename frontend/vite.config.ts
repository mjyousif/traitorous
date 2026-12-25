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

// Files that hoist `vi.mock(...)` and must run in an isolated module graph so
// mocked modules never leak into other tests when worker reuse is enabled.
const ISOLATED_MOCK_TESTS = [
  'src/components/admin/ParticipantsAdminSection.test.tsx',
  'src/components/admin/PhaseClockSection.test.tsx',
  'src/components/AppHeader.test.tsx',
  'src/components/AppModals.test.tsx',
  'src/components/auth/AccountSettingsPage.test.tsx',
  'src/components/auth/AuthModal.test.tsx',
  'src/components/auth/DeleteAccountSection.test.tsx',
  'src/components/auth/EmailNotificationsSection.test.tsx',
  'src/components/auth/PasskeysSection.test.tsx',
  'src/components/auth/PasswordRecoveryModal.test.tsx',
  'src/components/auth/PortraitPicker.test.tsx',
  'src/components/auth/SignInCredentialsSection.test.tsx',
  'src/components/auth/useConditionalPasskey.test.tsx',
  'src/components/GameWorkspace.test.tsx',
  'src/components/globalStats/GlobalStatsView.test.tsx',
  'src/components/header/VersionBadge.test.tsx',
  'src/components/lobby/GuestLanding.test.tsx',
  'src/components/macro/AdminTurnClockSidebar.test.tsx',
  'src/components/map/hooks/useCloseUps.test.tsx',
  'src/components/map/hooks/useLandPaint.test.tsx',
  'src/components/map/hooks/useMapGestures.test.ts',
  'src/components/map/layers/TerritoryWashLayer.test.tsx',
  'src/components/notifications/NotificationsPage.test.tsx',
  'src/components/profile/UserProfilePage.test.tsx',
  'src/components/search/SearchCommandModal.test.tsx',
  'src/components/tools/PressSection.drafts.test.tsx',
  'src/components/tools/PressSection.rules.test.tsx',
  'src/components/tools/PressSection.test.tsx',
  'src/components/waitingRoom/WaitingRoomChat.test.tsx',
  'src/components/waitingRoom/WaitingRoomView.test.tsx',
  'src/hooks/useActiveMapSync.test.ts',
  'src/hooks/useAuthSession.test.ts',
  'src/hooks/useBoardExits.test.ts',
  'src/hooks/useDiplomacyWebSocket.connection.test.ts',
  'src/hooks/useGameOverModal.test.ts',
  'src/hooks/useGameSession.test.ts',
  'src/hooks/useGameSync.test.ts',
  'src/hooks/useMatchActions.test.tsx',
  'src/hooks/useNotifications.test.ts',
  'src/hooks/usePress.test.ts',
  'src/hooks/useSandboxExit.test.ts',
  'src/hooks/useSandboxSession.test.ts',
  'src/hooks/useSeatActions.surrender.test.ts',
  'src/hooks/useSeatActions.test.ts',
  'src/hooks/useSpectate.test.ts',
  'src/hooks/useTurnHistory.test.ts',
  'src/hooks/useWaitingRoom.test.ts',
  'src/lib/accountCredentials.test.ts',
  'src/lib/accountDeletion.test.ts',
  'src/lib/api.test.ts',
  'src/lib/notificationStore.test.ts',
  'src/lib/passkeys.test.ts',
  'src/lib/supabase.test.ts',
  'src/map/mapTheme.test.tsx',
];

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
    setupFiles: ['src/test/setup.ts'],
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          isolate: false,
          include: ['src/**/*.{test,spec}.{ts,tsx}'],
          exclude: ['e2e/**', 'node_modules/**', ...ISOLATED_MOCK_TESTS],
        },
      },
      {
        extends: true,
        test: {
          name: 'unit-isolated',
          isolate: true,
          include: ISOLATED_MOCK_TESTS,
        },
      },
    ],
  },
});
