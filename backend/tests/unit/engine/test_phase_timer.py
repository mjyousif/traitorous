"""The clock's pure rules: counting votes and how many players an extension needs."""

import pytest
from domain.game_state import PhaseTimer, TimerStage
from engine.phase_timer import (
    tally_votes,
)

ALL_POWERS = ["FRANCE", "ENGLAND", "GERMANY", "ITALY", "AUSTRIA", "RUSSIA", "TURKEY"]


@pytest.mark.parametrize(
    "votes, expected",
    [
        ({}, "pause"),
        ({"FRANCE": "15"}, "15"),
        # Most votes wins without needing more than half of them.
        (
            {
                "FRANCE": "15",
                "ENGLAND": "15",
                "GERMANY": "15",
                "ITALY": "20",
                "AUSTRIA": "20",
                "RUSSIA": "30",
                "TURKEY": "30",
            },
            "15",
        ),
        # Ties go to the longer option.
        ({"FRANCE": "15", "ENGLAND": "20"}, "20"),
        ({"FRANCE": "20", "ENGLAND": "30"}, "30"),
        ({"FRANCE": "30", "ENGLAND": "pause"}, "pause"),
    ],
)
def test_tally_votes(votes, expected):
    assert tally_votes(votes) == expected


@pytest.mark.parametrize(
    "players, needed", [(7, 5), (6, 5), (5, 4), (4, 3), (3, 3), (2, 2), (1, 1)]
)
def test_extension_scales_with_players(players, needed):
    timer = PhaseTimer(stage=TimerStage.RUNNING, players=list(ALL_POWERS[:players]))
    assert timer.extensions_needed == needed


def test_remaining_seconds_never_rounds_down_to_zero_before_deadline(monkeypatch):
    import domain.game_state as gs

    now = 1_700_000_000.0
    monkeypatch.setattr(gs.time, "time", lambda: now)

    # Even 10 ms left must stay >= 0.1 so clients do not fire expiry early.
    almost_done = PhaseTimer(stage=TimerStage.RUNNING, deadline=now + 0.01)
    assert almost_done.remaining_seconds == 0.1

    # Rounds up to next tenth rather than down.
    partial = PhaseTimer(stage=TimerStage.RUNNING, deadline=now + 1.02)
    assert partial.remaining_seconds == 1.1

    # At or past deadline returns 0.0.
    expired = PhaseTimer(stage=TimerStage.RUNNING, deadline=now)
    assert expired.remaining_seconds == 0.0
    past = PhaseTimer(stage=TimerStage.RUNNING, deadline=now - 0.5)
    assert past.remaining_seconds == 0.0
