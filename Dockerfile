# ==============================================================================
# Stage 1: Build React/Vite Frontend
# ==============================================================================
FROM node:22-alpine AS frontend-builder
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
# Stage 2: Python FastAPI Production Runtime
# ==============================================================================
FROM python:3.11-slim AS runner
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
# Copy backend application code and standalone map pack resources
COPY backend/ ./
COPY maps/ ./maps

# Copy compiled frontend static assets to ./static
COPY --from=frontend-builder /app/frontend/dist ./static

# The licences of the Python packages installed above, served next to the frontend's own
# (/third-party-notices/backend.txt and frontend.txt, the latter written by `npm run build`).
COPY scripts/check_licenses.py scripts/license_policy.json /tmp/licenses/
RUN python /tmp/licenses/check_licenses.py notices --out ./static/third-party-notices/backend.txt     && rm -rf /tmp/licenses

EXPOSE 8080

CMD ["sh", "-c", "uvicorn main:app --host 0.0.0.0 --port ${PORT}"]
