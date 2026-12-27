"""FastAPI router for turn history: every resolved phase of a game, with all orders and outcomes."""

from domain.game_state import TurnHistoryEntry, TurnRecord
from domain.stats import CampaignStatsResponse
from engine.adjudicator.resolver import adjudicate_turn
from engine.topology.registry import get_topology
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from security.auth import AuthUser, get_current_user
from security.deps import ViewerAccess, require_game_viewer
from security.passcode import client_address
from storage.completed_stats import campaign_stats
from storage.phases import get_phase_snapshot, list_phase_entries
from storage.store import PRIVATE_SANDBOXES, is_private_sandbox

router = APIRouter(tags=["Turn History"])


async def _require_history_viewer(
    game_id: str,
    current_user: AuthUser | None,
    passcode: str | None,
    client: str,
    *,
    allow_private_sandbox_owner: bool = False,
) -> ViewerAccess:
    """Resolve `game_id` and enforce view/private-sandbox access with post-await reverification."""
    if is_private_sandbox(game_id) and (
        not allow_private_sandbox_owner or game_id not in PRIVATE_SANDBOXES
    ):
        raise HTTPException(status_code=404, detail="A private sandbox has no shared history.")
    return await require_game_viewer(
        game_id,
        current_user,
        passcode,
        client=client,
        allow_private_sandbox_owner=allow_private_sandbox_owner,
    )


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
    viewer = await _require_history_viewer(
        game_id,
        current_user,
        x_passcode,
        client_address(request),
        allow_private_sandbox_owner=True,
    )
    entries = await list_phase_entries(viewer.game.game_id)
    viewer.reverify()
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
    viewer = await _require_history_viewer(
        game_id,
        current_user,
        x_passcode,
        client_address(request),
    )
    stats = await campaign_stats(viewer.game)
    viewer.reverify()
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
    viewer = await _require_history_viewer(
        game_id,
        current_user,
        x_passcode,
        client_address(request),
        allow_private_sandbox_owner=True,
    )
    snap = await get_phase_snapshot(viewer.game.game_id, index)
    viewer.reverify()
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
