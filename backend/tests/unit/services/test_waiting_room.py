"""The waiting room's rules: when Start opens, who stays out, and who becomes host."""

from domain.game_rules import GameRules, StartUnlock
from domain.game_state import GameParticipant, MultiplayerGameSummary
from services import waiting_room

HOST = "00000000-0000-0000-0000-00000000a11c"
BOB = "00000000-0000-0000-0000-000000000b0b"
CAROL = "00000000-0000-0000-0000-0000000ca201"


def seat(user_id: str, power: str, joined_at: str) -> GameParticipant:
    return GameParticipant(user_id=user_id, power=power, joined_at=joined_at)


def room(*seats: GameParticipant, start_unlock=StartUnlock.TWO_PLAYERS) -> MultiplayerGameSummary:
    return MultiplayerGameSummary(
        game_id="mp_room",
        name="Room",
        status=waiting_room.PREGAME,
        creator_id=HOST,
        created_at="2026-12-07T00:00:00Z",
        participants={s.power: s for s in seats},
        rules=GameRules(start_unlock=start_unlock),
    )


def test_start_needs_two_players():
    alone = room(seat(HOST, "FRANCE", "1"))
    assert waiting_room.start_problem(alone) == "A game needs at least two players to start."
    assert (
        waiting_room.start_problem(room(seat(HOST, "FRANCE", "1"), seat(BOB, "ITALY", "2"))) is None
    )


def test_a_full_table_rule_counts_every_country_on_the_map():
    six = [
        seat(f"seat_{p}", p, str(i))
        for i, p in enumerate(["FRANCE", "ITALY", "ENGLAND", "GERMANY", "AUSTRIA", "RUSSIA"])
    ]
    problem = waiting_room.start_problem(room(*six, start_unlock=StartUnlock.FULL))
    assert problem == "This game starts once every country has a player (6 of 7)."

    full = room(*six, seat("seat_TURKEY", "TURKEY", "7"), start_unlock=StartUnlock.FULL)
    assert waiting_room.start_problem(full) is None


def test_a_second_removal_blocks():
    summary = room(seat(HOST, "FRANCE", "1"))
    waiting_room.record_removal(summary, BOB)
    assert not waiting_room.is_blocked(summary, BOB)
    waiting_room.record_removal(summary, BOB)
    assert waiting_room.is_blocked(summary, BOB)
    assert not waiting_room.is_blocked(summary, CAROL)


def test_the_host_role_stays_while_the_host_is_seated():
    summary = room(seat(HOST, "FRANCE", "1"), seat(BOB, "ITALY", "2"))
    assert waiting_room.pass_host_on(summary) is None
    assert summary.creator_id == HOST


def test_the_host_role_passes_to_the_longest_seated_account():
    summary = room(
        seat("guest_early", "ENGLAND", "2026-12-07T00:00:01Z"),
        seat(CAROL, "ITALY", "2026-12-07T00:00:03Z"),
        seat(BOB, "GERMANY", "2026-12-07T00:00:02Z"),
    )
    heir = waiting_room.pass_host_on(summary)
    assert heir is not None and heir.user_id == BOB
    assert summary.creator_id == BOB


def test_a_seat_without_an_account_hosts_when_nobody_else_is_left():
    summary = room(seat("guest_only", "ENGLAND", "1"))
    waiting_room.pass_host_on(summary)
    assert summary.creator_id == "guest_only"
