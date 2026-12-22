"""Which seats `join` hands out once a match has started or finished."""

import pytest
from fastapi.testclient import TestClient
from main import app
from storage.store import GAME_SUMMARIES, GAMES
from tests.integration.security.helpers import alice_headers, auth_headers, bob_headers

client = TestClient(app)
pytestmark = pytest.mark.usefixtures("forget_games_made_by_test")


def _join(gid: str, power: str, headers: dict):
    return client.post(f"/api/games/{gid}/join", json={"power": power}, headers=headers)


@pytest.fixture
def match() -> str:
    """Alice plays France and Bob plays Germany in a started match."""
    created = client.post(
        "/api/games", json={"name": "Seats", "creator_power": "FRANCE"}, headers=alice_headers()
    )
    assert created.status_code == 200
    gid = created.json()["game_id"]
    assert _join(gid, "GERMANY", bob_headers()).status_code == 200
    GAME_SUMMARIES[gid].status = "active"
    return gid


def _finish(gid: str) -> None:
    GAMES[gid].winner = "FRANCE"
    GAME_SUMMARIES[gid].status = "completed"


def test_an_empty_seat_of_a_finished_match_cannot_be_taken(match):
    _finish(match)

    for headers in (auth_headers("carol", "carol@test.com"), bob_headers()):
        assert _join(match, "ITALY", headers).status_code == 409

    assert set(GAME_SUMMARIES[match].participants) == {"FRANCE", "GERMANY"}


def test_a_player_can_reenter_their_own_seat_in_a_finished_match(match):
    _finish(match)

    assert _join(match, "GERMANY", bob_headers()).status_code == 200
    assert set(GAME_SUMMARIES[match].participants) == {"FRANCE", "GERMANY"}


def test_a_started_match_with_one_player_left_still_refuses_a_change_of_seat(match):
    left = client.post(
        f"/api/games/{match}/surrender", json={"power": "GERMANY"}, headers=bob_headers()
    )
    assert left.status_code == 200
    assert GAME_SUMMARIES[match].status == "waiting"

    assert _join(match, "ITALY", alice_headers()).status_code == 409
    assert set(GAME_SUMMARIES[match].participants) == {"FRANCE"}
    assert _join(match, "FRANCE", alice_headers()).status_code == 200


def test_a_player_can_change_seats_in_the_waiting_room(match):
    GAME_SUMMARIES[match].status = "pregame"

    assert _join(match, "ITALY", bob_headers()).status_code == 200
    assert set(GAME_SUMMARIES[match].participants) == {"FRANCE", "ITALY"}
