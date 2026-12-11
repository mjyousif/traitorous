"""Sending email through Resend's HTTPS batch API (#494).

Turn emails are off until both `RESEND_API_KEY` and `PUBLIC_APP_URL` are set (and Supabase is
configured, since addresses come from Supabase Auth). The sender defaults to
`Traitorous <turns@mail.traitoro.us>`; `TURN_EMAIL_FROM` overrides it.
"""

import logging
import os
import time
from dataclasses import dataclass
from typing import Any

from storage.supabase_http import get_http_client, is_persistence_enabled
from telemetry import emit_telemetry

logger = logging.getLogger("diplomacy.notifications")

RESEND_BATCH_URL = "https://api.resend.com/emails/batch"
DEFAULT_FROM = "Traitorous <turns@mail.traitoro.us>"
# Resend takes at most 100 emails in one batch call.
MAX_BATCH = 100

_logged_off = False


@dataclass(frozen=True)
class EmailConfig:
    api_key: str
    app_url: str
    sender: str


def email_config() -> EmailConfig | None:
    """Where and how to send, or None while turn emails are off (said once per process)."""
    global _logged_off
    api_key = (os.environ.get("RESEND_API_KEY") or "").strip()
    app_url = (os.environ.get("PUBLIC_APP_URL") or "").strip().rstrip("/")
    if api_key and app_url.startswith(("https://", "http://")) and is_persistence_enabled():
        sender = (os.environ.get("TURN_EMAIL_FROM") or "").strip() or DEFAULT_FROM
        return EmailConfig(api_key, app_url, sender)
    if not _logged_off:
        _logged_off = True
        logger.info("Turn emails are off: they need RESEND_API_KEY, PUBLIC_APP_URL and Supabase.")
    return None


def _record(outcome: str, status_code: int, count: int, start: float) -> None:
    ms = round((time.perf_counter() - start) * 1000.0, 2)
    emit_telemetry(
        "WARNING" if outcome == "error" else "INFO",
        "email_batch",
        f"Turn email batch [{outcome}] ({count} emails, HTTP {status_code}) in {ms:.2f}ms",
        outcome=outcome,
        status_code=status_code,
        email_count=count,
        latency_ms=ms,
    )


async def send_batch(
    config: EmailConfig, messages: list[dict[str, Any]], idempotency_key: str
) -> int:
    """Send `messages` (Resend email objects) and return how many Resend accepted.

    Never raises: a failure is logged with its status code only, never an address or a body.
    """
    sent = 0
    for i in range(0, len(messages), MAX_BATCH):
        chunk = messages[i : i + MAX_BATCH]
        key = idempotency_key if i == 0 else f"{idempotency_key}-{i // MAX_BATCH}"
        start, status = time.perf_counter(), 0
        try:
            resp = await get_http_client().post(
                RESEND_BATCH_URL,
                json=chunk,
                headers={
                    "Authorization": f"Bearer {config.api_key}",
                    "Content-Type": "application/json",
                    "Idempotency-Key": key,
                },
                timeout=10.0,
            )
            status = resp.status_code
            if 200 <= status < 300:
                _record("ok", status, len(chunk), start)
                sent += len(chunk)
                continue
            _record("error", status, len(chunk), start)
            logger.warning("Resend refused a turn email batch: HTTP %d", status)
        except Exception as ex:
            _record("error", status, len(chunk), start)
            logger.warning("Could not reach Resend for a turn email batch: %s", type(ex).__name__)
    return sent
