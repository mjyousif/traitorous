# Traitorous

[![CI](https://github.com/mjyousif/traitorous/actions/workflows/ci.yml/badge.svg)](https://github.com/mjyousif/traitorous/actions/workflows/ci.yml)
[![Live](https://img.shields.io/badge/Live-traitoro.us-4285F4)](https://traitoro.us)
[![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL_v3.0-blue.svg)](LICENSE)
[![Rules: DATC Standard 1901](https://img.shields.io/badge/Rules-DATC_Standard_1901-7952B3)](docs/backend/adjudicator.md)

A web app for playing the board game Diplomacy online, with an interactive SVG board, real-time multiplayer, press, turn clocks, and a hypothetical sandbox.

Play online at **[traitoro.us](https://traitoro.us)**.

> **Disclaimer**: *Traitorous* is an independent, non-commercial open-source fan project. *Diplomacy* is a registered trademark of Hasbro, Inc. This project is not affiliated with, sponsored by, or endorsed by Hasbro, Inc. or Renegade Game Studios. See [ATTRIBUTION.md](ATTRIBUTION.md) for full notices.

| Desktop (`1440×900`) | Phone (`390×844`) |
| :---: | :---: |
| ![Desktop board](docs/assets/board-desktop.png) | ![Phone board](docs/assets/board-phone.png) |

## What's in the box

- **Orders & rules**: Click provinces on the board to plan moves, supports, and convoys, with instant feedback on illegal orders, cut supports, and self-bounces before you finalize.
- **Multiplayer & press**: Host or join public and private games, negotiate in public, private, or anonymous press threads with clickable move suggestions, and play on flexible turn clocks with pause and extension votes.
- **Analysis & looks**: Try out lines in a private sandbox, step through full turn history and campaign stats, switch between the `1901` and `Slate` themes, and play on desktop or phone.

## Run locally

Requires Python 3.13+, `uv`, Go 1.25+, and Node.js 24+ (with `npm`).

```powershell
# Windows
.\scripts\dev.ps1
```

```bash
# macOS / Linux / WSL
./scripts/dev.sh
```

```bash
# Cross-platform
python scripts/quickstart.py
```

This installs Python (`.venv`) and frontend (`frontend/node_modules`) dependencies if missing, builds the rules engine (`godip-bridge/`), and starts the FastAPI backend (`http://127.0.0.1:8000`, Swagger at `/docs`) and Vite frontend (`http://localhost:5173`) with local demo sign-in enabled.

- Pass `--no-dev-login` to `quickstart.py` to test the signed-out flow.
- Pass `-Full` (Windows) or `--full` (macOS/Linux/Python) to start the full local Supabase stack via Docker.
- Run the full check suite with `.\scripts\test.ps1` (Windows) or `./scripts/test.sh` (macOS/Linux).

## Documentation

- [docs/README.md](docs/README.md) — system architecture, backend, frontend, and deployment guides
- [docs/features/README.md](docs/features/README.md) — feature specs (orders, press, clocks, sandbox, themes, stats, moderation)
- [AGENTS.md](AGENTS.md) — contributor and coding-agent operational guide

## License & Notices

- **License**: [GNU Affero General Public License v3.0 (AGPL-3.0)](LICENSE)
- **Attributions**: [ATTRIBUTION.md](ATTRIBUTION.md)
- **Third-party notices**: Served by the running app at `/third-party-notices/backend.txt`, `/third-party-notices/frontend.txt` and `/third-party-notices/godip-bridge.txt` (verified in CI against `scripts/license_policy.json`).
