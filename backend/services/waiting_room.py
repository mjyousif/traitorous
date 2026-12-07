"""The waiting room (issue #292): a new match before its host presses Start.

A match is created in `pregame` status. Players claim and leave seats, but nobody opens the board,
sends orders or press, or runs a clock until the host starts it. Only the host ever starts a game,
so the host role passes to another player when the host leaves before the start.

The rules live here; `api/waiting_room.py` holds the routes and `services/order_guards.py`
refuses turn actions on a game that has not started.
"""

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


def start_problem(summary: MultiplayerGameSummary) -> str | None:
    """Why the host cannot start the game yet, or None when Start is open."""
    seated = len(summary.participants)
    if seated < 2:
        return "A game needs at least two players to start."
    if summary.rules.start_unlock == StartUnlock.FULL:
        total = len(summary.rules.powers_in_play(get_topology(summary.map_id).powers))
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
