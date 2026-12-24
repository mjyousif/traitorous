"""Integration tests for POST /api/games/{game_id}/unlock."""

from domain.game_state import MultiplayerGameSummary
from fastapi.testclient import TestClient
from main import app
from security.passcode import reset_passcode_tries
from storage.store import GAME_PASSCODES, GAME_SUMMARIES


def _seed_private_game(game_id: str, passcode: str, creator_id: str = "host-uuid") -> None:
    GAME_SUMMARIES[game_id] = MultiplayerGameSummary(
        game_id=game_id,
        name="Secret Campaign",
        map_id="classic",
        status="pregame",
        created_by="",
        creator_id=creator_id,
        created_at="2026-01-01T00:00:00Z",
        participants={},
        finalized_powers=[],
        is_sandbox=False,
        is_private=True,
        has_passcode=True,
    )
    GAME_PASSCODES[game_id] = passcode


def test_unlock_always_verifies_passcode():
    reset_passcode_tries()
    gid = "mp_unlock_test"
    _seed_private_game(gid, "secret-123")
    try:
        client = TestClient(app)

        # Missing passcode -> 403
        res_empty = client.post(f"/api/games/{gid}/unlock")
        assert res_empty.status_code == 403

        # Wrong passcode -> 403
        res_wrong = client.post(f"/api/games/{gid}/unlock", headers={"X-Passcode": "wrong"})
        assert res_wrong.status_code == 403

        # Correct passcode -> 200 with full summary
        res_ok = client.post(f"/api/games/{gid}/unlock", headers={"X-Passcode": "secret-123"})
        assert res_ok.status_code == 200
        assert res_ok.json()["name"] == "Secret Campaign"
        assert res_ok.json()["game_id"] == gid

        # Unknown game -> 404
        res_missing = client.post("/api/games/mp_does_not_exist/unlock")
        assert res_missing.status_code == 404
    finally:
        GAME_SUMMARIES.pop(gid, None)
        GAME_PASSCODES.pop(gid, None)
        reset_passcode_tries()
