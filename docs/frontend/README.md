# Frontend Architecture (React 19 + TypeScript + Vite)

The frontend application is located in `frontend/`. It is built with **React 19**, **TypeScript**, and **Vite**, using **Lucide React** for tactical iconography, **Supabase** for player authentication, and pure SVG vector mathematics for the interactive European atlas.

## Contents

- [Directory Structure](#directory-structure)
- [View & Package Architecture](#view--package-architecture)
- [Vite Proxy Setup](#vite-proxy-setup)
- [Building and Verification](#building-and-verification)

---

## Directory Structure

```
frontend/
├── index.html                   # HTML entry point with viewport & typography imports
├── package.json                 # Dependencies (React 19, Lucide, Supabase, Vitest, Testing Library)
├── vite.config.ts               # Vite bundler config (/api -> :8000 proxy, camelCaseOnly CSS modules, Vitest)
├── tsconfig.json                # TypeScript compiler configuration
└── src/
    ├── main.tsx                 # React DOM bootstrapping; its first import is styles/index.css
    ├── App.tsx                  # Root state coordinator and viewMode router ('lobby' | 'multiplayer' | 'sandbox')
    ├── App.module.css           # The app shell, loading and error screens (components / compact layers)
    ├── styles/                  # Cascade layers (index.css), tokens.css, base.css, cssGuard.test.ts, and layerOrder.test.ts
    ├── components/              # App & feature entrypoints (with co-located *.module.css & *.test.ts[x])
    │   ├── header/              # Desktop/compact top bars, display settings menu, turn chronicle, version badge
    │   ├── ui/                  # Shared UI primitives (Button, IconSelectDropdown, PowerFlagDropdown, SegmentedControl, CountBadge, StatusBadge, Spinner, BottomSheet, CollapsibleSection, BrandEmblem, PowerFlag, chrome/form/scrollbar styles)
    │   ├── map/                 # Interactive SVG board: hooks/, hud/, layers/ (orders/, units/), and curve geometry
    │   ├── tools/               # Left ToolsSidebar sections (incl. PressSection and press/), filter chips (TurnHistorySelector), SaveSandboxModal, and collapsed rail
    │   ├── macro/               # Right MacroSidebar order sheet, controls/, admin sidebars, build slots, and the spectator Watching bar
    │   ├── lobby/               # Map hero and strip of the player's games (MiniMap), public game browser (filters, rows with Watch and Join, pager, useLobbyBrowse), Host/Join/Map Studio buttons and their form dialogs (with custom map theater selector), power picker
│   ├── studio/              # Interactive Map & Nation Creator Studio (MapStudioPage, StudioCanvas, StudioLibraryModal, hooks/, and 6 stage inspectors/)
    │   ├── admin/               # AdminSettingsMenu, TurnControlTab, and AdminActionWarningModal
    │   ├── auth/                # Sign-in / sign-up modal, account settings modal and its passkey section, passkey autofill hook
    │   ├── game/                # PhaseTimerWidget and match-lifecycle modals (surrender, game over, sanity check)
    │   ├── stats/               # Tabbed War Ledger & Campaign Statistics views (table, awards, SC timeline SVG, diplomatic matrix) embedded in GameOverModal
    │   ├── modal/               # Generic modal primitives (Modal, ConfirmModal, PromptDialog styles)
    │   └── pieces/              # Map piece geometry, outlines, marks, and styles/ (classic, seated, compact, flag, nameplate)
    ├── data/                    # Shared typography metrics (mapTextMetrics) and territory abbreviation helpers
    ├── hooks/                   # App state hooks (session, sync, sandbox, match/seat actions, auth, layout, history, display prefs)
    ├── lib/                     # Shared API transport (api.ts, apiBase.ts), Supabase client singleton & auth helpers (passkeys in passkeys.ts), and the press/suggestion stores
    ├── map/                     # 4-layer Map Pack loader, layout builder, React provider/store, and cartography/layout tests
    ├── test/                    # Vitest setup (jest-dom + cleanup + map pack disk hydration) and shared map/macro/DOM fixtures
    ├── types/                   # TypeScript contracts (diplomacy.ts, stats.ts, mapPack.ts) synchronized with backend/domain/*.py
    └── utils/                   # Pure helpers: order builders/reachability/progress, history, rankings, sheet math, cx()
```

---

## View & Package Architecture

```
App.tsx (Root View Container: 'lobby' | 'multiplayer' | 'sandbox')
├── AppHeader                                ──► components/header/ & components/admin/AdminSettingsMenu
├── LobbyView (viewMode === 'lobby')          ──► components/lobby/
├── GameWorkspace (multiplayer | sandbox)
│   ├── ToolsSidebar                         ──► components/tools/
│   ├── GameMap (SVG board + HUD)            ──► components/map/, components/pieces/, & components/game/PhaseTimerWidget
│   └── MacroSidebar (order sheet & admin)   ──► components/macro/ & components/admin/
└── AppModals (global modal coordinator)     ──► components/modal/, auth/, admin/, game/, tools/
```

`viewMode` and the open game are kept in the address bar by `hooks/useGameRoute.ts`: a multiplayer match is at `/game/<id>` and the lobby at `/`, so a game can be linked, a reload stays in it and Back returns to the lobby. See [Game Links & Routing](state-management.md#game-links--routing-usegameroute).

---

## Vite Proxy Setup

The frontend dev server (port `5173`) proxies requests under `/api` to the FastAPI backend (port `8000`), avoiding cross-origin issues during local development:

```ts
// vite.config.ts
export default defineConfig({
  plugins: [react()],
  css: {
    modules: { localsConvention: 'camelCaseOnly' }, // `.sanity-modal-card` is `styles.sanityModalCard`
  },
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
});
```

---

## Building and Verification

### Development Server
```bash
cd frontend
npm run dev
```

### Type Checking & Production Build
```bash
npm run build
```
This triggers `tsc && vite build`, ensuring zero TypeScript type discrepancies with backend models before bundle generation.

### Unit Testing (Vitest)
```bash
npm test
```
Runs every `src/**/*.test.ts[x]` file. Tests sit next to the code they cover and come in two kinds:

- **Pure logic and static markup** run in node. Helpers in `utils/` and `data/` are called directly, and a few components are checked with `renderToString`.
- **Hooks and interaction** run in [jsdom](https://github.com/jsdom/jsdom). The file opts in with `// @vitest-environment jsdom` as its first line, then uses [Testing Library](https://testing-library.com/): `renderHook` for hooks, `render` and `screen` for components, and `@testing-library/user-event` for clicks and typing. `src/test/setup.ts` adds the `@testing-library/jest-dom` matchers (`toBeInTheDocument`, `toHaveFocus` and so on) and unmounts after each test, because Vitest's globals are off and Testing Library can't register that itself.
