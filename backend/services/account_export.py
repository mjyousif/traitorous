"""A player's own data, as one JSON file (`GET /api/account/export`, #693).

The export holds only what the player could already see in the app, built by the same helpers the
app uses to show it:

- the account, read from Supabase Auth first: a failed read answers 503 before anything else;
- every game the account holds a seat in or hosts (`load_account_games`, which deletion uses);
- for each of their seats, the press that seat reads, exactly as `security.press.feed_for` shows
  it (anonymous authors stay hidden, threads the seat is not in never appear), and the orders the
  seat gave in resolved phases, which every player can read in the turn history;
- the admin actions they took as host, through `sanitize_admin_log`;
- the boards of the sandboxes they saved.

It never holds the turn being played, other players' seats, or another account's email or id.
Any failed read answers 503 rather than a partial file.
"""

from datetime import UTC, datetime

from domain.account_export import (
    AccountExport,
    ExportedAccount,
    ExportedGame,
    ExportedSandbox,
    ExportedSeat,
    ExportedTurnOrders,
)
from domain.game_state import GameParticipant, GameState, MultiplayerGameSummary
from engine.game_over import is_game_over
from fastapi import HTTPException
from security.creator import is_creator
from security.press import feed_for
from security.secrecy import sanitize_admin_log, sanitize_game_state_for_viewer
from services.account_deletion import load_account_games
from storage import supabase
from storage.phases import ensure_history_loaded
from storage.press import press_of
from storage.profiles import PROFILE_META, PROFILE_NAMES, ensure_profile_meta_loaded
from storage.supabase import SupabaseUnavailable

UNAVAILABLE_DETAIL = "Your data could not be read just now, so nothing was exported. Try again."


def _unavailable() -> HTTPException:
    return HTTPException(status_code=503, detail=UNAVAILABLE_DETAIL)


async def _account(user_id: str) -> ExportedAccount:
    try:
        auth_user = await supabase.load_auth_user(user_id)
    except SupabaseUnavailable as ex:
        raise _unavailable() from ex
    await ensure_profile_meta_loaded(user_id)
    meta = PROFILE_META.get(user_id, {})
    metadata = auth_user.get("user_metadata")
    email = auth_user.get("email")
    return ExportedAccount(
        user_id=user_id,
        email=email if isinstance(email, str) and email else None,
        username=PROFILE_NAMES.get(user_id),
        portrait_url=meta.get("avatar_url"),
        created_at=auth_user.get("created_at") or meta.get("created_at"),
        user_metadata=metadata if isinstance(metadata, dict) else {},
    )


def _result(game: GameState, seat: GameParticipant) -> str:
    if seat.surrendered:
        return "surrendered"
    if game.winner == seat.power:
        return "won"
    if seat.power in game.draw_powers:
        return "drew"
    return "lost" if is_game_over(game) else "in_progress"


async def _seat(game: GameState, seat: GameParticipant, is_match: bool) -> ExportedSeat:
    press = []
    if is_match:
        try:
            press = feed_for(await press_of(game.game_id), seat.power)
        except SupabaseUnavailable as ex:
            raise _unavailable() from ex
    # Snapshots are resolved phases only: the turn being played is never among them.
    orders = []
    for snap in await ensure_history_loaded(game.game_id):
        own = [o.model_copy() for o in snap.orders.values() if o.power == seat.power]
        if own:
            orders.append(
                ExportedTurnOrders(season=snap.season, year=snap.year, phase=snap.phase, orders=own)
            )
    return ExportedSeat(
        power=seat.power,
        joined_at=seat.joined_at,
        surrendered=seat.surrendered,
        surrendered_at=seat.surrendered_at,
        hidden_at=seat.hidden_at,
        result=_result(game, seat),
        press=press,
        orders=orders,
    )


async def _game(game: GameState, summary: MultiplayerGameSummary, user_id: str) -> ExportedGame:
    seats = [p for p in summary.participants.values() if p.user_id == user_id]
    is_match = not summary.is_sandbox
    shown_log = sanitize_admin_log(game, (user_id,))
    return ExportedGame(
        game_id=game.game_id,
        name=summary.name,
        map_id=summary.map_id,
        status=summary.status,
        created_at=summary.created_at,
        completed_at=summary.completed_at,
        season=game.season,
        year=game.year,
        phase=game.phase,
        is_private=summary.is_private,
        is_host=is_creator(summary, user_id),
        winner=game.winner,
        draw_powers=list(game.draw_powers),
        rules=game.rules,
        seats=[await _seat(game, seat, is_match) for seat in seats],
        admin_actions=[
            shown
            for entry, shown in zip(game.admin_log, shown_log, strict=True)
            if entry.actor_id == user_id
        ],
    )


def _sandbox(game: GameState, summary: MultiplayerGameSummary) -> ExportedSandbox:
    board = sanitize_game_state_for_viewer(game, viewer_ids=())
    return ExportedSandbox(
        game_id=game.game_id,
        name=summary.name,
        map_id=summary.map_id,
        created_at=summary.created_at,
        season=board.season,
        year=board.year,
        phase=board.phase,
        units=[u.model_copy() for u in board.units],
        ownership=dict(board.ownership),
        orders={k: o.model_copy() for k, o in board.orders.items()},
    )


async def build_account_export(user_id: str) -> AccountExport:
    """Everything of the account `user_id` the player can see. See the module docstring."""
    account = await _account(user_id)
    games = await load_account_games(user_id, unavailable_detail=UNAVAILABLE_DETAIL)
    export = AccountExport(exported_at=datetime.now(UTC).isoformat(), account=account)
    for game, summary in sorted(games, key=lambda pair: pair[1].created_at):
        if summary.is_sandbox and is_creator(summary, user_id):
            export.sandboxes.append(_sandbox(game, summary))
        else:
            export.games.append(await _game(game, summary, user_id))
    return export
