"""FastAPI Tactical Diplomacy Adjudication & Multiplayer Room Server."""

# ruff: noqa: E402

import logging
import math
import os
import sys
from contextlib import asynccontextmanager
from pathlib import Path

# Ensure both repo root and backend directory are in sys.path
_BACKEND_DIR = Path(__file__).resolve().parent
_REPO_ROOT = _BACKEND_DIR.parent
for _p in (str(_BACKEND_DIR), str(_REPO_ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from api import (
    account,
    admin,
    admin_timer,
    admin_units,
    client_errors,
    draws,
    features,
    games,
    history,
    internal,
    lobby,
    maps,
    notification_feed,
    notifications,
    orders,
    participants,
    press,
    sandbox,
    search,
    seats,
    stats,
    studio,
    turns,
    users,
    waiting_room,
    websocket,
)
from api.static_paths import resolve_static_path
from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from runtime_mode import is_hosted
from scenarios.presets import seed_dev_games
from security.canonical_host import CanonicalHostMiddleware
from security.secrecy import saved_sandbox_guard
from services.moderation import close_moderation_client
from storage import supabase
from storage.map_store import MapNotFoundError
from storage.profiles import collect_summary_user_ids, ensure_profiles_loaded
from storage.store import (
    GAME_SUMMARIES,
    UNSAVED_GAMES,
    hydrate_summary_profiles,
    persist_game,
)
from telemetry import TelemetryMiddleware

logger = logging.getLogger("diplomacy.api")


@asynccontextmanager
async def lifespan(app: FastAPI):
    if supabase.is_persistence_enabled():
        logger.info("Supabase database persistence enabled. Synchronizing active games...")
        try:
            summaries = await supabase.load_all_summaries_from_db()
            await ensure_profiles_loaded(collect_summary_user_ids(summaries.values()))
            for gid, summary in summaries.items():
                if summary is not None and gid not in GAME_SUMMARIES:
                    hydrate_summary_profiles(summary)
                    GAME_SUMMARIES[gid] = summary
            games.mark_lobby_refreshed()
            logger.info("Loaded %d game summaries from Supabase on startup.", len(summaries))
        except Exception as ex:
            logger.warning("Could not synchronize games on startup: %s", ex)
    if (
        os.getenv("ENVIRONMENT", "").lower() == "development"
        and os.getenv("SEED_DEV_GAMES", "1") != "0"
    ):
        await seed_dev_games()
    try:
        yield
    finally:
        for gid in list(UNSAVED_GAMES):
            try:
                await persist_game(gid)
            except Exception as ex:
                logger.warning("Could not flush unsaved game '%s' on shutdown: %s", gid, ex)
        await supabase.close_http_client()
        await close_moderation_client()


# The interactive docs describe every route to anyone, so a hosted server does not serve them.
_serve_api_docs = not is_hosted()
app = FastAPI(
    title="Traitorous Adjudication & Game Server",
    description="Full DATC diplomacy adjudication engine, sandbox war room, and multiplayer game server.",
    version="1.0.0",
    lifespan=lifespan,
    docs_url="/docs" if _serve_api_docs else None,
    redoc_url="/redoc" if _serve_api_docs else None,
    openapi_url="/openapi.json" if _serve_api_docs else None,
)

# CORS Middleware
if is_hosted():
    allowed_origin = os.getenv("FRONTEND_ORIGIN")
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[allowed_origin] if allowed_origin else [],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
else:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "http://localhost:8000",
            "http://127.0.0.1:8000",
        ],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

app.add_middleware(GZipMiddleware, minimum_size=1000)


def _scrub_non_finite(value):
    if isinstance(value, float) and not math.isfinite(value):
        return str(value)
    if isinstance(value, dict):
        return {k: _scrub_non_finite(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_scrub_non_finite(v) for v in value]
    return value


@app.exception_handler(RequestValidationError)
async def _validation_error_handler(_request: Request, exc: RequestValidationError):
    """Return 422 even when invalid JSON contains non-finite floats (NaN/Infinity)."""
    return JSONResponse(
        status_code=422,
        content={"detail": jsonable_encoder(_scrub_non_finite(exc.errors()))},
    )


@app.exception_handler(MapNotFoundError)
async def _map_not_found_handler(_request: Request, _exc: MapNotFoundError):
    """A custom map can be deleted while a sandbox still uses it; opening that game is a 404."""
    return JSONResponse(
        status_code=404,
        content={"detail": "The map this uses no longer exists."},
    )


def _content_security_policy() -> bytes:
    """The page may run only its own scripts and talk only to this server and Supabase.

    Map art and flags are drawn inline, so this is the backstop if an SVG ever gets past
    `security.map_assets`. Styles allow inline (React sets `style` attributes); fonts are
    self-hosted, so neither styles nor fonts may come from another host (#592). Images allow any https source (map art may be hosted elsewhere, and OAuth avatars are).
    """
    configured = (os.getenv("SUPABASE_URL") or "").rstrip("/")
    if configured.startswith("https://"):
        supabase_origins = f"{configured} wss://{configured.removeprefix('https://')}"
    else:
        supabase_origins = "https://*.supabase.co wss://*.supabase.co"
    directives = (
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline'",
        "font-src 'self'",
        "img-src 'self' data: blob: https:",
        f"connect-src 'self' {supabase_origins}",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
    )
    return "; ".join(directives).encode()


_SECURITY_HEADERS: tuple[tuple[bytes, bytes], ...] = (
    (b"x-content-type-options", b"nosniff"),
    (b"x-frame-options", b"DENY"),
    (b"referrer-policy", b"strict-origin-when-cross-origin"),
    (b"permissions-policy", b"geolocation=(), camera=(), microphone=()"),
    (b"content-security-policy", _content_security_policy()),
    # Browsers ignore this over plain http, so it only takes effect on the hosted https origin.
    (b"strict-transport-security", b"max-age=31536000; includeSubDomains"),
)


class SecurityHeadersMiddleware:
    """Defense-in-depth HTTP security headers (pure ASGI so BackgroundTasks don't block keep-alive)."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def send_with_headers(message):
            if message["type"] == "http.response.start":
                headers = list(message.get("headers", []))
                headers.extend(_SECURITY_HEADERS)
                message = {**message, "headers": headers}
            await send(message)

        await self.app(scope, receive, send_with_headers)


app.add_middleware(CanonicalHostMiddleware)
app.add_middleware(SecurityHeadersMiddleware)
app.add_middleware(TelemetryMiddleware)


# Include modular domain routers
# A saved sandbox is its owner's alone, on every HTTP route. The game socket checks it itself.
# The shared default board is read-only outside local development, on every HTTP route too.
# `lobby` comes before `games` so /api/games/browse and /mine are not read as a game id.
for http_router in (
    account,
    features,
    lobby,
    games,
    seats,
    participants,
    waiting_room,
    draws,
    orders,
    turns,
    sandbox,
    admin,
    admin_timer,
    admin_units,
    client_errors,
    history,
    maps,
    notification_feed,
    notifications,
    press,
    search,
    stats,
    studio,
    users,
):
    app.include_router(
        http_router.router,
        dependencies=[Depends(saved_sandbox_guard)],
    )
app.include_router(internal.router)
app.include_router(websocket.router)


class CachedStaticFiles(StaticFiles):
    """Static asset file handler with Cache-Control headers for content-hashed bundles."""

    async def get_response(self, path: str, scope):
        response = await super().get_response(path, scope)
        if response.status_code == 200:
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        return response


# Static SPA mounting
STATIC_DIR = os.path.join(os.path.dirname(__file__), "static")
if os.path.exists(STATIC_DIR):
    assets_dir = os.path.join(STATIC_DIR, "assets")
    if os.path.exists(assets_dir):
        app.mount("/assets", CachedStaticFiles(directory=assets_dir), name="assets")

    @app.get("/{full_path:path}")
    async def serve_spa(full_path: str):
        if (
            full_path.startswith("api/")
            or full_path.startswith("ws/")
            or full_path in ("docs", "openapi.json", "redoc")
        ):
            raise HTTPException(status_code=404, detail="Not Found")
        file_path = resolve_static_path(STATIC_DIR, full_path)
        if file_path:
            return FileResponse(file_path, headers={"Cache-Control": "public, max-age=86400"})
        index_file = os.path.join(STATIC_DIR, "index.html")
        if os.path.isfile(index_file):
            return FileResponse(index_file, headers={"Cache-Control": "no-cache, must-revalidate"})
        raise HTTPException(status_code=404, detail="Frontend index.html not found")
