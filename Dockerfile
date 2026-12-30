# ==============================================================================
# Stage 1: Build React/Vite Frontend
# ==============================================================================
FROM node:24-alpine AS frontend-builder
WORKDIR /app/frontend

COPY frontend/package*.json ./
RUN npm ci

COPY frontend/ ./

ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_ANON_KEY
ARG VITE_GIT_COMMIT
ENV VITE_SUPABASE_URL=$VITE_SUPABASE_URL
ENV VITE_SUPABASE_ANON_KEY=$VITE_SUPABASE_ANON_KEY
ENV VITE_GIT_COMMIT=$VITE_GIT_COMMIT

RUN npm run build

# ==============================================================================
# Stage 2: Build godip-bridge, the Rules Engine
# ==============================================================================
FROM golang:1.27-alpine AS bridge-builder
WORKDIR /app/godip-bridge

COPY godip-bridge/go.mod godip-bridge/go.sum ./
RUN go mod download

COPY godip-bridge/ ./

# A static binary, so it runs in the image below whatever C library that one has.
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/godip-bridge .
RUN go run ./internal/notices > /out/godip-bridge.txt

# ==============================================================================
# Stage 3: Python FastAPI Production Runtime
# ==============================================================================
FROM python:3.13-slim AS runner
WORKDIR /app

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PORT=8080

# Install the locked runtime dependencies (no dev group, so no test tools or Ruff).
# uv.lock pins every package with hashes; --locked fails the build if it is out of date with
# pyproject.toml instead of re-resolving, so a build installs exactly what was reviewed.
COPY --from=ghcr.io/astral-sh/uv:0.9 /uv /uvx /bin/
ENV UV_COMPILE_BYTECODE=0 \
    UV_LINK_MODE=copy \
    PATH="/app/.venv/bin:$PATH"
COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev --no-install-project

# The backend starts this program itself and talks to it over stdin and stdout.
COPY --from=bridge-builder /out/godip-bridge /usr/local/bin/godip-bridge
ENV GODIP_BRIDGE_BIN=/usr/local/bin/godip-bridge

# Copy backend application code and standalone map pack resources
COPY backend/ ./
COPY maps/ ./maps

# An image whose rules engine does not run should fail here, not in a player's game.
RUN python -c "from engine.godip.protocol import validate_map; from engine.topology.registry import get_topology; assert validate_map(get_topology().nodes) == []"

# Copy compiled frontend static assets to ./static
COPY --from=frontend-builder /app/frontend/dist ./static

# The licenses of the Python packages installed above and of the Go code in the bridge, served
# next to the frontend's own (/third-party-notices/backend.txt, godip-bridge.txt and
# frontend.txt, the last one written by `npm run build`).
COPY --from=bridge-builder /out/godip-bridge.txt ./static/third-party-notices/
COPY scripts/check_licenses.py scripts/license_policy.json /tmp/licenses/
RUN python /tmp/licenses/check_licenses.py notices --out ./static/third-party-notices/backend.txt     && rm -rf /tmp/licenses

EXPOSE 8080

CMD ["sh", "-c", "uvicorn main:app --host 0.0.0.0 --port ${PORT}"]
