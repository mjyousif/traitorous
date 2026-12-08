"""Players pick their own starting forces in a Setup turn (issue #293).

The board starts empty in Winter 1900 Adjustments: every country owes a build per home centre.
A player builds an army or fleet in each, or waives one; a centre nobody decided gets the map's
usual unit. The picks stay secret until the turn resolves.
"""

import pytest
from storage.store import GAMES
from tests.integration.api.test_waiting_room import DAVE_ID, headers, join, new_game, start
from tests.integration.security.helpers import ALICE_ID, BOB_ID, client

pytestmark = [pytest.mark.waiting_room, pytest.mark.usefixtures("forget_games_made_by_test")]


def setup_game(**rules) -> str:
    """Alice (France) hosts a Setup game; Bob (Germany) joins; Alice starts it."""
    gid = new_game({"starting_forces": "choose", **rules})
    assert join(gid, BOB_ID).status_code == 200
    assert start(gid).status_code == 200, start(gid).text
    return gid


def build(gid: str, user_id: str, power: str, home: str, unit_type: str, **extra):
    order = {
        "unit_id": f"BUILD_{power}_{home}",
        "power": power,
        "unit_type": unit_type,
        "origin": home,
        "order_type": "BUILD",
        "is_explicit": True,
        **extra,
    }
    return client.post(f"/api/order?game_id={gid}", json={"order": order}, headers=headers(user_id))


def waive(gid: str, user_id: str, power: str, home: str):
    order = {
        "unit_id": f"BUILD_{power}_{home}",
        "power": power,
        "unit_type": "A",
        "origin": home,
        "order_type": "WAIVE",
        "is_explicit": True,
    }
    return client.post(f"/api/order?game_id={gid}", json={"order": order}, headers=headers(user_id))


def finalize(gid: str, user_id: str, power: str):
    return client.post(
        f"/api/finalize?game_id={gid}",
        json={"power": power, "force": True},
        headers=headers(user_id),
    )


def units_at(gid: str) -> dict[str, str]:
    return {u.province: u.unit_type.value for u in GAMES[gid].units}


def test_a_setup_game_starts_with_an_empty_board_and_a_build_per_home_centre():
    gid = setup_game()
    game = GAMES[gid]
    assert (game.season, game.year, game.phase) == ("Winter", 1900, "Adjustments")
    assert game.units == []
    assert game.builds["FRANCE"]["count"] == 3
    assert sorted(game.builds["FRANCE"]["homes"]) == ["BRE", "MAR", "PAR"]
    assert "BUILD_FRANCE_BRE" in game.orders
    # Countries nobody holds still owe their builds, so they get their usual units.
    assert game.builds["TURKEY"]["count"] == 3


def test_picks_unpicked_centres_and_waives_resolve_together_into_spring():
    gid = setup_game()
    # France: fleets in Marseilles and Brest, waives Paris.
    assert build(gid, ALICE_ID, "FRANCE", "MAR", "F").status_code == 200
    assert build(gid, ALICE_ID, "FRANCE", "BRE", "F").status_code == 200
    assert waive(gid, ALICE_ID, "FRANCE", "PAR").status_code == 200
    # Germany picks one army in Kiel and leaves the rest undecided.
    assert build(gid, BOB_ID, "GERMANY", "KIE", "A").status_code == 200

    assert finalize(gid, ALICE_ID, "FRANCE").status_code == 200
    # Finalizing seals Germany's undecided centres as their usual units, not as waives.
    assert finalize(gid, BOB_ID, "GERMANY").status_code == 200

    game = GAMES[gid]
    assert (game.season, game.year, game.phase) == ("Spring", 1901, "Movement")
    on_board = units_at(gid)
    assert on_board["MAR"] == "F" and on_board["BRE"] == "F"
    assert "PAR" not in on_board  # waived
    assert on_board["KIE"] == "A"  # Germany's pick (usually a fleet)
    assert on_board["BER"] == "A" and on_board["MUN"] == "A"  # undecided: usual units
    # Turkey has no player: its usual start.
    assert on_board["ANK"] == "F" and on_board["CON"] == "A" and on_board["SMY"] == "A"


def test_a_player_never_sees_another_players_picks_before_the_turn_resolves():
    gid = setup_game()
    assert build(gid, BOB_ID, "GERMANY", "KIE", "A").status_code == 200

    seen = client.get(f"/api/game?game_id={gid}", headers=headers(ALICE_ID)).json()["state"]
    slot = seen["orders"]["BUILD_GERMANY_KIE"]
    assert slot["order_type"] == "WAIVE" and not slot["is_explicit"]
    # Bob sees his own pick.
    own = client.get(f"/api/game?game_id={gid}", headers=headers(BOB_ID)).json()["state"]
    assert own["orders"]["BUILD_GERMANY_KIE"]["order_type"] == "BUILD"


def test_a_fleet_cannot_be_built_inland_or_on_a_coast_the_centre_lacks():
    gid = new_game({"starting_forces": "choose", "inactive_powers": []})
    assert join(gid, DAVE_ID, "RUSSIA").status_code == 200
    assert start(gid).status_code == 200
    assert build(gid, ALICE_ID, "FRANCE", "PAR", "F").status_code == 422
    res = build(gid, DAVE_ID, "RUSSIA", "STP", "F", origin_coast="EC")
    assert res.status_code == 422
    ok = build(gid, DAVE_ID, "RUSSIA", "STP", "F", origin_coast="NC")
    assert ok.status_code == 200, ok.text


def test_setup_combines_with_countries_left_out_and_a_random_draw():
    gid = new_game(
        {
            "starting_forces": "choose",
            "assignment": "random",
            "inactive_powers": ["ITALY", "AUSTRIA", "RUSSIA", "TURKEY", "ENGLAND"],
        }
    )
    game = GAMES[gid]
    assert game.phase == "Adjustments"
    assert set(game.builds) >= {"FRANCE", "GERMANY"}
    assert game.builds.get("ITALY", {}).get("count", 0) == 0
    assert join(gid, ALICE_ID).status_code == 200
    assert join(gid, BOB_ID).status_code == 200
    assert start(gid).status_code == 200, start(gid).text
    assert GAMES[gid].phase == "Adjustments"


def test_the_clock_runs_the_setup_turn_at_the_builds_length():
    gid = new_game({"starting_forces": "choose"})
    assert join(gid, BOB_ID).status_code == 200
    GAMES[gid].timer_settings.mode = "long"
    assert start(gid).status_code == 200
    timer = GAMES[gid].timer
    assert timer is not None
    assert timer.minutes == GAMES[gid].timer_settings.adjustment_minutes


def test_a_classic_game_still_starts_in_spring_with_the_usual_units():
    gid = new_game()
    game = GAMES[gid]
    assert (game.season, game.year, game.phase) == ("Spring", 1901, "Movement")
    assert len(game.units) == 22
