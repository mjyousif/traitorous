"""Sending email through Amazon SESv2's HTTPS API with stdlib SigV4 signing (#494).

Turn emails are off until `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `PUBLIC_APP_URL`, and
Supabase are configured. The sender defaults to `Traitorous <turns@mail.traitoro.us>`;
`TURN_EMAIL_FROM` overrides it, and `AWS_SES_REGION` defaults to `us-east-1`.

Signing uses the Python standard library over the shared `httpx` client so the production image
does not carry `boto3`/`botocore`. Messages are sent as raw MIME so RFC 8058 one-click unsubscribe
headers (`List-Unsubscribe`, `List-Unsubscribe-Post`) are preserved.
"""

import asyncio
import base64
import hashlib
import hmac
import json
import logging
import os
import time
from dataclasses import dataclass
from datetime import UTC, datetime
from email.message import EmailMessage
from typing import Any

from storage.supabase_http import elapsed_ms, get_http_client, is_persistence_enabled
from telemetry import record_email_batch

logger = logging.getLogger("diplomacy.notifications")

DEFAULT_REGION = "us-east-1"
DEFAULT_FROM = "Traitorous <turns@mail.traitoro.us>"
_SERVICE = "ses"
_SEND_PATH = "/v2/email/outbound-emails"

_logged_off = False


@dataclass(frozen=True)
class EmailConfig:
    access_key_id: str
    secret_access_key: str
    region: str
    app_url: str
    sender: str


def email_config() -> EmailConfig | None:
    """Where and how to send, or None while turn emails are off (said once per process)."""
    global _logged_off
    access_key_id = (os.environ.get("AWS_ACCESS_KEY_ID") or "").strip()
    secret_access_key = (os.environ.get("AWS_SECRET_ACCESS_KEY") or "").strip()
    app_url = (os.environ.get("PUBLIC_APP_URL") or "").strip().rstrip("/")
    if (
        access_key_id
        and secret_access_key
        and app_url.startswith(("https://", "http://"))
        and is_persistence_enabled()
    ):
        region = (os.environ.get("AWS_SES_REGION") or "").strip() or DEFAULT_REGION
        sender = (os.environ.get("TURN_EMAIL_FROM") or "").strip() or DEFAULT_FROM
        return EmailConfig(access_key_id, secret_access_key, region, app_url, sender)
    if not _logged_off:
        _logged_off = True
        logger.info(
            "Turn emails are off: they need AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, "
            "PUBLIC_APP_URL and Supabase."
        )
    return None


def _hmac_sha256(key: bytes, msg: str) -> bytes:
    return hmac.new(key, msg.encode("utf-8"), hashlib.sha256).digest()


def sign_ses_request(
    config: EmailConfig,
    payload: bytes,
    *,
    now: datetime | None = None,
) -> tuple[str, dict[str, str]]:
    """Return `(url, headers)` for an AWS SigV4-signed SESv2 `SendEmail` POST request."""
    moment = (now or datetime.now(UTC)).astimezone(UTC)
    amz_date = moment.strftime("%Y%m%dT%H%M%SZ")
    date_stamp = moment.strftime("%Y%m%d")
    host = f"email.{config.region}.amazonaws.com"
    url = f"https://{host}{_SEND_PATH}"
    payload_hash = hashlib.sha256(payload).hexdigest()

    canonical_headers = f"content-type:application/json\nhost:{host}\nx-amz-date:{amz_date}\n"
    signed_headers = "content-type;host;x-amz-date"
    canonical_request = "\n".join(
        ("POST", _SEND_PATH, "", canonical_headers, signed_headers, payload_hash)
    )
    credential_scope = f"{date_stamp}/{config.region}/{_SERVICE}/aws4_request"
    string_to_sign = "\n".join(
        (
            "AWS4-HMAC-SHA256",
            amz_date,
            credential_scope,
            hashlib.sha256(canonical_request.encode("utf-8")).hexdigest(),
        )
    )
    k_date = _hmac_sha256(f"AWS4{config.secret_access_key}".encode(), date_stamp)
    k_region = _hmac_sha256(k_date, config.region)
    k_service = _hmac_sha256(k_region, _SERVICE)
    k_signing = _hmac_sha256(k_service, "aws4_request")
    signature = hmac.new(k_signing, string_to_sign.encode("utf-8"), hashlib.sha256).hexdigest()

    authorization = (
        f"AWS4-HMAC-SHA256 Credential={config.access_key_id}/{credential_scope}, "
        f"SignedHeaders={signed_headers}, Signature={signature}"
    )
    headers = {
        "Content-Type": "application/json",
        "Host": host,
        "X-Amz-Date": amz_date,
        "Authorization": authorization,
    }
    return url, headers


def _sanitize_header_value(value: str) -> str:
    """Collapse ASCII control characters so user-controlled text cannot break MIME headers."""
    return " ".join("".join(" " if ord(ch) < 32 or ord(ch) == 127 else ch for ch in value).split())


def build_raw_mime(message: dict[str, Any]) -> bytes:
    """Serialize a turn email dict into RFC 5322 MIME bytes preserving custom headers."""
    mime = EmailMessage()
    mime["From"] = _sanitize_header_value(message["from"])
    mime["To"] = ", ".join(_sanitize_header_value(addr) for addr in message["to"])
    mime["Subject"] = _sanitize_header_value(message["subject"])
    for header_name, header_value in (message.get("headers") or {}).items():
        mime[header_name] = _sanitize_header_value(header_value)
    mime.set_content(message["text"])
    mime.add_alternative(message["html"], subtype="html")
    return mime.as_bytes()


def _record(outcome: str, status_code: int, count: int, start: float) -> None:
    record_email_batch(outcome, status_code, count, elapsed_ms(start))


async def _send_one(config: EmailConfig, message: dict[str, Any]) -> tuple[bool, int]:
    status = 0
    try:
        raw_bytes = build_raw_mime(message)
        body = json.dumps(
            {
                "FromEmailAddress": message["from"],
                "Destination": {"ToAddresses": list(message["to"])},
                "Content": {
                    "Raw": {
                        "Data": base64.b64encode(raw_bytes).decode("ascii"),
                    }
                },
            }
        ).encode("utf-8")
        url, headers = sign_ses_request(config, body)
        resp = await get_http_client().post(url, content=body, headers=headers, timeout=10.0)
        status = resp.status_code
        if 200 <= status < 300:
            return True, status
        logger.warning("Amazon SES refused a turn email: HTTP %d", status)
        return False, status
    except Exception as ex:
        logger.warning("Could not send turn email through Amazon SES: %s", type(ex).__name__)
        return False, status


async def send_batch(
    config: EmailConfig, messages: list[dict[str, Any]], idempotency_key: str
) -> int:
    """Send `messages` through Amazon SES and return how many SES accepted.

    Never raises: a failure is logged with its status code only, never an address or a body.
    """
    del idempotency_key  # Dedup is enforced upstream by `record_turn_notices`.
    if not messages:
        return 0
    start = time.perf_counter()
    results = await asyncio.gather(*(_send_one(config, msg) for msg in messages))
    sent = sum(1 for ok, _ in results if ok)
    last_error_status = next((code for ok, code in results if not ok), 200)
    if sent == len(messages):
        _record("ok", 200, sent, start)
    else:
        _record("error", last_error_status, len(messages) - sent, start)
    return sent
