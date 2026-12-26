"""FastAPI router for turn history: every resolved phase of a game, with all orders and outcomes."""

from collections.abc import Callable

from domain.game_state import GameState, TurnHistoryEntry, TurnRecord
from domain.stats import CampaignStatsResponse
from engine.adjudicator.resolver import adjudicate_turn
from engine.topology.registry import get_topology
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from security.auth import AuthUser, get_current_user
from security.deps import require_game_viewer
from security.passcode import client_address
from security.secrecy import require_own_seat
from storage.completed_stats import campaign_stats
from storage.phases import get_phase_snapshot, list_phase_entries
from storage.store import GAMES, PRIVATE_SANDBOXES, is_private_sandbox, resolve_game

router = APIRouter(tags=["Turn History"])


async def _resolve_accessible_game(
    game_id: str | None,
    current_user: AuthUser | None,
    passcode: str | None,
    client: str,
    *,
    allow_private_sandbox_owner: bool = False,
) -> tuple[GameState, Callable[[], None]]:
    """Resolve the current game after verifying view access, returning a post-await reverifier."""
    if is_private_sandbox(game_id):
        if not allow_private_sandbox_owner or game_id not in PRIVATE_SANDBOXES:
            raise HTTPException(status_code=404, detail="A private sandbox has no shared history.")
        match_id, seat_power = PRIVATE_SANDBOXES[game_id]
        require_own_seat(match_id, seat_power, current_user)
        game = await resolve_game(game_id)

        def _reverify_private() -> None:
            if game.game_id not in PRIVATE_SANDBOXES or game.game_id not in GAMES:
                raise HTTPException(
                    status_code=404, detail="A private sandbox has no shared history."
                )
            live_match_id, live_power = PRIVATE_SANDBOXES[game.game_id]
            require_own_seat(live_match_id, live_power, current_user)

        return game, _reverify_private

    if game_id is None:
        raise HTTPException(status_code=422, detail="game_id is required.")
    viewer = await require_game_viewer(game_id, current_user, passcode, client=client)
    return viewer.game, lambda: viewer.reverify() and None


@router.get(
    "/api/history",
    response_model=list[TurnHistoryEntry],
    summary="List Resolved Turns",
    description="All resolved phases of a game, oldest first.",
)
async def list_turn_history(
    request: Request,
    game_id: str = Query(),
    x_passcode: str | None = Header(default=None),
    current_user: AuthUser | None = Depends(get_current_user),
):
    game, reverify = await _resolve_accessible_game(
        game_id,
        current_user,
        x_passcode,
        client_address(request),
        allow_private_sandbox_owner=True,
    )
    entries = await list_phase_entries(game.game_id)
    reverify()
    return entries


@router.get(
    "/api/history/stats",
    response_model=CampaignStatsResponse,
    summary="Get Campaign Statistics & War Ledger",
    description=(
        "Per-power tactical, diplomatic, and logistics statistics derived strictly from resolved "
        "turns. A won match's ledger is read from its stored stats record."
    ),
)
async def get_campaign_stats(
    request: Request,
    game_id: str = Query(),
    x_passcode: str | None = Header(default=None),
    current_user: AuthUser | None = Depends(get_current_user),
):
    game, reverify = await _resolve_accessible_game(
        game_id,
        current_user,
        x_passcode,
        client_address(request),
    )
    stats = await campaign_stats(game)
    reverify()
    return stats


@router.get(
    "/api/history/{index}",
    response_model=TurnRecord,
    summary="Get a Resolved Turn",
    description="A resolved phase as it began, with every power's orders and how each one resolved.",
)
async def get_turn_record(
    index: int,
    request: Request,
    game_id: str = Query(),
    x_passcode: str | None = Header(default=None),
    current_user: AuthUser | None = Depends(get_current_user),
):
    game, reverify = await _resolve_accessible_game(
        game_id,
        current_user,
        x_passcode,
        client_address(request),
        allow_private_sandbox_owner=True,
    )
    snap = await get_phase_snapshot(game.game_id, index)
    reverify()
    if snap is None:
        raise HTTPException(status_code=404, detail=f"No resolved turn at index {index}.")
    if snap.phase == "Admin" and snap.admin_resolution is not None:
        resolution = snap.admin_resolution
    else:
        # Adjudication is deterministic, so this is exactly how the phase resolved.
        resolution = adjudicate_turn(
            snap.units,
            snap.orders,
            snap.ownership,
            snap.season,
            snap.year,
            snap.phase,
            retreats=snap.retreats,
            topology=get_topology(snap.map_id),
        )
    return TurnRecord(
        index=index,
        season=snap.season,
        year=snap.year,
        phase=snap.phase,
        units=snap.units,
        orders=snap.orders,
        ownership=snap.ownership,
        builds=snap.builds,
        retreats=snap.retreats,
        resolution=resolution,
    )
