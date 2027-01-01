"""What a turn email says, and how it reaches Amazon SES (#494)."""

import asyncio
import base64
import json
import logging
from datetime import UTC, datetime
from pathlib import Path

import httpx
import pytest
from services.notifications import ses
from services.notifications.ses import EmailConfig, send_batch
from services.notifications.turn_email import (
    CONTACT_EMAIL,
    TurnEmail,
    build_message,
    format_deadline,
)

CONFIG = EmailConfig(
    access_key_id="AKIA_TEST",
    secret_access_key="secret_test",
    region="us-east-1",
    app_url="https://traitoro.us",
    sender="T <t@example.com>",
)


def _email(**overrides):
    fields = {
        "game_name": "Cafe <b>Diplomats</b>",
        "resolved": "Spring 1901 Movement",
        "power_name": "French Republic",
        "game_link": "https://traitoro.us/game/mp_abc",
        "unsubscribe_link": "https://traitoro.us/api/notifications/unsubscribe/tok",
        "next_turn": "Fall 1901 Movement",
        "deadline": datetime(2026, 12, 12, 18, 0, tzinfo=UTC).timestamp(),
    }
    fields.update(overrides)
    return TurnEmail(**fields)


def test_the_deadline_is_given_in_utc():
    assert format_deadline(_email().deadline) == "Sat 12 Dec, 18:00 UTC"


def test_a_message_leads_with_what_is_due_then_what_resolved():
    msg = build_message(_email(), CONFIG.sender, "a@example.com")
    assert msg["to"] == ["a@example.com"]
    first, second = msg["text"].split("\n\n")[:2]
    assert (
        first == "Fall 1901 Movement orders for French Republic are due by Sat 12 Dec, 18:00 UTC."
    )
    assert second == "Spring 1901 Movement has resolved in Cafe <b>Diplomats</b>."
    assert msg["html"].index("are due by") < msg["html"].index("has resolved")


@pytest.mark.parametrize(
    ("next_turn", "running", "subject"),
    [
        ("Fall 1901 Movement", True, "Fall 1901 orders due Sat 12 Dec"),
        ("Fall 1901 Movement", False, "Fall 1901 orders due"),
        ("Fall 1901 Retreats", True, "Fall 1901 retreats due Sat 12 Dec"),
        ("Fall 1901 Retreats", False, "Fall 1901 retreats due"),
        ("Winter 1901 Adjustments", True, "Winter 1901 builds due Sat 12 Dec"),
        ("Winter 1901 Adjustments", False, "Winter 1901 builds due"),
    ],
)
def test_the_subject_says_what_is_due_and_by_which_day(next_turn, running, subject):
    email = _email(next_turn=next_turn) if running else _email(next_turn=next_turn, deadline=None)
    msg = build_message(email, CONFIG.sender, "a@example.com")
    assert msg["subject"] == f"Cafe <b>Diplomats</b>: {subject}"


def test_the_deadline_day_is_the_utc_day():
    late = datetime(2026, 12, 12, 23, 30, tzinfo=UTC).timestamp()
    msg = build_message(_email(deadline=late), CONFIG.sender, "a@example.com")
    assert msg["subject"].endswith("orders due Sat 12 Dec")


def test_the_deadline_and_subject_use_the_readers_timezone():
    late = datetime(2026, 12, 12, 23, 30, tzinfo=UTC).timestamp()
    # Tokyo is UTC+9 -> Sunday 13 Dec 08:30 JST
    assert format_deadline(late, "Asia/Tokyo") == "Sun 13 Dec, 08:30 JST"
    tokyo_msg = build_message(
        _email(deadline=late, timezone="Asia/Tokyo"), CONFIG.sender, "a@example.com"
    )
    assert tokyo_msg["subject"].endswith("orders due Sun 13 Dec")
    assert "by Sun 13 Dec, 08:30 JST." in tokyo_msg["text"]
    assert "Sun 13 Dec, 08:30 JST</span>." in tokyo_msg["html"]

    # Los Angeles is UTC-8 in December -> Saturday 12 Dec 15:30 PST
    assert format_deadline(late, "America/Los_Angeles") == "Sat 12 Dec, 15:30 PST"

    # Unknown timezone falls back cleanly to UTC
    assert format_deadline(late, "Mars/Olympus_Mons") == "Sat 12 Dec, 23:30 UTC"


def test_the_game_over_email_keeps_its_subject_and_body():
    msg = build_message(
        _email(next_turn=None, deadline=None, winner_name="French Republic"),
        CONFIG.sender,
        "a@example.com",
    )
    assert msg["subject"] == "Cafe <b>Diplomats</b>: French Republic has won"
    assert msg["text"].startswith("Spring 1901 Movement has resolved in Cafe <b>Diplomats</b>, and")
    assert "See the final board" in msg["text"]


@pytest.mark.parametrize("winner", [None, "French Republic"])
def test_every_footer_gives_a_contact_address(winner):
    email = _email(winner_name=winner) if winner else _email()
    msg = build_message(email, CONFIG.sender, "a@example.com")
    assert msg["text"].endswith("Questions? privacy@traitoro.us")
    assert 'href="mailto:privacy@traitoro.us"' in msg["html"]
    assert ">privacy@traitoro.us</a>" in msg["html"]


def test_the_draw_email_names_shared_powers_and_is_stamped():
    two = build_message(
        _email(
            next_turn=None,
            deadline=None,
            is_draw=True,
            draw_powers=("French Republic", "German Empire"),
        ),
        CONFIG.sender,
        "a@example.com",
    )
    assert two["subject"] == "Cafe <b>Diplomats</b>: Game ended in a draw"
    assert (
        "The game ended in an agreed draw in Cafe <b>Diplomats</b> during Spring 1901 Movement, "
        "shared by French Republic and German Empire."
    ) in two["text"]
    assert "has resolved" not in two["text"]
    assert "See the final board" in two["text"]
    assert "border:2px solid #3a7547" in two["html"]
    assert "Game over" in two["html"]
    assert two["text"].endswith("Questions? privacy@traitoro.us")

    three = build_message(
        _email(
            next_turn=None,
            deadline=None,
            is_draw=True,
            draw_powers=("French Republic", "German Empire", "Kingdom of Italy"),
        ),
        CONFIG.sender,
        "a@example.com",
    )
    assert "French Republic, German Empire, and Kingdom of Italy." in three["text"]

    bare = build_message(
        _email(next_turn=None, deadline=None, is_draw=True, draw_powers=()),
        CONFIG.sender,
        "a@example.com",
    )
    assert (
        "The game ended in an agreed draw in Cafe <b>Diplomats</b> during Spring 1901 Movement."
        in bare["text"]
    )


def test_the_html_preview_text_is_the_due_line():
    """The telegram opens with its form header, so a hidden preheader keeps the due line first
    in the inbox preview."""
    msg = build_message(_email(), CONFIG.sender, "a@example.com")
    first_text = msg["html"].split(">", 1)[1].split("<", 1)[0]
    assert first_text == msg["text"].split("\n\n")[0]
    assert msg["html"].startswith('<div style="display:none')


def test_the_deadline_is_stamped_and_absent_without_a_clock():
    stamped = build_message(_email(), CONFIG.sender, "a@example.com")["html"]
    assert "border:2px solid #a3302a" in stamped
    assert "Sat 12 Dec, 18:00 UTC</span>." in stamped
    unclocked = build_message(_email(deadline=None), CONFIG.sender, "a@example.com")["html"]
    assert "#a3302a" not in unclocked
    assert "are due.</td>" in unclocked


def test_the_game_over_telegram_is_stamped_and_links_to_the_final_board():
    msg = build_message(
        _email(next_turn=None, deadline=None, winner_name="French Republic"),
        CONFIG.sender,
        "a@example.com",
    )
    assert ">Game over</span>" in msg["html"]
    assert ">See the final board</a>" in msg["html"]
    assert "are due" not in msg["html"]


def test_the_html_escapes_the_match_name():
    msg = build_message(_email(), CONFIG.sender, "a@example.com")
    assert "<b>Diplomats</b>" not in msg["html"]
    assert "Cafe &lt;b&gt;Diplomats&lt;/b&gt;" in msg["html"]


def test_every_message_carries_one_click_unsubscribe_headers():
    msg = build_message(_email(), CONFIG.sender, "a@example.com")
    assert msg["headers"] == {
        "List-Unsubscribe": "<https://traitoro.us/api/notifications/unsubscribe/tok>",
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    }


def test_a_match_without_a_running_clock_gives_no_deadline():
    msg = build_message(_email(deadline=None), CONFIG.sender, "a@example.com")
    assert "orders for French Republic are due." in msg["text"]


def test_the_contact_address_matches_the_legal_pages():
    root = Path(__file__).resolve().parents[4]
    tsx = root / "frontend/src/components/legal/LegalContactLink.tsx"
    assert f"LEGAL_CONTACT_EMAIL = '{CONTACT_EMAIL}'" in tsx.read_text(encoding="utf-8")


def _transport(monkeypatch, handler):
    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    monkeypatch.setattr(ses, "get_http_client", lambda: client)


def test_send_batch_posts_sigv4_raw_mime_with_unsubscribe_headers(monkeypatch):
    seen: list[httpx.Request] = []

    def handler(request):
        seen.append(request)
        return httpx.Response(200, json={"MessageId": "msg-1"})

    _transport(monkeypatch, handler)
    msg = build_message(_email(), CONFIG.sender, "a@example.com")

    sent = asyncio.run(send_batch(CONFIG, [msg], "adj-mp_abc-Spring-1901-Movement"))

    assert sent == 1
    assert str(seen[0].url) == "https://email.us-east-1.amazonaws.com/v2/email/outbound-emails"
    assert seen[0].headers["Authorization"].startswith("AWS4-HMAC-SHA256 Credential=AKIA_TEST/")
    assert "X-Amz-Date" in seen[0].headers
    payload = json.loads(seen[0].content)
    assert payload["Destination"]["ToAddresses"] == ["a@example.com"]
    raw_mime = base64.b64decode(payload["Content"]["Raw"]["Data"]).decode("utf-8")
    assert "List-Unsubscribe: <https://traitoro.us/api/notifications/unsubscribe/tok>" in raw_mime
    assert "List-Unsubscribe-Post: List-Unsubscribe=One-Click" in raw_mime


def test_send_batch_sends_one_ses_request_per_recipient(monkeypatch):
    seen: list[httpx.Request] = []

    def handler(request):
        seen.append(request)
        return httpx.Response(200, json={"MessageId": "msg"})

    _transport(monkeypatch, handler)
    msg = build_message(_email(), CONFIG.sender, "a@example.com")

    assert asyncio.run(send_batch(CONFIG, [msg] * 3, "k")) == 3
    assert len(seen) == 3


@pytest.mark.parametrize("failure", ["status", "network"])
def test_a_failed_send_returns_zero_and_logs_no_address(monkeypatch, caplog, failure):
    def handler(request):
        if failure == "network":
            raise httpx.ConnectError("down")
        return httpx.Response(500, text="boom a@example.com")

    _transport(monkeypatch, handler)
    msg = build_message(_email(), CONFIG.sender, "a@example.com")

    with caplog.at_level(logging.INFO):
        assert asyncio.run(send_batch(CONFIG, [msg], "k")) == 0
    assert "a@example.com" not in caplog.text


def test_send_batch_strips_control_chars_from_subject_and_survives_mime_errors(monkeypatch):
    seen: list[httpx.Request] = []

    def handler(request):
        seen.append(request)
        return httpx.Response(200, json={"MessageId": "msg"})

    _transport(monkeypatch, handler)
    msg = build_message(_email(game_name="x\r\nBcc: y@example.com"), CONFIG.sender, "a@example.com")
    assert asyncio.run(send_batch(CONFIG, [msg], "k")) == 1
    raw_mime = base64.b64decode(json.loads(seen[0].content)["Content"]["Raw"]["Data"]).decode()
    assert "Subject: x Bcc: y@example.com: Fall 1901 orders due Sat 12 Dec" in raw_mime
    assert "\r\nBcc:" not in raw_mime

    monkeypatch.setattr(ses, "build_raw_mime", lambda _m: (_ for _ in ()).throw(ValueError("bad")))
    assert asyncio.run(send_batch(CONFIG, [msg], "k")) == 0


def test_turn_emails_need_aws_creds_the_site_url_and_supabase(monkeypatch):
    monkeypatch.setattr(ses, "is_persistence_enabled", lambda: True)
    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "AKIA_TEST")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "secret_test")
    monkeypatch.setenv("AWS_SES_REGION", "us-east-2")
    monkeypatch.setenv("PUBLIC_APP_URL", "https://traitoro.us/")
    config = ses.email_config()
    assert config is not None
    assert config.app_url == "https://traitoro.us"
    assert config.region == "us-east-2"
    assert config.sender == ses.DEFAULT_FROM

    monkeypatch.delenv("PUBLIC_APP_URL")
    assert ses.email_config() is None
    monkeypatch.setenv("PUBLIC_APP_URL", "https://traitoro.us")
    monkeypatch.setattr(ses, "is_persistence_enabled", lambda: False)
    assert ses.email_config() is None
