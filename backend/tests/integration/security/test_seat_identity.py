"""Who may act for a seat, and what a match's summary says about its players (issue #147).

Each test is one hole an API review found: the host writing another seat's orders and reading
them back, a caller with no token sitting down as someone else (and skipping the passcode),
copying a private match into a sandbox, reading a private match's summary and its players'
account ids, and moving a live match's active power without a seat.
"""

import pytest
from domain.orders import OrderType
from storage.store import GAME_SUMMARIES, GAMES
from tests.integration.security.helpers import (
    ALICE_ID,
    BOB_ID,
    alice_headers,
    bob_headers,
    client,
    secret_plan_match,
)

pytestmark = pytest.mark.usefixtures("forget_games_made_by_test")

BOB_SECRET = {
    "unit_id": "GER_A_BER",
    "power": "GERMANY",
    "unit_type": "A",
    "origin": "BER",
    "order_type": "MOVE",
    "target": "SIL",
    "is_explicit": True,
}


def _bob_plans_silesia(gid: str) -> None:
    res = client.post(
        f"/api/order?game_id={gid}", json={"order": BOB_SECRET}, headers=bob_headers()
    )
    assert res.status_code == 200, res.text


@pytest.mark.parametrize(
    "route, body",
    [
        (
            "/api/order",
            {
                "order": {
                    **BOB_SECRET,
                    "unit_id": "GER_F_KIE",
                    "unit_type": "F",
                    "origin": "KIE",
                    "order_type": "HOLD",
                    "target": None,
                }
            },
        ),
        ("/api/orders/batch", {"power": "GERMANY", "orders": []}),
        ("/api/orders/clear-all", {"power": "GERMANY"}),
        ("/api/finalize", {"power": "GERMANY", "force": True}),
    ],
)
def test_the_host_cannot_act_for_another_seat(route, body):
    gid = secret_plan_match()
    _bob_plans_silesia(gid)
    res = client.post(f"{route}?game_id={gid}", json=body, headers=alice_headers())
    assert res.status_code == 403
    assert "SIL" not in res.text
    assert GAMES[gid].orders["GER_A_BER"].target == "SIL"
    assert "GERMANY" not in GAMES[gid].finalized_powers


def test_an_order_response_shows_only_the_callers_own_seat():
    gid = secret_plan_match()
    _bob_plans_silesia(gid)
    res = client.post(
        f"/api/order?game_id={gid}", json={"order": BOB_SECRET}, headers=bob_headers()
    )
    orders = res.json()["orders"]
    assert orders["GER_A_BER"]["target"] == "SIL"
    assert orders["FRA_A_PAR"]["order_type"] == "HOLD"


def test_no_token_cannot_sit_down_as_another_player_or_skip_the_passcode():
    gid = secret_plan_match(private=True)
    res = client.post(f"/api/games/{gid}/join", json={"power": "ITALY", "user_id": BOB_ID})
    assert res.status_code == 401
    seats = GAME_SUMMARIES[gid].participants
    assert seats["GERMANY"].user_id == BOB_ID
    assert "ITALY" not in seats


def test_no_token_cannot_create_a_match_as_another_player():
    res = client.post(
        "/api/games",
        json={"name": "Framed", "creator_power": "FRANCE", "user_id": BOB_ID},
    )
    assert res.status_code == 401


def test_a_hosted_server_seats_nobody_without_an_account(monkeypatch):
    gid = secret_plan_match()
    monkeypatch.setenv("K_SERVICE", "traitorous")
    assert (
        client.post("/api/games", json={"name": "G", "creator_power": "FRANCE"}).status_code == 401
    )
    assert (
        client.post(f"/api/games/{gid}/join", json={"power": "ITALY", "user_id": "x"}).status_code
        == 401
    )
    # A seat claimed without an account (in local mode) gives nobody its orders once hosted.
    GAME_SUMMARIES[gid].participants["GERMANY"].user_id = "guest_bob"
    res = client.post(f"/api/order?game_id={gid}", json={"order": BOB_SECRET})
    assert res.status_code == 401


def test_saving_a_private_match_needs_its_passcode():
    gid = secret_plan_match(private=True)
    res = client.post(
        f"/api/games/save-sandbox?game_id={gid}", json={"name": "Peek", "user_id": "x"}
    )
    assert res.status_code == 403
    outsider = "00000000-0000-0000-0000-0000000000ee"
    from tests.integration.security.helpers import auth_headers

    res = client.post(
        f"/api/games/save-sandbox?game_id={gid}",
        json={"name": "Peek", "user_id": outsider},
        headers=auth_headers(outsider, "o@test.com"),
    )
    assert res.status_code == 403
    res = client.post(
        f"/api/games/save-sandbox?game_id={gid}",
        json={"name": "Peek", "user_id": outsider},
        headers={**auth_headers(outsider, "o@test.com"), "X-Passcode": "Secret1901"},
    )
    assert res.status_code == 200
    assert GAMES[res.json()["game_id"]].orders["FRA_A_PAR"].order_type == OrderType.HOLD


def test_a_private_summary_without_the_passcode_names_nobody():
    gid = secret_plan_match(private=True)
    res = client.get(f"/api/games/{gid}")
    assert res.status_code == 200
    body = res.json()
    assert body["has_passcode"] is True
    assert body["participants"] == {}
    assert ALICE_ID not in res.text and BOB_ID not in res.text
    assert body["name"] != "Secrets"


def test_a_summary_holds_only_the_callers_own_account_id():
    gid = secret_plan_match()
    anon = client.get(f"/api/games/{gid}")
    assert ALICE_ID not in anon.text and BOB_ID not in anon.text
    assert anon.json()["participants"]["GERMANY"]["display_name"]

    bob = client.get(f"/api/games/{gid}", headers=bob_headers()).json()
    assert bob["participants"]["GERMANY"]["user_id"] == BOB_ID
    assert bob["participants"]["FRANCE"]["user_id"] == ""
    assert bob["creator_id"] == ""

    alice = client.get(f"/api/games/{gid}", headers=alice_headers()).json()
    assert alice["creator_id"] == ALICE_ID

    lobby = client.get("/api/games")
    assert ALICE_ID not in lobby.text and BOB_ID not in lobby.text


def test_the_game_socket_summary_holds_only_the_viewers_account_id():
    from tests.integration.security.helpers import make_jwt

    gid = secret_plan_match()
    with client.websocket_connect(f"/ws/games/{gid}?handshake=1") as ws:
        ws.send_json({"type": "auth", "token": make_jwt(BOB_ID, "bob@test.com")})
        summary = ws.receive_json()["summary"]
    assert summary["participants"]["GERMANY"]["user_id"] == BOB_ID
    assert summary["participants"]["FRANCE"]["user_id"] == ""


def test_surrendering_needs_a_claimed_seat():
    gid = secret_plan_match()
    res = client.post(
        f"/api/games/{gid}/surrender",
        json={"power": "ITALY", "user_id": "x"},
        headers=bob_headers(),
    )
    assert res.status_code == 403
    assert "ITALY" not in GAMES[gid].surrendered_powers


def test_the_test_seed_is_off_when_hosted_even_if_enabled(monkeypatch):
    monkeypatch.setenv("ENABLE_TEST_SEED_ENDPOINT", "1")
    monkeypatch.setenv("K_SERVICE", "traitorous")
    res = client.post(
        "/api/test/seed", json={"scenario_id": "standard_1901", "game_id": "hosted_seed"}
    )
    assert res.status_code == 403


def test_the_test_seed_cannot_overwrite_someone_elses_saved_sandbox():
    gid = secret_plan_match()
    saved = client.post(
        f"/api/games/save-sandbox?game_id={gid}",
        json={"name": "Mine", "user_id": BOB_ID},
        headers=bob_headers(),
    ).json()["game_id"]
    before = GAMES[saved].model_copy(deep=True)
    res = client.post("/api/test/seed", json={"scenario_id": "standard_1901", "game_id": saved})
    assert res.status_code == 401
    assert GAMES[saved].units == before.units


def test_responses_carry_csp_and_hsts():
    res = client.get("/api/features")
    csp = res.headers["content-security-policy"]
    assert "script-src 'self'" in csp
    assert "frame-ancestors 'none'" in csp
    assert "max-age=" in res.headers["strict-transport-security"]


def test_csp_takes_fonts_and_styles_from_this_server_only():
    # Fonts are self-hosted (#592): a font CDN would receive every visitor's address.
    directives = dict(
        d.strip().split(" ", 1)
        for d in client.get("/api/features").headers["content-security-policy"].split(";")
    )
    assert directives["font-src"] == "'self'"
    assert directives["style-src"] == "'self' 'unsafe-inline'"


def test_a_bad_token_is_refused_without_the_librarys_reason():
    from tests.integration.security.helpers import auth_headers

    res = client.get("/api/game", headers=auth_headers(BOB_ID, "b@test.com", secret="w" * 40))
    assert res.status_code == 401
    assert res.json()["detail"] == "Invalid authentication token."
