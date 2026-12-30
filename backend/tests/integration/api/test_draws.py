"""Draws: every power still in the game agrees to end it together (#613)."""

import asyncio

import pytest
from domain.game_state import PhaseTimer, TimerStage
from engine.topology.provinces import PROVINCES
from services.turn_service import execute_adjudication
from storage.store import GAME_SUMMARIES, GAMES
from tests.integration.api.helpers import _auth_headers, _new_game, _order_payload, client

pytestmark = pytest.mark.usefixtures("forget_games_made_by_test")

SUPPLY_CENTERS = sorted(p.id for p in PROVINCES.values() if p.is_supply_center)


def _headers(user: str) -> dict[str, str]:
    return _auth_headers(user, f"{user}@test.com")


def _join(gid: str, power: str, user: str) -> None:
    res = client.post(
        f"/api/games/{gid}/join",
        json={"power": power, "user_id": user, "display_name": user.title()},
        headers=_headers(user),
    )
    assert res.status_code == 200, res.text


def _three_player_game(france: int = 9, england: int = 9) -> str:
    """France (host), England (bob) and Turkey (carol), with France and England holding the
    given numbers of centers and Turkey the rest."""
    gid = _new_game("FRANCE")
    _join(gid, "ENGLAND", "bob")
    _join(gid, "TURKEY", "carol")
    game = GAMES[gid]
    owners = ["FRANCE"] * france + ["ENGLAND"] * england
    owners += ["TURKEY"] * (len(SUPPLY_CENTERS) - len(owners))
    game.ownership = dict(zip(SUPPLY_CENTERS, owners, strict=True))
    return gid


def _propose(gid: str, user: str = "host", power: str = "FRANCE", powers=()):
    return client.post(
        f"/api/games/{gid}/draw/propose",
        json={"power": power, "powers": list(powers)},
        headers=_headers(user),
    )


def _respond(gid: str, verb: str, user: str, power: str):
    return client.post(
        f"/api/games/{gid}/draw/{verb}", json={"power": power}, headers=_headers(user)
    )


def _eliminate(gid: str, power: str) -> None:
    """Take every center and unit from `power`, as if it had been knocked out."""
    game = GAMES[gid]
    game.units = [u for u in game.units if u.power != power]
    for center, owner in list(game.ownership.items()):
        if owner == power:
            game.ownership[center] = "FRANCE"


def test_a_draw_is_shared_by_every_power_still_in_the_game():
    # France and England hold few centers: a majority no longer matters, only agreement.
    gid = _three_player_game(france=3, england=3)
    res = _propose(gid)
    assert res.status_code == 200, res.text
    proposal = res.json()["draw_proposal"]
    assert sorted(proposal["powers"]) == ["ENGLAND", "FRANCE", "TURKEY"]
    assert proposal["accepted"] == ["FRANCE"]


def test_a_draw_that_leaves_a_remaining_power_out_is_refused():
    gid = _three_player_game(france=17, england=17)
    res = _propose(gid, powers=("ENGLAND",))
    assert res.status_code == 422
    assert "Ottoman" in res.json()["detail"]
    assert GAMES[gid].draw_proposal is None
    # Naming everyone is the same as naming no one.
    assert _propose(gid, powers=("ENGLAND", "TURKEY")).status_code == 200


def test_unseated_eliminated_and_surrendered_powers_have_no_vote():
    gid = _three_player_game()
    # Germany has no player: it is not part of the draw and cannot be named into one.
    assert _propose(gid, powers=("ENGLAND", "TURKEY", "GERMANY")).status_code == 422
    _eliminate(gid, "TURKEY")
    res = _propose(gid)
    assert res.status_code == 200, res.text
    assert sorted(res.json()["draw_proposal"]["powers"]) == ["ENGLAND", "FRANCE"]


def test_a_draw_needs_two_powers_still_in_the_game():
    gid = _three_player_game()
    _eliminate(gid, "TURKEY")
    _eliminate(gid, "ENGLAND")
    res = _propose(gid)
    assert res.status_code == 422
    assert "at least two" in res.json()["detail"]


def test_only_the_seat_holder_can_propose_for_a_power():
    gid = _three_player_game()
    assert _propose(gid, user="bob", power="FRANCE").status_code == 403
    assert _propose(gid, user="outsider", power="FRANCE").status_code == 403
    assert GAMES[gid].draw_proposal is None


def test_the_proposal_is_public_and_only_members_answer_it():
    gid = _three_player_game()
    res = _propose(gid)
    assert res.status_code == 200, res.text
    proposal = res.json()["draw_proposal"]
    assert proposal["accepted"] == ["FRANCE"]

    # A spectator sees it, but only a seat holder answers for a power.
    seen = client.get(f"/api/game?game_id={gid}", headers=_headers("outsider")).json()["state"]
    assert seen["draw_proposal"]["proposer"] == "FRANCE"
    assert _respond(gid, "accept", "outsider", "ENGLAND").status_code == 403
    assert _respond(gid, "decline", "carol", "ENGLAND").status_code == 403
    # One proposal at a time.
    assert _propose(gid, user="bob", power="ENGLAND").status_code == 409


def test_one_decline_withdraws_the_draw():
    gid = _three_player_game()
    assert _propose(gid).status_code == 200
    res = _respond(gid, "decline", "bob", "ENGLAND")
    assert res.status_code == 200
    assert res.json()["draw_proposal"] is None
    assert GAMES[gid].draw_powers == []
    assert _respond(gid, "accept", "bob", "ENGLAND").status_code == 409


def test_any_one_remaining_power_can_decline():
    gid = _three_player_game(france=17, england=17)  # Turkey holds nothing but its units
    _eliminate(gid, "TURKEY")
    GAMES[gid].units.append(
        next(u for u in GAMES[gid].units if u.power == "FRANCE").model_copy(
            update={"power": "TURKEY", "province": "SYR"}
        )
    )
    assert _propose(gid).status_code == 200
    assert _respond(gid, "accept", "bob", "ENGLAND").status_code == 200
    res = _respond(gid, "decline", "carol", "TURKEY")
    assert res.status_code == 200
    assert res.json()["draw_proposal"] is None
    assert GAMES[gid].draw_powers == []


def test_when_every_member_accepts_the_game_ends_in_a_draw():
    gid = _three_player_game()
    game = GAMES[gid]
    game.timer = PhaseTimer(
        duration_seconds=3600,
        stage=TimerStage.RUNNING,
        players=["FRANCE", "ENGLAND", "TURKEY"],
        deadline=9999999999.0,
    )
    assert _propose(gid).status_code == 200
    res = _respond(gid, "accept", "bob", "ENGLAND")
    assert res.status_code == 200, res.text
    # Turkey has not answered yet, so the draw is still on the table.
    assert res.json()["draw_proposal"]["accepted"] == ["FRANCE", "ENGLAND"]
    assert res.json()["draw_powers"] == []
    res = _respond(gid, "accept", "carol", "TURKEY")
    assert res.status_code == 200, res.text
    body = res.json()

    assert sorted(body["draw_powers"]) == ["ENGLAND", "FRANCE", "TURKEY"]
    assert body["draw_proposal"] is None
    assert body["winner"] is None
    assert body["preview"] is None
    assert game.timer is None
    summary = GAME_SUMMARIES[gid]
    assert summary.status == "completed"
    assert sorted(summary.draw_powers) == ["ENGLAND", "FRANCE", "TURKEY"]
    assert summary.completed_at is not None

    # Over, like a solo win: no orders, no lobby listing, no second draw.
    assert (
        client.post(
            f"/api/order?game_id={gid}",
            json={"order": _order_payload()},
            headers=_headers("host"),
        ).status_code
        == 409
    )
    assert all(g["game_id"] != gid for g in client.get("/api/games").json())
    assert _propose(gid).status_code == 409
    assert (
        client.post(f"/api/games/{gid}/acknowledge-game-over", headers=_headers("carol"))
    ).status_code == 200


def test_leaving_a_drawn_game_keeps_the_seat():
    gid = _three_player_game()
    _propose(gid)
    _respond(gid, "accept", "bob", "ENGLAND")
    _respond(gid, "accept", "carol", "TURKEY")
    res = client.post(
        f"/api/games/{gid}/hide",
        json={"power": "TURKEY", "user_id": "carol"},
        headers=_headers("carol"),
    )
    assert res.status_code == 200, res.text
    part = GAME_SUMMARIES[gid].participants["TURKEY"]
    assert part.hidden_at is not None
    assert gid in GAMES


def test_a_proposal_lapses_when_the_phase_resolves():
    gid = _three_player_game()
    assert _propose(gid).status_code == 200
    asyncio.run(execute_adjudication(GAMES[gid]))
    assert GAMES[gid].draw_proposal is None
    assert _respond(gid, "accept", "bob", "ENGLAND").status_code == 409


def test_a_draw_is_withdrawn_on_the_last_accept_if_a_new_player_sat_down():
    gid = _three_player_game()
    assert _propose(gid).status_code == 200
    # Germany is seated before the others answer: it never had a say in this draw.
    _join(gid, "GERMANY", "dave")
    assert _respond(gid, "accept", "bob", "ENGLAND").status_code == 200
    res = _respond(gid, "accept", "carol", "TURKEY")
    assert res.status_code == 409
    assert "German" in res.json()["detail"]
    game = GAMES[gid]
    assert game.draw_proposal is None
    assert game.draw_powers == []


def test_a_member_surrendering_drops_the_proposal():
    gid = _three_player_game()
    assert _propose(gid).status_code == 200
    res = client.post(
        f"/api/games/{gid}/surrender",
        json={"power": "ENGLAND", "user_id": "bob", "leave": False},
        headers=_headers("bob"),
    )
    assert res.status_code == 200, res.text
    assert GAMES[gid].draw_proposal is None


def test_no_draws_in_a_sandbox():
    res = client.post("/api/games/solo-sandbox", headers=_headers("host"))
    assert res.status_code == 200, res.text
    gid = res.json()["state"]["game_id"]
    assert _propose(gid).status_code in (403, 409)


def test_proposing_a_draw_creates_a_private_press_thread():
    gid = _three_player_game()
    assert _propose(gid).status_code == 200
    bob_feed = client.get(f"/api/press?game_id={gid}", headers=_headers("bob")).json()
    messages = [m for m in bob_feed["messages"] if m.get("draw_powers")]
    assert len(messages) == 1
    assert messages[0]["sender"] == "FRANCE"
    assert sorted(messages[0]["recipients"]) == ["ENGLAND", "TURKEY"]
    assert sorted(messages[0]["draw_powers"]) == ["ENGLAND", "FRANCE", "TURKEY"]

    # A power with no vote (Germany, unseated until now) never sees the private draw thread.
    _join(gid, "GERMANY", "dave")
    dave_feed = client.get(f"/api/press?game_id={gid}", headers=_headers("dave")).json()
    assert [m for m in dave_feed["messages"] if m.get("draw_powers")] == []

    # Declining posts a linked response message in the same private thread.
    assert _respond(gid, "decline", "bob", "ENGLAND").status_code == 200
    host_feed = client.get(f"/api/press?game_id={gid}", headers=_headers("host")).json()
    draw_messages = [m for m in host_feed["messages"] if m.get("draw_powers")]
    assert len(draw_messages) == 2
    reply = draw_messages[1]
    assert reply["sender"] == "ENGLAND"
    assert reply["draw_action"] == "decline"
    assert reply["reply_to_id"] == messages[0]["id"]


def test_accepting_a_draw_announces_linked_message_in_private_thread():
    gid = _three_player_game()
    assert _propose(gid).status_code == 200
    assert _respond(gid, "accept", "bob", "ENGLAND").status_code == 200
    feed = client.get(f"/api/press?game_id={gid}", headers=_headers("host")).json()
    draw_messages = [m for m in feed["messages"] if m.get("draw_powers")]
    assert len(draw_messages) == 2
    proposal_msg, accept_msg = draw_messages
    assert accept_msg["sender"] == "ENGLAND"
    assert accept_msg["draw_action"] == "accept"
    assert accept_msg["reply_to_id"] == proposal_msg["id"]


def test_unauthenticated_draw_actions_return_401_in_hosted_mode(monkeypatch):
    gid = _three_player_game()
    monkeypatch.setenv("ENVIRONMENT", "production")
    for verb in ("propose", "accept", "decline"):
        res = client.post(f"/api/games/{gid}/draw/{verb}", json={"power": "FRANCE"})
        assert res.status_code == 401, f"{verb} returned {res.status_code}: {res.text}"
