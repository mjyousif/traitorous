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

# Install the hash-pinned runtime dependencies (requirements.txt adds the test tools on top).
# The lock is made from requirements-runtime.txt by scripts/lock-requirements.sh, so a build
# installs exactly the versions and files that were reviewed, and a changed file fails the build.
COPY backend/requirements-runtime.lock ./
RUN pip install --no-cache-dir --require-hashes -r requirements-runtime.lock

# Copy backend application code and standalone map pack resources
COPY backend/ ./
COPY maps/ ./maps

# Copy compiled frontend static assets to ./static
COPY --from=frontend-builder /app/frontend/dist ./static

EXPOSE 8080

CMD ["sh", "-c", "uvicorn main:app --host 0.0.0.0 --port ${PORT}"]
