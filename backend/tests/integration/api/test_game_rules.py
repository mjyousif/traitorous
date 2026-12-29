"""Creating a match with the rules picked on the new game page, and keeping them for the game."""

import pytest
from domain.game_rules import GameRules, PressRule
from fastapi.testclient import TestClient
from main import app
from storage.store import GAME_SUMMARIES, GAMES
from tests.integration.api.helpers import _auth_headers

pytestmark = pytest.mark.usefixtures("forget_games_made_by_test")

client = TestClient(app)


def _create(**body):
    payload = {
        "name": "Rules",
        "creator_power": "FRANCE",
        "user_id": "host",
        "email": "host@test.com",
        **body,
    }
    return client.post("/api/games", json=payload)


def test_a_new_match_keeps_the_rules_it_was_created_with():
    res = _create(rules={"press": "public"})
    assert res.status_code == 200, res.text
    summary = res.json()
    gid = summary["game_id"]

    assert summary["rules"] == {
        "press": "public",
        "start_unlock": "two_players",
        "inactive_powers": [],
        "assignment": "choose",
        "starting_forces": "standard",
        "end_year": None,
    }
    assert GAMES[gid].rules == GameRules(press=PressRule.PUBLIC)
    assert GAME_SUMMARIES[gid].rules == GameRules(press=PressRule.PUBLIC)
    loaded = client.get(f"/api/game?game_id={gid}").json()
    assert loaded["state"]["rules"] == {
        "press": "public",
        "start_unlock": "two_players",
        "inactive_powers": [],
        "assignment": "choose",
        "starting_forces": "standard",
        "end_year": None,
    }
    assert loaded["summary"]["rules"] == {
        "press": "public",
        "start_unlock": "two_players",
        "inactive_powers": [],
        "assignment": "choose",
        "starting_forces": "standard",
        "end_year": None,
    }


def test_a_match_created_without_rules_is_a_classic_game():
    res = _create()
    assert res.status_code == 200, res.text
    assert res.json()["rules"] == GameRules().model_dump(mode="json")


def test_an_unknown_rule_value_is_refused():
    assert _create(rules={"press": "whispers"}).status_code == 422


def test_a_private_match_needs_a_passcode():
    res = _create(is_private=True, passcode="   ")
    assert res.status_code == 422
    assert "passcode" in res.json()["detail"]


def test_a_power_the_map_does_not_have_is_refused():
    assert _create(creator_power="ATLANTIS").status_code == 422


def test_the_lobby_lists_a_matchs_rules():
    gid = _create(rules={"press": "none"}).json()["game_id"]
    listed = next(g for g in client.get("/api/games").json() if g["game_id"] == gid)
    assert listed["rules"] == {
        "press": "none",
        "start_unlock": "two_players",
        "inactive_powers": [],
        "assignment": "choose",
        "starting_forces": "standard",
        "end_year": None,
    }


def test_a_rollback_keeps_the_rules():
    gid = _create(rules={"press": "none"}).json()["game_id"]
    joined = client.post(
        f"/api/games/{gid}/join",
        json={"power": "GERMANY", "user_id": "bob", "email": "bob@test.com"},
    )
    assert joined.status_code == 200, joined.text
    assert client.post(f"/api/adjudicate?game_id={gid}", headers=_auth_headers()).status_code == 200
    assert GAMES[gid].season == "Fall"

    res = client.post(f"/api/admin/rollback?game_id={gid}", headers=_auth_headers())

    assert res.status_code == 200, res.text
    assert GAMES[gid].season == "Spring"
    assert GAMES[gid].rules == GameRules(press=PressRule.NONE)
    assert GAME_SUMMARIES[gid].rules == GameRules(press=PressRule.NONE)


def test_a_scenario_reset_keeps_the_rules():
    gid = _create(rules={"press": "public"}).json()["game_id"]

    res = client.post(
        f"/api/scenario?game_id={gid}",
        json={"scenario_id": "standard_1901"},
        headers=_auth_headers(),
    )

    assert res.status_code == 200, res.text
    assert GAMES[gid].rules == GameRules(press=PressRule.PUBLIC)
