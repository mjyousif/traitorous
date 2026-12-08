"""Solo and saved sandboxes: foreign pre-moves and leaving a solo sandbox."""

from fastapi.testclient import TestClient
from main import app
from storage.store import GAMES
from tests.integration.api.helpers import _auth_headers

client = TestClient(app)


def test_api_clear_foreign_pre_moves(sandbox_id):
    """Clear foreign pre-moves wipes other powers' hypothetical orders while preserving active power orders."""
    client.post(
        f"/api/scenario?game_id={sandbox_id}",
        json={"scenario_id": "standard_1901", "active_power": "FRANCE"},
    )

    # France move
    client.post(
        f"/api/order?game_id={sandbox_id}",
        json={
            "order": {
                "unit_id": "FRA_A_PAR",
                "power": "FRANCE",
                "unit_type": "A",
                "origin": "PAR",
                "order_type": "MOVE",
                "target": "BUR",
                "is_explicit": True,
            }
        },
    )

    # Germany move
    client.post(
        f"/api/order?game_id={sandbox_id}",
        json={
            "order": {
                "unit_id": "GER_A_BER",
                "power": "GERMANY",
                "unit_type": "A",
                "origin": "BER",
                "order_type": "MOVE",
                "target": "KIE",
                "is_explicit": True,
            }
        },
    )

    # Clear foreign orders for France
    clr_res = client.post(
        f"/api/sandbox/clear-foreign?game_id={sandbox_id}", json={"power": "FRANCE"}
    )
    assert clr_res.status_code == 200
    st = clr_res.json()
    assert st["orders"]["FRA_A_PAR"]["order_type"] == "MOVE"
    assert st["orders"]["FRA_A_PAR"]["target"] == "BUR"
    assert st["orders"]["GER_A_BER"]["order_type"] == "HOLD"
    assert st["orders"]["GER_A_BER"]["is_explicit"] is False


def test_leaving_a_solo_sandbox_drops_the_turns_it_played(sandbox_id):
    from storage.store import GAME_HISTORY

    client = TestClient(app)
    gid = sandbox_id
    assert (
        client.post(
            f"/api/scenario?game_id={gid}", json={"scenario_id": "standard_1901"}
        ).status_code
        == 200
    )
    assert client.post(f"/api/adjudicate?game_id={gid}").status_code == 200
    assert len(GAME_HISTORY[gid]) == 1

    assert (
        client.post(f"/api/sandbox/enter?game_id={gid}", json={"power": "FRANCE"}).status_code
        == 200
    )
    assert client.post(f"/api/adjudicate?game_id={gid}").status_code == 200
    assert len(GAME_HISTORY[gid]) == 2

    assert (
        client.post(f"/api/sandbox/exit?game_id={gid}", json={"power": "FRANCE"}).status_code == 200
    )

    entries = client.get(f"/api/history?game_id={gid}").json()
    assert [(e["season"], e["year"], e["phase"]) for e in entries] == [("Spring", 1901, "Movement")]


def test_personal_solo_sandbox_isolation():
    """Each call to /api/games/solo-sandbox yields an isolated sandbox session."""
    r1 = client.post("/api/games/solo-sandbox")
    assert r1.status_code == 200
    data1 = r1.json()
    gid1 = data1["state"]["game_id"]
    assert gid1.startswith("solo_")
    assert data1["summary"]["is_sandbox"] is True
    assert data1["summary"]["is_draft"] is True

    r2 = client.post("/api/games/solo-sandbox")
    assert r2.status_code == 200
    data2 = r2.json()
    gid2 = data2["state"]["game_id"]
    assert gid2.startswith("solo_")
    assert gid1 != gid2

    # Issue an order in game 1
    client.post(
        f"/api/order?game_id={gid1}",
        json={
            "order": {
                "unit_id": "FRA_A_PAR",
                "power": "FRANCE",
                "unit_type": "A",
                "origin": "PAR",
                "order_type": "MOVE",
                "target": "BUR",
                "is_explicit": True,
            }
        },
    )

    # Game 1 has the move
    g1_state = client.get(f"/api/game?game_id={gid1}").json()["state"]
    assert g1_state["orders"]["FRA_A_PAR"]["order_type"] == "MOVE"
    assert g1_state["orders"]["FRA_A_PAR"]["target"] == "BUR"

    # Game 2 remains unmutated
    g2_state = client.get(f"/api/game?game_id={gid2}").json()["state"]
    assert g2_state["orders"]["FRA_A_PAR"]["order_type"] == "HOLD"


def test_draft_sandbox_excluded_from_lobby_list():
    """Draft sandboxes do not appear in the public lobby list."""
    res = client.post("/api/games/solo-sandbox")
    assert res.status_code == 200
    gid = res.json()["state"]["game_id"]

    lobbies = client.get("/api/games").json()
    lobby_ids = [g["game_id"] for g in lobbies]
    assert gid not in lobby_ids


def test_draft_sandbox_promotion_to_saved_sandbox():
    """Saving an active draft sandbox promotes it in-place with chosen custom name."""
    draft_res = client.post("/api/games/solo-sandbox")
    assert draft_res.status_code == 200
    gid = draft_res.json()["state"]["game_id"]

    # Order move in draft
    client.post(
        f"/api/order?game_id={gid}",
        json={
            "order": {
                "unit_id": "FRA_A_PAR",
                "power": "FRANCE",
                "unit_type": "A",
                "origin": "PAR",
                "order_type": "MOVE",
                "target": "BUR",
                "is_explicit": True,
            }
        },
    )

    # Save to account with custom name
    save_res = client.post(
        f"/api/games/save-sandbox?game_id={gid}",
        json={
            "name": "Custom French Opening 1901",
            "user_id": "user_123",
            "email": "user123@example.com",
            "display_name": "Napoleon",
        },
    )
    assert save_res.status_code == 200
    saved = save_res.json()
    assert saved["game_id"] == gid  # Promoted in-place
    assert saved["name"] == "Custom French Opening 1901"
    assert saved["is_sandbox"] is True
    assert saved["is_draft"] is False

    # Now it appears in its owner's games, and never in the public lobby
    mine = client.get(
        "/api/games/mine", headers=_auth_headers("user_123", "user123@example.com")
    ).json()
    promoted_lobby = next((g for g in mine if g["game_id"] == gid), None)
    assert promoted_lobby is not None
    assert promoted_lobby["name"] == "Custom French Opening 1901"
    assert gid not in [g["game_id"] for g in client.get("/api/games").json()]

    # Board state was preserved
    board = client.get(f"/api/game?game_id={gid}").json()["state"]
    assert board["orders"]["FRA_A_PAR"]["target"] == "BUR"


def test_guest_draft_sandbox_promoted_by_authenticated_user():
    """A guest draft sandbox can be saved by an authenticated user and becomes protected."""
    from tests.integration.security.helpers import ALICE_ID, alice_headers

    draft_res = client.post("/api/games/solo-sandbox")
    assert draft_res.status_code == 200
    gid = draft_res.json()["state"]["game_id"]

    # Guest can access it
    assert client.get(f"/api/game?game_id={gid}").status_code == 200

    # Alice saves it
    save_res = client.post(
        f"/api/games/save-sandbox?game_id={gid}",
        json={
            "name": "Alice's Adopted Study",
            "user_id": ALICE_ID,
            "email": "alice@test.com",
            "display_name": "Alice",
        },
        headers=alice_headers(),
    )
    assert save_res.status_code == 200
    assert save_res.json()["is_draft"] is False

    # Alice can still access it
    assert client.get(f"/api/game?game_id={gid}", headers=alice_headers()).status_code == 200

    # Unauthenticated guest is now refused access to Alice's saved sandbox
    assert client.get(f"/api/game?game_id={gid}").status_code in (401, 403)


def test_solo_sandbox_resumes_draft_via_query_or_account():
    """Leaving and re-entering Solo Sandbox resumes the player's existing draft sandbox."""
    from tests.integration.security.helpers import ALICE_ID, alice_headers, bob_headers

    # 1. Guest creates a draft sandbox and plots a move
    r1 = client.post("/api/games/solo-sandbox")
    assert r1.status_code == 200
    gid1 = r1.json()["state"]["game_id"]

    client.post(
        f"/api/order?game_id={gid1}",
        json={
            "order": {
                "unit_id": "FRA_A_PAR",
                "power": "FRANCE",
                "unit_type": "A",
                "origin": "PAR",
                "order_type": "MOVE",
                "target": "BUR",
                "is_explicit": True,
            }
        },
    )

    # 2. Guest returns and passes resume_game_id -> gets the exact same draft with orders intact
    r2 = client.post(f"/api/games/solo-sandbox?resume_game_id={gid1}")
    assert r2.status_code == 200
    data2 = r2.json()
    assert data2["state"]["game_id"] == gid1
    assert data2["state"]["orders"]["FRA_A_PAR"]["order_type"] == "MOVE"
    assert data2["state"]["orders"]["FRA_A_PAR"]["target"] == "BUR"

    # 3. Guest signs in as Alice and resumes -> draft is adopted by Alice
    r3 = client.post(f"/api/games/solo-sandbox?resume_game_id={gid1}", headers=alice_headers())
    assert r3.status_code == 200
    data3 = r3.json()
    assert data3["state"]["game_id"] == gid1
    assert data3["summary"]["creator_id"] == ALICE_ID

    # 4. Alice opens Solo Sandbox from another browser (no resume_game_id) -> resumes her draft
    r4 = client.post("/api/games/solo-sandbox", headers=alice_headers())
    assert r4.status_code == 200
    assert r4.json()["state"]["game_id"] == gid1

    # 5. Bob tries to pass Alice's draft ID -> gets a fresh isolated draft instead
    r5 = client.post(f"/api/games/solo-sandbox?resume_game_id={gid1}", headers=bob_headers())
    assert r5.status_code == 200
    assert r5.json()["state"]["game_id"] != gid1

    # 6. Once Alice promotes her draft to a saved sandbox, launching Solo Sandbox starts a fresh draft
    save_res = client.post(
        f"/api/games/save-sandbox?game_id={gid1}",
        json={"name": "Promoted Plan", "user_id": ALICE_ID, "email": "alice@test.com"},
        headers=alice_headers(),
    )
    assert save_res.status_code == 200
    assert save_res.json()["is_draft"] is False

    r6 = client.post(f"/api/games/solo-sandbox?resume_game_id={gid1}", headers=alice_headers())
    assert r6.status_code == 200
    assert r6.json()["state"]["game_id"] != gid1
    assert r6.json()["summary"]["is_draft"] is True


def test_solo_sandbox_exports_board_and_overrides_previous_draft():
    """Exporting from an active board creates a new draft copy and removes the caller's old draft."""
    from tests.integration.security.helpers import ALICE_ID, alice_headers

    old_res = client.post("/api/games/solo-sandbox", headers=alice_headers())
    assert old_res.status_code == 200
    old_id = old_res.json()["state"]["game_id"]

    # Create a separate board state with a France move and advance it to Fall 1901.
    src_res = client.post("/api/games/solo-sandbox")
    src_id = src_res.json()["state"]["game_id"]
    client.post(
        f"/api/order?game_id={src_id}",
        json={
            "order": {
                "unit_id": "FRA_A_PAR",
                "power": "FRANCE",
                "unit_type": "A",
                "origin": "PAR",
                "order_type": "MOVE",
                "target": "BUR",
                "is_explicit": True,
            }
        },
    )
    client.post(f"/api/adjudicate?game_id={src_id}")

    export_res = client.post(
        f"/api/games/solo-sandbox?source_game_id={src_id}&resume_game_id={old_id}",
        headers=alice_headers(),
    )
    assert export_res.status_code == 200
    exported = export_res.json()
    new_id = exported["state"]["game_id"]
    assert new_id != old_id
    assert new_id != src_id
    assert old_id not in GAMES
    assert exported["summary"]["is_draft"] is True
    assert exported["summary"]["creator_id"] == ALICE_ID
    assert exported["state"]["season"] == "Fall"
    assert any(u["province"] == "BUR" for u in exported["state"]["units"])


def test_solo_sandbox_export_from_multiplayer_sanitizes_foreign_orders_and_checks_passcode():
    """Exporting a multiplayer match checks passcode access and strips foreign secret orders."""
    from tests.integration.security.helpers import ALICE_ID, BOB_ID, alice_headers, bob_headers

    create_res = client.post(
        "/api/games",
        json={
            "name": "Secret Front",
            "creator_power": "FRANCE",
            "user_id": ALICE_ID,
            "email": "alice@test.com",
            "display_name": "Alice",
            "is_private": True,
            "passcode": "Enigma1901",
        },
        headers=alice_headers(),
    )
    assert create_res.status_code == 200
    mp_id = create_res.json()["game_id"]

    client.post(
        f"/api/games/{mp_id}/join",
        json={
            "power": "GERMANY",
            "user_id": BOB_ID,
            "email": "bob@test.com",
            "display_name": "Bob",
            "passcode": "Enigma1901",
        },
        headers=bob_headers(),
    )

    # Both sides plot orders on the real match.
    client.post(
        f"/api/order?game_id={mp_id}",
        json={
            "order": {
                "unit_id": "FRA_A_PAR",
                "power": "FRANCE",
                "unit_type": "A",
                "origin": "PAR",
                "order_type": "MOVE",
                "target": "BUR",
                "is_explicit": True,
            }
        },
        headers=alice_headers(),
    )
    client.post(
        f"/api/order?game_id={mp_id}",
        json={
            "order": {
                "unit_id": "GER_A_BER",
                "power": "GERMANY",
                "unit_type": "A",
                "origin": "BER",
                "order_type": "MOVE",
                "target": "SIL",
                "is_explicit": True,
            }
        },
        headers=bob_headers(),
    )

    # Unauthenticated visitor without passcode is blocked.
    denied = client.post(f"/api/games/solo-sandbox?source_game_id={mp_id}")
    assert denied.status_code == 403

    # Bob exports his view of the match: Germany's move stays, France's secret order is hidden.
    bob_old = client.post("/api/games/solo-sandbox", headers=bob_headers()).json()["state"][
        "game_id"
    ]
    exported_res = client.post(
        f"/api/games/solo-sandbox?source_game_id={mp_id}&resume_game_id={bob_old}",
        headers=bob_headers(),
    )
    assert exported_res.status_code == 200
    st = exported_res.json()["state"]
    assert st["game_id"] != mp_id
    assert bob_old not in GAMES
    assert st["orders"]["GER_A_BER"]["target"] == "SIL"
    assert st["orders"]["FRA_A_PAR"]["order_type"] == "HOLD"
    assert st["orders"]["FRA_A_PAR"]["is_explicit"] is False


def test_solo_sandbox_resumes_hypothetical_branch_same_turn_and_clears_on_turn_advance():
    """Solo Hypothetical Mode restores real state on exit, resumes on same turn, and clears after adjudication."""
    from storage.store import SANDBOX_BRANCHES

    gid = client.post("/api/games/solo-sandbox").json()["state"]["game_id"]
    client.post(
        f"/api/order?game_id={gid}",
        json={
            "order": {
                "unit_id": "FRA_A_PAR",
                "power": "FRANCE",
                "unit_type": "A",
                "origin": "PAR",
                "order_type": "MOVE",
                "target": "MAR",
                "is_explicit": True,
            }
        },
    )

    assert (
        client.post(f"/api/sandbox/enter?game_id={gid}", json={"power": "FRANCE"}).status_code
        == 200
    )
    client.post(
        f"/api/order?game_id={gid}",
        json={
            "order": {
                "unit_id": "FRA_A_PAR",
                "power": "FRANCE",
                "unit_type": "A",
                "origin": "PAR",
                "order_type": "MOVE",
                "target": "BUR",
                "is_explicit": True,
            }
        },
    )
    assert client.post(f"/api/adjudicate?game_id={gid}").status_code == 200
    assert GAMES[gid].season == "Fall"

    # Exiting restores the real Spring board and France's real order (MAR).
    exited = client.post(f"/api/sandbox/exit?game_id={gid}", json={"power": "FRANCE"}).json()
    assert exited["season"] == "Spring"
    assert exited["orders"]["FRA_A_PAR"]["target"] == "MAR"
    assert gid in SANDBOX_BRANCHES

    # Re-entering on the same real Spring turn resumes the Fall hypothetical branch.
    reentered = client.post(f"/api/sandbox/enter?game_id={gid}", json={"power": "FRANCE"}).json()
    assert reentered["season"] == "Fall"
    assert any(u["province"] == "BUR" for u in reentered["units"])

    # Exit back to real board and resolve the real turn -> clears the saved hypothetical branch.
    assert (
        client.post(f"/api/sandbox/exit?game_id={gid}", json={"power": "FRANCE"}).status_code == 200
    )
    assert client.post(f"/api/adjudicate?game_id={gid}").status_code == 200
    assert gid not in SANDBOX_BRANCHES
