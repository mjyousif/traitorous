"""A match played without some countries (`GameRules.inactive_powers`, issue #551)."""

import pytest
from domain.game_rules import GameRules
from engine.topology.registry import get_topology
from fastapi.testclient import TestClient
from main import app
from storage.lobby import open_powers, to_row
from storage.store import GAME_SUMMARIES, GAMES
from tests.integration.api.helpers import _auth_headers

pytestmark = pytest.mark.usefixtures("forget_games_made_by_test")

client = TestClient(app)
OUT = ["ITALY", "GERMANY"]


def _create(**body):
    payload = {
        "name": "Five Powers",
        "creator_power": "FRANCE",
        "user_id": "host",
        "email": "host@test.com",
        **body,
    }
    return client.post("/api/games", json=payload)


def _five_power_game() -> str:
    res = _create(rules={"inactive_powers": OUT})
    assert res.status_code == 200, res.text
    return res.json()["game_id"]


def test_countries_left_out_start_with_no_units_and_neutral_centres():
    gid = _five_power_game()
    game = GAMES[gid]
    topo = get_topology(game.map_id)

    assert not [u for u in game.units if u.power in OUT]
    assert not [o for o in game.orders.values() if o.power in OUT]
    assert not [p for p, owner in game.ownership.items() if owner in OUT]
    # Their home centres are still supply centres, now owned by nobody.
    for prov in ("ROM", "NAP", "VEN", "BER", "MUN", "KIE"):
        assert topo.provinces[prov].is_supply_center
        assert prov not in game.ownership
    # The countries in play keep their starting forces.
    assert {u.power for u in game.units} == {"AUSTRIA", "ENGLAND", "FRANCE", "RUSSIA", "TURKEY"}
    assert game.rules.inactive_powers == OUT


@pytest.mark.parametrize(
    "body",
    [{"map_id": "ancient_greece", "creator_power": "ATHENS"}, {"rules": {"inactive_powers": OUT}}],
)
def test_a_summary_names_how_many_countries_the_match_plays_with(body):
    gid = _create(**body).json()["game_id"]
    res = client.get("/api/games/mine", headers=_auth_headers("host"))
    assert {g["game_id"]: g["max_players"] for g in res.json()}[gid] == 5


def test_a_country_left_out_cannot_be_joined():
    gid = _five_power_game()
    res = client.post(
        f"/api/games/{gid}/join",
        json={"power": "ITALY", "user_id": "bob", "email": "bob@test.com"},
    )
    assert res.status_code == 409
    assert "sits out" in res.json()["detail"]
    assert "ITALY" not in GAME_SUMMARIES[gid].participants


def test_the_lobby_counts_only_countries_in_play_as_open_seats():
    gid = _five_power_game()
    summary = GAME_SUMMARIES[gid]
    assert open_powers(summary) == ["ENGLAND", "AUSTRIA", "RUSSIA", "TURKEY"]
    row = to_row(summary)
    assert row.claimed_powers == ["FRANCE"]
    assert set(row.open_powers).isdisjoint(OUT)

    browse = client.get("/api/games/browse?seats=open&countries=ITALY").json()
    assert gid not in [g["game_id"] for g in browse["games"]]


@pytest.mark.parametrize(
    ("inactive", "fragment"),
    [
        (["ATLANTIS"], "not a country"),
        (["ITALY", "ITALY"], "more than once"),
        (["FRANCE"], "must play"),
        (["ENGLAND", "GERMANY", "ITALY", "AUSTRIA", "RUSSIA", "TURKEY"], "two countries"),
    ],
)
def test_a_left_out_list_the_map_cannot_hold_is_refused(inactive, fragment):
    res = _create(rules={"inactive_powers": inactive})
    assert res.status_code == 422
    assert fragment in res.json()["detail"]


def test_two_countries_are_enough():
    others = ["ENGLAND", "GERMANY", "ITALY", "AUSTRIA", "RUSSIA"]
    res = _create(rules={"inactive_powers": others})
    assert res.status_code == 200, res.text
    assert {u.power for u in GAMES[res.json()["game_id"]].units} == {"FRANCE", "TURKEY"}


def test_the_match_never_waits_on_a_country_left_out():
    gid = _five_power_game()
    joined = client.post(
        f"/api/games/{gid}/join",
        json={"power": "ENGLAND", "user_id": "bob", "email": "bob@test.com"},
    )
    assert joined.status_code == 200, joined.text
    from engine.order_utils import get_required_finalizing_powers

    required = get_required_finalizing_powers(GAMES[gid], GAME_SUMMARIES[gid])
    assert sorted(required) == ["ENGLAND", "FRANCE"]


def test_a_scenario_reset_leaves_the_same_countries_out():
    gid = _five_power_game()
    res = client.post(
        f"/api/scenario?game_id={gid}",
        json={"scenario_id": "standard_1901"},
        headers=_auth_headers(),
    )
    assert res.status_code == 200, res.text
    assert not [u for u in GAMES[gid].units if u.power in OUT]
    assert GAMES[gid].rules.inactive_powers == OUT


def test_a_game_saved_before_the_option_plays_every_country():
    stored = GameRules.model_validate({"press": "full"})
    assert stored.inactive_powers == []
    assert stored.powers_in_play(["FRANCE", "ITALY"]) == ["FRANCE", "ITALY"]
