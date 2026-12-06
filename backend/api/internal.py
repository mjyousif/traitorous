"""Internal maintenance endpoints triggered by scheduled database jobs."""

import hmac
import logging
import os
import time
from datetime import datetime, timezone

import services.turn_service as turn_service
from domain.ids import DEFAULT_GAME_ID
from engine.order_utils import turn_label
from engine.phase_timer import has_expired
from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel
from storage import supabase
from storage.store import (
    GAME_SUMMARIES,
    GAMES,
    has_unsaved_work,
    is_private_sandbox,
    resolve_game,
    unload_game_state,
)
from storage.supabase_http import SupabaseUnavailable
from telemetry import emit_telemetry
from ws.connection_manager import manager

logger = logging.getLogger("diplomacy.server")

router = APIRouter(tags=["Internal"])

MAX_TICK_BATCH = 25


class TickDeadlinesResponse(BaseModel):
    """Aggregate counts returned by the internal deadline tick (never exposes room ids or orders)."""

    checked: int
    advanced: int
    skipped: int
    errors: int


def _require_internal_tick_auth(authorization: str | None = Header(default=None)) -> None:
    expected = os.getenv("INTERNAL_TICK_SECRET", "").strip()
    if not expected:
        raise HTTPException(status_code=503, detail="Offline deadline tick is not configured.")
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Unauthorized.")
    token = authorization[len("Bearer ") :].strip()
    if not token or not hmac.compare_digest(token, expected):
        raise HTTPException(status_code=401, detail="Unauthorized.")


def _in_memory_overdue_game_ids(now: float) -> list[str]:
    overdue: list[str] = []
    for gid, game in list(GAMES.items()):
        if gid == DEFAULT_GAME_ID or is_private_sandbox(gid):
            continue
        summary = GAME_SUMMARIES.get(gid)
        if not summary or summary.is_sandbox or summary.status != "active":
            continue
        if has_expired(game.timer, now):
            overdue.append(gid)
    return overdue


@router.post(
    "/api/internal/tick-deadlines",
    response_model=TickDeadlinesResponse,
    summary="Tick Expired Match Deadlines",
    dependencies=[Depends(_require_internal_tick_auth)],
)
async def tick_overdue_deadlines() -> TickDeadlinesResponse:
    """Resolve expired turn deadlines and vote windows for offline active multiplayer matches."""
    now = time.time()
    now_iso = datetime.fromtimestamp(now, tz=timezone.utc).isoformat()

    candidates = _in_memory_overdue_game_ids(now)
    if supabase.is_persistence_enabled():
        try:
            db_ids = await supabase.load_overdue_game_ids(now_iso, limit=MAX_TICK_BATCH)
        except SupabaseUnavailable as ex:
            logger.warning("Failed querying overdue deadlines from Supabase: %s", ex)
            if not candidates:
                raise HTTPException(status_code=503, detail="Database unavailable.") from ex
            db_ids = []
        seen = set(candidates)
        for gid in db_ids:
            if gid not in seen:
                seen.add(gid)
                candidates.append(gid)

    candidates = candidates[:MAX_TICK_BATCH]
    advanced = 0
    skipped = 0
    errors = 0

    for gid in candidates:
        was_loaded = gid in GAMES
        try:
            game = await resolve_game(gid)
        except HTTPException as ex:
            if ex.status_code == 404:
                skipped += 1
            else:
                logger.warning("Could not load overdue game '%s': %s", gid, ex.detail)
                errors += 1
            continue
        except Exception:
            logger.exception("Unexpected error loading overdue game '%s'.", gid)
            errors += 1
            continue

        summary = GAME_SUMMARIES.get(gid)
        if not summary or summary.is_sandbox or summary.status != "active":
            skipped += 1
            if not was_loaded and not manager.has_game_connections(gid):
                unload_game_state(gid)
            continue

        before = (
            turn_label(game),
            game.timer.stage if game.timer else None,
            game.state_revision,
        )
        try:
            await turn_service.tick_timer(game)
        except Exception:
            logger.exception("Offline deadline tick failed for game '%s'.", gid)
            errors += 1
            continue

        after = (
            turn_label(game),
            game.timer.stage if game.timer else None,
            game.state_revision,
        )
        if after != before:
            advanced += 1
        else:
            skipped += 1

        if not was_loaded and not manager.has_game_connections(gid) and not has_unsaved_work(gid):
            unload_game_state(gid)

    checked = len(candidates)
    if checked > 0:
        emit_telemetry(
            "INFO",
            "deadline_tick",
            f"Ticked {checked} overdue game(s): {advanced} advanced, {skipped} skipped, {errors} errors",
            checked=checked,
            advanced=advanced,
            skipped=skipped,
            errors=errors,
        )

    return TickDeadlinesResponse(
        checked=checked,
        advanced=advanced,
        skipped=skipped,
        errors=errors,
    )
