"""The waiting room (issue #292): a new match before its host presses Start.

A match is created in `pregame` status. Players claim and leave seats, but nobody opens the board,
sends orders or press, or runs a clock until the host starts it. Only the host ever starts a game,
so the host role passes to another player when the host leaves before the start.

In a game whose countries are drawn (`GameRules.assignment` `random`, issue #318) a player signs
up instead of claiming a country. A sign-up still holds a seat, the first one free, but that seat
is only a place in the pool: the client shows the pool by name, and Start shuffles the countries
among its players (`draw_countries`). Holding a seat lets leaving, removal, the host passing on,
the chat and the lobby's counts work as in any waiting room.

The rules live here; `api/waiting_room.py` holds the routes and `services/order_guards.py`
refuses turn actions on a game that has not started.
"""

import secrets

from domain.board import PowerId
from domain.game_rules import StartUnlock
from domain.game_state import GameParticipant, MultiplayerGameSummary
from engine.topology.registry import get_topology
from security.creator import is_creator
from storage.supabase_codec import is_valid_uuid

PREGAME = "pregame"

# A player the host has removed this many times cannot rejoin before the start.
REMOVALS_BEFORE_BLOCK = 2


def in_waiting_room(summary: MultiplayerGameSummary | None) -> bool:
    return summary is not None and summary.status == PREGAME


def host_seat(summary: MultiplayerGameSummary) -> GameParticipant | None:
    """The host's own seat, if the host holds one."""
    return next((p for p in summary.participants.values() if is_creator(summary, p.user_id)), None)


def draw_pending(summary: MultiplayerGameSummary | None) -> bool:
    """A waiting room whose countries are still to be drawn: its seats are places in a pool."""
    return in_waiting_room(summary) and summary.rules.draws_countries()


def _in_play(summary: MultiplayerGameSummary) -> list[PowerId]:
    return summary.rules.powers_in_play(get_topology(summary.map_id).powers)


def pool_place(summary: MultiplayerGameSummary, user_id: str) -> PowerId | None:
    """The seat a player signing up to a draw takes: the one they hold, else the first free one.
    None when the pool is full."""
    held = next((p for p, part in summary.participants.items() if part.user_id == user_id), None)
    if held is not None:
        return held
    return next((p for p in _in_play(summary) if p not in summary.participants), None)


def draw_countries(summary: MultiplayerGameSummary) -> None:
    """Deal the countries in play out among the pool, at random, at Start.

    Each player keeps their sign-up (`joined_at`), which is how a message they sent in the waiting
    room still names them once their seat has changed.
    """
    players = list(summary.participants.values())
    countries = _in_play(summary)
    secrets.SystemRandom().shuffle(countries)
    summary.participants = {
        power: part.model_copy(update={"power": power})
        for power, part in zip(countries, players, strict=False)
    }


def start_problem(summary: MultiplayerGameSummary) -> str | None:
    """Why the host cannot start the game yet, or None when Start is open."""
    seated = len(summary.participants)
    if summary.rules.draws_countries():
        total = len(_in_play(summary))
        if seated < total:
            return f"The draw needs a full pool ({seated} of {total} signed up)."
        return None
    if seated < 2:
        return "A game needs at least two players to start."
    if summary.rules.start_unlock == StartUnlock.FULL:
        total = len(_in_play(summary))
        if seated < total:
            return f"This game starts once every country has a player ({seated} of {total})."
    return None


def is_blocked(summary: MultiplayerGameSummary, user_id: str) -> bool:
    """A player the host removed twice stays out until the game starts."""
    return summary.lobby_removals.get(user_id, 0) >= REMOVALS_BEFORE_BLOCK


def record_removal(summary: MultiplayerGameSummary, user_id: str) -> None:
    summary.lobby_removals[user_id] = summary.lobby_removals.get(user_id, 0) + 1


def pass_host_on(summary: MultiplayerGameSummary) -> GameParticipant | None:
    """Make the longest-seated player host when the host no longer holds a seat.

    A player with an account comes before a seat claimed without one. Returns the new host's
    seat, or None when the host is still seated or nobody is left.
    """
    if host_seat(summary) is not None or not summary.participants:
        return None
    heir = min(
        summary.participants.values(),
        key=lambda p: (not is_valid_uuid(p.user_id), p.joined_at),
    )
    summary.creator_id = heir.user_id
    summary.created_by = ""
    return heir
