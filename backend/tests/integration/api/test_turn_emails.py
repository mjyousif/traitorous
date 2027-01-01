"""Turn emails (#494): who is emailed when a long match resolves, once per turn, never in the way."""

import asyncio
import uuid

import pytest
from domain.game_state import ClockMode
from engine.order_utils import turn_label
from services.notifications import adjudication, feed
from services.notifications.ses import EmailConfig
from services.turn_service import execute_adjudication
from storage import notification_feed
from storage.notifications import EmailSetting
from storage.store import GAME_SUMMARIES, GAMES
from tests.integration.api.helpers import _dislodge_russia_in_silesia, _seated_game

pytestmark = pytest.mark.usefixtures("forget_games_made_by_test")

HOST = str(uuid.UUID(int=1))
BOB = str(uuid.UUID(int=2))
CONFIG = EmailConfig(
    access_key_id="AKIA_TEST",
    secret_access_key="secret_test",
    region="us-east-1",
    app_url="https://traitoro.us",
    sender="T <t@example.com>",
)


@pytest.fixture(autouse=True)
def _empty_feed():
    notification_feed.forget_local_notices()
    yield
    notification_feed.forget_local_notices()


class FakeMail:
    """Stands in for Supabase (settings, addresses) and Amazon SES."""

    def __init__(self, monkeypatch):
        self.opted_out: set[str] = set()
        self.batches: list[tuple[list[dict], str]] = []
        self.fail_send = False
        monkeypatch.setattr(adjudication, "email_config", lambda: CONFIG)
        monkeypatch.setattr(adjudication, "load_email_settings", self.settings)
        monkeypatch.setattr(adjudication, "load_confirmed_email", self.address)
        monkeypatch.setattr(adjudication, "send_batch", self.send)

    async def settings(self, user_ids):
        return {u: EmailSetting(u, u not in self.opted_out, f"tok-{u[-1]}") for u in user_ids}

    async def address(self, user_id):
        return f"player-{user_id[-1]}@example.com"

    async def send(self, config, messages, key):
        if self.fail_send:
            raise RuntimeError("Amazon SES is down")
        self.batches.append((messages, key))
        return len(messages)

    def recipients(self, batch=0):
        return sorted(m["to"][0] for m in self.batches[batch][0])


@pytest.fixture
def mail(monkeypatch):
    return FakeMail(monkeypatch)


def _long_match(mode=ClockMode.LONG):
    """France (host) and Germany (Bob), both signed in, in a match whose pace is `mode`."""
    game_id = _seated_game()
    for part in GAME_SUMMARIES[game_id].participants.values():
        part.user_id = HOST if part.power == "FRANCE" else BOB
    GAMES[game_id].timer_settings.mode = mode
    return game_id


def _resolve(game_id):
    asyncio.run(execute_adjudication(GAMES[game_id]))


def test_a_chained_resolution_sends_one_batch_to_everyone_who_must_move(mail):
    game_id = _long_match()
    _dislodge_russia_in_silesia(game_id)  # Russia (unseated) retreats; nobody waits for it

    _resolve(game_id)

    assert turn_label(GAMES[game_id]) == "Fall 1901 Movement"
    assert len(mail.batches) == 1
    messages, key = mail.batches[0]
    assert key == f"adj-{game_id}-Spring-1901-Movement"
    assert mail.recipients() == ["player-1@example.com", "player-2@example.com"]
    assert all(m["subject"].startswith("Regression: Fall 1901 orders due") for m in messages)
    assert "Fall 1901 Movement orders for French Republic are due" in messages[0]["text"]
    assert f"https://traitoro.us/game/{game_id}" in messages[0]["text"]


@pytest.mark.parametrize("mode", [ClockMode.LIVE, ClockMode.OFF])
def test_live_and_untimed_matches_never_email(mail, mode):
    game_id = _long_match(mode)
    _resolve(game_id)
    assert turn_label(GAMES[game_id]) == "Fall 1901 Movement"
    assert mail.batches == []


def test_only_the_powers_that_must_act_next_are_emailed(mail):
    game_id = _long_match()
    game = GAMES[game_id]
    game.phase = "Retreats"
    game.retreats = {"GERMANY": {"GER_A_BER": ["PRU"]}}

    assert adjudication.turn_recipients(game) == {BOB: "GERMANY"}


def test_guests_surrendered_and_opted_out_players_are_skipped(mail):
    game_id = _long_match()
    summary = GAME_SUMMARIES[game_id]
    game = GAMES[game_id]
    france = next(p for p in summary.participants.values() if p.power == "FRANCE")

    france.user_id = "guest_123"
    assert adjudication.turn_recipients(game) == {BOB: "GERMANY"}

    france.user_id = HOST
    game.surrendered_powers = ["FRANCE"]
    assert adjudication.turn_recipients(game) == {BOB: "GERMANY"}

    game.surrendered_powers = []
    mail.opted_out.add(HOST)
    _resolve(game_id)
    assert mail.recipients() == ["player-2@example.com"]


def test_resolving_the_same_turn_twice_emails_it_once(mail):
    game_id = _long_match()
    game = GAMES[game_id]
    _resolve(game_id)

    written_again = asyncio.run(feed.record_turn_notices(game, "Spring 1901 Movement"))
    sent_again = asyncio.run(
        adjudication.notify_turn_resolved(game, "Spring 1901 Movement", written_again)
    )

    assert written_again == set()
    assert sent_again == 0
    assert len(mail.batches) == 1


def test_failed_notice_write_sends_no_email(mail, monkeypatch):
    game_id = _long_match()

    async def fail_record(*args, **kwargs):
        return None

    monkeypatch.setattr(feed, "record_notices", fail_record)
    _resolve(game_id)

    assert turn_label(GAMES[game_id]) == "Fall 1901 Movement"
    assert mail.batches == []


def test_a_failed_send_never_stops_the_turn(mail, caplog):
    game_id = _long_match()
    mail.fail_send = True

    _resolve(game_id)

    assert turn_label(GAMES[game_id]) == "Fall 1901 Movement"
    assert "@example.com" not in caplog.text


def test_the_game_ending_emails_everyone_seated_with_the_winner(mail):
    game_id = _long_match()
    game = GAMES[game_id]
    game.winner = "FRANCE"

    written = asyncio.run(feed.record_turn_notices(game, "Fall 1907 Movement"))
    asyncio.run(adjudication.notify_turn_resolved(game, "Fall 1907 Movement", written))

    assert mail.recipients() == ["player-1@example.com", "player-2@example.com"]
    message = mail.batches[0][0][0]
    assert message["subject"] == "Regression: French Republic has won"
    assert "orders" not in message["text"].split("See the final board")[0]
    assert f"See the final board: https://traitoro.us/game/{game_id}" in message["text"]


def test_sandboxes_and_draft_games_never_email(mail):
    game_id = _long_match()
    GAME_SUMMARIES[game_id].is_draft = True
    assert not adjudication.emails_turns(GAMES[game_id])
    GAME_SUMMARIES[game_id].is_draft = False
    GAME_SUMMARIES[game_id].is_sandbox = True
    assert not adjudication.emails_turns(GAMES[game_id])


def test_turn_emails_are_off_without_configuration(monkeypatch):
    game_id = _long_match()
    for name in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "PUBLIC_APP_URL"):
        monkeypatch.delenv(name, raising=False)
    sent = asyncio.run(
        adjudication.notify_turn_resolved(GAMES[game_id], "Spring 1901 Movement", {HOST, BOB})
    )
    assert sent == 0


def test_an_accepted_draw_emails_everyone_seated_with_draw_subject(mail):
    from fastapi.testclient import TestClient
    from main import app
    from tests.integration.api.helpers import _auth_headers

    client = TestClient(app)
    game_id = _long_match()
    host_headers = _auth_headers(HOST, "host@example.com")
    bob_headers = _auth_headers(BOB, "bob@example.com")

    propose = client.post(
        f"/api/games/{game_id}/draw/propose",
        json={"power": "FRANCE", "powers": []},
        headers=host_headers,
    )
    assert propose.status_code == 200, propose.text
    assert mail.batches == []

    accept = client.post(
        f"/api/games/{game_id}/draw/accept",
        json={"power": "GERMANY"},
        headers=bob_headers,
    )
    assert accept.status_code == 200, accept.text

    assert len(mail.batches) == 1
    messages, key = mail.batches[0]
    assert key == f"draw-{game_id}-Spring-1901-Movement"
    assert mail.recipients() == ["player-1@example.com", "player-2@example.com"]
    assert all(m["subject"] == "Regression: Game ended in a draw" for m in messages)
    assert "agreed draw in Regression during Spring 1901 Movement" in messages[0]["text"]
    assert "French Republic" in messages[0]["text"]
    assert "German Empire" in messages[0]["text"]
    assert "orders" not in messages[0]["text"].split("See the final board")[0]
    assert f"See the final board: https://traitoro.us/game/{game_id}" in messages[0]["text"]
