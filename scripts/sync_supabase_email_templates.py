#!/usr/bin/env python3
"""Sync Traitorous Auth email templates to Supabase via the Management API.

Sends a partial PATCH to `/v1/projects/{ref}/config/auth` containing ONLY the
`mailer_subjects_*` and `mailer_templates_*_content` fields for the four
version-controlled templates in `supabase/templates/`, leaving OAuth providers,
Passkeys, redirect URLs, and SMTP settings untouched.
"""

from __future__ import annotations

import argparse
import os
import re
import sys
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlparse

import httpx

ROOT_DIR = Path(__file__).resolve().parent.parent
TEMPLATES_DIR = ROOT_DIR / "supabase" / "templates"
MANAGEMENT_API_BASE = "https://api.supabase.com/v1"
_PROJECT_REF_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,62}$")


@dataclass(frozen=True)
class EmailTemplateSpec:
    name: str
    filename: str
    subject_key: str
    content_key: str
    subject: str


TEMPLATE_SPECS: tuple[EmailTemplateSpec, ...] = (
    EmailTemplateSpec(
        name="confirmation",
        filename="confirmation.html",
        subject_key="mailer_subjects_confirmation",
        content_key="mailer_templates_confirmation_content",
        subject="Confirm your Traitorous account",
    ),
    EmailTemplateSpec(
        name="magic_link",
        filename="magic_link.html",
        subject_key="mailer_subjects_magic_link",
        content_key="mailer_templates_magic_link_content",
        subject="Sign in to Traitorous",
    ),
    EmailTemplateSpec(
        name="recovery",
        filename="recovery.html",
        subject_key="mailer_subjects_recovery",
        content_key="mailer_templates_recovery_content",
        subject="Reset your Traitorous password",
    ),
    EmailTemplateSpec(
        name="email_change",
        filename="email_change.html",
        subject_key="mailer_subjects_email_change",
        content_key="mailer_templates_email_change_content",
        subject="Confirm your new Traitorous email",
    ),
)


def extract_project_ref(supabase_url: str) -> str:
    """Extract the Supabase project ref from `https://<ref>.supabase.co`."""
    parsed = urlparse((supabase_url or "").strip())
    host = (parsed.hostname or "").lower()
    if parsed.scheme != "https" or not host.endswith(".supabase.co"):
        raise ValueError(f"Expected https://<ref>.supabase.co URL, got {supabase_url!r}.")
    ref = host[: -len(".supabase.co")]
    if not _PROJECT_REF_RE.match(ref):
        raise ValueError(f"Invalid Supabase project ref parsed from {supabase_url!r}.")
    return ref


def resolve_project_ref(project_ref: str | None, supabase_url: str | None) -> str:
    """Resolve the Supabase project ref from an explicit ref or project URL."""
    clean_ref = (project_ref or "").strip()
    if clean_ref:
        if not _PROJECT_REF_RE.match(clean_ref):
            raise ValueError(f"Invalid Supabase project ref: {clean_ref!r}.")
        return clean_ref
    if supabase_url and supabase_url.strip():
        return extract_project_ref(supabase_url)
    raise ValueError("Missing Supabase project ref (pass --project-ref or SUPABASE_URL).")


def build_auth_template_payload(templates_dir: Path = TEMPLATES_DIR) -> dict[str, str]:
    """Read and validate the 4 HTML templates into a partial `/config/auth` PATCH payload."""
    payload: dict[str, str] = {}
    for spec in TEMPLATE_SPECS:
        path = templates_dir / spec.filename
        if not path.is_file():
            raise FileNotFoundError(f"Missing email template: {path}")
        content = path.read_text(encoding="utf-8").strip()
        if not content:
            raise ValueError(f"Email template {path} is empty.")
        if "{{ .ConfirmationURL }}" not in content:
            raise ValueError(f"Email template {path} must include '{{{{ .ConfirmationURL }}}}'.")
        payload[spec.subject_key] = spec.subject
        payload[spec.content_key] = content
    return payload


def sync_email_templates(
    *,
    project_ref: str | None,
    access_token: str | None,
    templates_dir: Path = TEMPLATES_DIR,
    dry_run: bool = False,
    client: httpx.Client | None = None,
) -> dict[str, str]:
    """Validate templates and PATCH Supabase Auth config (unless `dry_run=True`)."""
    payload = build_auth_template_payload(templates_dir)
    if dry_run:
        return payload

    if not project_ref:
        raise ValueError("Missing Supabase project ref.")
    token = (access_token or "").strip()
    if not token:
        raise ValueError("Missing SUPABASE_ACCESS_TOKEN.")

    url = f"{MANAGEMENT_API_BASE}/projects/{project_ref}/config/auth"
    headers = {
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json",
    }
    if client is not None:
        resp = client.patch(url, headers=headers, json=payload)
    else:
        with httpx.Client(timeout=20.0) as owned:
            resp = owned.patch(url, headers=headers, json=payload)

    if resp.status_code < 200 or resp.status_code >= 300:
        raise RuntimeError(f"Supabase Management API returned HTTP {resp.status_code}: {resp.text}")
    return payload


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Sync Traitorous Auth email templates to Supabase."
    )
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
        "--dry-run",
        action="store_true",
        help="Validate templates and print keys to sync without calling the Supabase API.",
    )
    args = parser.parse_args(argv)

    try:
        ref = (
            resolve_project_ref(args.project_ref, args.supabase_url)
            if (args.project_ref.strip() or args.supabase_url.strip() or not args.dry_run)
            else "<project-ref>"
        )
        payload = sync_email_templates(
            project_ref=ref,
            access_token=os.environ.get("SUPABASE_ACCESS_TOKEN", ""),
            dry_run=args.dry_run,
        )
    except (FileNotFoundError, ValueError, RuntimeError, httpx.HTTPError) as ex:
        print(f"[ERROR] {ex}", file=sys.stderr)
        return 1

    action = "Dry-run validated" if args.dry_run else "Synced"
    print(f"{action} {len(TEMPLATE_SPECS)} Supabase Auth email templates for project '{ref}':")
    for key in sorted(payload):
        print(f"  - {key}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
