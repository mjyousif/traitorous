#!/usr/bin/env python3
"""Point Supabase Auth's emails at Resend SMTP via the Management API.

Supabase's built-in mailer is for testing: it sends only a couple of auth emails an hour
for the whole project, then answers HTTP 429. This script sends a partial PATCH to
`/v1/projects/{ref}/config/auth` with ONLY the custom-SMTP fields and the two email rate
limits, so magic-link, reset and confirmation emails go out through Resend from the
verified `mail.traitoro.us` domain. Templates are synced separately by
`sync_supabase_email_templates.py`; OAuth providers, Passkeys and redirect URLs are left
alone.

The Resend key is read from `RESEND_AUTH_SMTP_KEY` only, never from a flag, and is never
printed.
"""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parent))
from sync_supabase_email_templates import (  # noqa: E402
    MANAGEMENT_API_BASE,
    resolve_project_ref,
)

SMTP_HOST = "smtp.resend.com"
SMTP_PORT = "465"
SMTP_USER = "resend"
DEFAULT_SENDER_EMAIL = "noreply@mail.traitoro.us"
DEFAULT_SENDER_NAME = "Traitorous"
# Auth emails (magic link, reset, confirm, email change) the whole project may send per hour.
DEFAULT_EMAILS_PER_HOUR = 150
# Seconds one address must wait before Supabase sends it another auth email.
PER_ADDRESS_COOLDOWN_SECONDS = 60
KEY_ENV = "RESEND_AUTH_SMTP_KEY"
REDACTED = "<redacted>"


def build_auth_smtp_payload(
    *,
    smtp_key: str,
    sender_email: str = DEFAULT_SENDER_EMAIL,
    sender_name: str = DEFAULT_SENDER_NAME,
    emails_per_hour: int = DEFAULT_EMAILS_PER_HOUR,
) -> dict[str, str | int]:
    """Validate inputs into a partial `/config/auth` PATCH payload for Resend SMTP."""
    key = (smtp_key or "").strip()
    if not key:
        raise ValueError(f"Missing {KEY_ENV} (a sending-only Resend API key).")
    if not key.startswith("re_"):
        raise ValueError(f"{KEY_ENV} does not look like a Resend API key (expected 're_...').")
    email = (sender_email or "").strip()
    if "@" not in email or not email.lower().endswith("traitoro.us"):
        raise ValueError(f"Sender {email!r} must be an address on the verified traitoro.us domain.")
    name = (sender_name or "").strip()
    if not name or "diplomacy" in name.lower():
        raise ValueError(f"Invalid sender name {sender_name!r}.")
    if emails_per_hour < 1:
        raise ValueError("Emails per hour must be at least 1.")
    return {
        "smtp_host": SMTP_HOST,
        "smtp_port": SMTP_PORT,
        "smtp_user": SMTP_USER,
        "smtp_pass": key,
        "smtp_admin_email": email,
        "smtp_sender_name": name,
        "smtp_max_frequency": PER_ADDRESS_COOLDOWN_SECONDS,
        "rate_limit_email_sent": emails_per_hour,
    }


def redact(payload: dict[str, str | int]) -> dict[str, str | int]:
    """Return a copy safe to print: the SMTP password is never shown."""
    return {k: (REDACTED if k == "smtp_pass" else v) for k, v in payload.items()}


def configure_auth_smtp(
    *,
    project_ref: str | None,
    access_token: str | None,
    payload: dict[str, str | int],
    dry_run: bool = False,
    client: httpx.Client | None = None,
) -> None:
    """PATCH Supabase Auth config with the SMTP payload (unless `dry_run=True`)."""
    if dry_run:
        return
    if not project_ref:
        raise ValueError("Missing Supabase project ref.")
    token = (access_token or "").strip()
    if not token:
        raise ValueError("Missing SUPABASE_ACCESS_TOKEN.")

    url = f"{MANAGEMENT_API_BASE}/projects/{project_ref}/config/auth"
    headers = {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}
    if client is not None:
        resp = client.patch(url, headers=headers, json=payload)
    else:
        with httpx.Client(timeout=20.0) as owned:
            resp = owned.patch(url, headers=headers, json=payload)

    if resp.status_code < 200 or resp.status_code >= 300:
        # The response body may echo the request, so it is not printed: it could hold the key.
        raise RuntimeError(f"Supabase Management API returned HTTP {resp.status_code}.")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Send Supabase Auth emails through Resend.")
    parser.add_argument(
        "--project-ref",
        default=os.environ.get("SUPABASE_PROJECT_REF", ""),
        help="Supabase project ref (defaults to SUPABASE_PROJECT_REF or parsed from SUPABASE_URL).",
    )
    parser.add_argument(
        "--supabase-url",
        default=os.environ.get("SUPABASE_URL", "") or os.environ.get("VITE_SUPABASE_URL", ""),
        help="Supabase project URL used to infer the project ref if --project-ref is unset.",
    )
    parser.add_argument(
        "--sender-email",
        default=os.environ.get("AUTH_EMAIL_SENDER", "") or DEFAULT_SENDER_EMAIL,
        help=f"From address (default {DEFAULT_SENDER_EMAIL}).",
    )
    parser.add_argument(
        "--emails-per-hour",
        type=int,
        default=int(os.environ.get("AUTH_EMAILS_PER_HOUR", "") or DEFAULT_EMAILS_PER_HOUR),
        help=f"Project-wide auth email limit per hour (default {DEFAULT_EMAILS_PER_HOUR}).",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Validate and print the (redacted) settings without calling the Supabase API.",
    )
    args = parser.parse_args(argv)

    try:
        payload = build_auth_smtp_payload(
            smtp_key=os.environ.get(KEY_ENV, ""),
            sender_email=args.sender_email,
            emails_per_hour=args.emails_per_hour,
        )
        ref = (
            resolve_project_ref(args.project_ref, args.supabase_url)
            if (args.project_ref.strip() or args.supabase_url.strip() or not args.dry_run)
            else "<project-ref>"
        )
        configure_auth_smtp(
            project_ref=ref,
            access_token=os.environ.get("SUPABASE_ACCESS_TOKEN", ""),
            payload=payload,
            dry_run=args.dry_run,
        )
    except (ValueError, RuntimeError, httpx.HTTPError) as ex:
        print(f"[ERROR] {ex}", file=sys.stderr)
        return 1

    action = "Dry-run validated" if args.dry_run else "Configured"
    print(f"{action} Resend SMTP for Supabase Auth on project '{ref}':")
    for key, value in sorted(redact(payload).items()):
        print(f"  - {key} = {value}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
