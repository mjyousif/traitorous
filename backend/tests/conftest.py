import pytest
from security.game_limits import reset_create_game_limits
from security.passcode import reset_passcode_tries
from security.ws_limits import WS_CONNECTION_TRACKER
from tests.auth_helpers import TEST_JWT_SECRET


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
def forget_wrong_passcodes(monkeypatch):
    """Wrong passcodes and creation limits are counted in memory; isolate them between tests."""
    # Many integration tests share ALICE_ID across a pytest-xdist worker without evicting old
    # matches, so raise the cumulative open-hosted cap here; unit tests verify the real cap.
    monkeypatch.setattr("security.game_limits.MAX_HOSTED_GAMES_PER_USER", 10_000)
    reset_passcode_tries()
    reset_create_game_limits()
    WS_CONNECTION_TRACKER.reset()
    yield
    reset_passcode_tries()
    reset_create_game_limits()
    WS_CONNECTION_TRACKER.reset()


@pytest.fixture(autouse=True)
def reset_lobby_and_profile_caches():
    """Keep lobby and profile TTL caches isolated between tests."""
    from api.games import reset_lobby_cache
    from storage.profiles import PROFILE_FETCHED_AT
    from ws.connection_manager import invalidate_lobby_payload_cache

    reset_lobby_cache()
    invalidate_lobby_payload_cache()
    PROFILE_FETCHED_AT.clear()
    yield
    reset_lobby_cache()
    invalidate_lobby_payload_cache()
    PROFILE_FETCHED_AT.clear()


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
