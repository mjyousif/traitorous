"""FastAPI router for turn history: every resolved phase of a game, with all orders and outcomes."""

from domain.game_state import GameState, TurnHistoryEntry, TurnRecord
from domain.stats import CampaignStatsResponse
from engine.adjudicator.resolver import adjudicate_turn
from engine.topology.registry import get_topology
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from security.auth import AuthUser, get_current_user
from security.passcode import client_address
from security.secrecy import require_own_seat, require_view_access
from storage.completed_stats import campaign_stats
from storage.phases import get_phase_snapshot, list_phase_entries
from storage.store import PRIVATE_SANDBOXES, is_private_sandbox, resolve_game

router = APIRouter(tags=["Turn History"])


async def _resolve_accessible_game(
    game_id: str | None,
    current_user: AuthUser | None,
    passcode: str | None,
    client: str,
    *,
    allow_private_sandbox_owner: bool = False,
) -> GameState:
    """Resolve the current game after verifying view access."""
    if is_private_sandbox(game_id):
        if not allow_private_sandbox_owner or game_id not in PRIVATE_SANDBOXES:
            raise HTTPException(status_code=404, detail="A private sandbox has no shared history.")
        match_id, seat_power = PRIVATE_SANDBOXES[game_id]
        require_own_seat(match_id, seat_power, current_user)
        return await resolve_game(game_id)
    game = await resolve_game(game_id)
    require_view_access(game.game_id, current_user, passcode, client=client)
    return game


@router.get(
    "/api/history",
    response_model=list[TurnHistoryEntry],
    summary="List Resolved Turns",
    description="All resolved phases of a game, oldest first.",
)
async def list_turn_history(
    request: Request,
    game_id: str | None = Query(default=None),
    x_passcode: str | None = Header(default=None),
    current_user: AuthUser | None = Depends(get_current_user),
):
    game = await _resolve_accessible_game(
        game_id,
        current_user,
        x_passcode,
        client_address(request),
        allow_private_sandbox_owner=True,
    )
    return await list_phase_entries(game.game_id)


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
    game_id: str | None = Query(default=None),
    x_passcode: str | None = Header(default=None),
    current_user: AuthUser | None = Depends(get_current_user),
):
    game = await _resolve_accessible_game(
        game_id,
        current_user,
        x_passcode,
        client_address(request),
    )
    return await campaign_stats(game)


@router.get(
    "/api/history/{index}",
    response_model=TurnRecord,
    summary="Get a Resolved Turn",
    description="A resolved phase as it began, with every power's orders and how each one resolved.",
)
async def get_turn_record(
    index: int,
    request: Request,
    game_id: str | None = Query(default=None),
    x_passcode: str | None = Header(default=None),
    current_user: AuthUser | None = Depends(get_current_user),
):
    game = await _resolve_accessible_game(
        game_id,
        current_user,
        x_passcode,
        client_address(request),
        allow_private_sandbox_owner=True,
    )
    snap = await get_phase_snapshot(game.game_id, index)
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
