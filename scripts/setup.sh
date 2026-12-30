#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." >/dev/null 2>&1 && pwd)"
BACKEND_DIR="$REPO_ROOT/backend"
FRONTEND_DIR="$REPO_ROOT/frontend"

echo "================================================="
echo "  Traitorous - Developer Environment Setup       "
echo "================================================="

# 1. Backend venv
echo -e "\n[1/3] Setting up Python backend..."
if ! command -v uv &>/dev/null; then
    echo "uv is required. Install it from https://docs.astral.sh/uv/" >&2
    exit 1
fi
(cd "$REPO_ROOT" && uv sync --frozen)
echo "[✓] Backend environment ready!"

# 2. Rules engine (Go)
echo -e "\n[2/3] Building the rules engine..."
(cd "$REPO_ROOT" && uv run --no-project python scripts/build_bridge.py)
echo "[✓] Rules engine ready!"

# 3. Frontend npm
echo -e "\n[3/3] Setting up Frontend dependencies..."
cd "$FRONTEND_DIR"
npm install
echo "[✓] Frontend environment ready!"

# Claude Code reads project skills from .claude/skills; link it to .agents/skills.
(cd "$REPO_ROOT" && uv run --no-project python scripts/link_skills.py)

echo -e "\n================================================="
echo "  SETUP COMPLETE! Run ./scripts/dev.sh to launch dev."
echo "================================================="
