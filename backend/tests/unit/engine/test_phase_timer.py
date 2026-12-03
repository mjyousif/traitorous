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
