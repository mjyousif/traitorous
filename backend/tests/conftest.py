import pytest
from security.passcode import reset_passcode_tries

TEST_JWT_SECRET = "test-secret-at-least-32-chars-long-12345"


@pytest.fixture(autouse=True)
def configure_test_environment(monkeypatch):
    monkeypatch.setenv("SUPABASE_JWT_SECRET", TEST_JWT_SECRET)
    # Local mode (`runtime_mode`): most tests seat players without an account. Tests of what a
    # hosted server allows clear it, or set K_SERVICE / ENVIRONMENT=production.
    monkeypatch.setenv("ENVIRONMENT", "test")
    for hosted in ("K_SERVICE", "K_REVISION"):
        monkeypatch.delenv(hosted, raising=False)


@pytest.fixture(autouse=True)
def skip_the_waiting_room(request, monkeypatch):
    """Most tests play a match the moment it is created, often with one player, as every game did
    before the waiting room (#292): it starts `waiting` and a second player makes it `active`.
    Tests of the waiting room itself are marked `waiting_room` and keep the real `pregame` start.
    """
    if request.node.get_closest_marker("waiting_room") is None:
        monkeypatch.setattr("api.games.PREGAME", "waiting")


@pytest.fixture(autouse=True)
def full_host_powers(request, monkeypatch):
    """Many tests use the host's force-resolve, rollback or board edit on a public match to set up
    what they test, as every host could before admin tiers (#524). Tests of the tiers themselves
    are marked `admin_tiers` and keep the real rule (a public match's host runs the clock only).
    """
    if request.node.get_closest_marker("admin_tiers") is None:
        monkeypatch.setattr("security.admin_tiers.tier_allowed", lambda summary, tier: True)


@pytest.fixture(autouse=True)
def forget_wrong_passcodes():
    """Wrong passcodes are counted per client, and every test client shares one address."""
    reset_passcode_tries()
    yield
    reset_passcode_tries()


@pytest.fixture
def forget_games_made_by_test():
    """Evict the games a test creates, so tests that make many do not fill the server's capacity."""
    from storage.store import GAMES, evict_game

    before = set(GAMES)
    yield
    for game_id in set(GAMES) - before:
        evict_game(game_id)


@pytest.fixture
def sandbox_id():
    """A throwaway sandbox on a fresh standard board (France to play), seeded the way the E2E
    scenarios seed theirs. It has no owner, so any caller may drive it."""
    import uuid

    from fastapi.testclient import TestClient
    from main import app
    from storage.store import evict_game

    gid = f"test_sbx_{uuid.uuid4().hex[:8]}"
    res = TestClient(app).post(
        "/api/test/seed",
        json={"scenario_id": "standard_1901", "game_id": gid, "active_power": "FRANCE"},
    )
    assert res.status_code == 200, res.text
    yield gid
    evict_game(gid)
