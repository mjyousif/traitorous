#!/usr/bin/env python3
"""Sync `internal_tick_secret` (and optional `tick_endpoint_url`) into Supabase Vault.

Cloud Run authenticates `POST /api/internal/tick-deadlines` against `INTERNAL_TICK_SECRET`,
while Supabase `pg_cron` + `pg_net` (`private.dispatch_overdue_deadlines()`) reads
`internal_tick_secret` and `tick_endpoint_url` from `vault.decrypted_secrets`. Running this
script in CI keeps both sides in lockstep whenever `INTERNAL_TICK_SECRET` or
`PUBLIC_APP_URL` changes.

Secrets are read from environment variables only, never from CLI flags, and are never printed.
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

TICK_SECRET_ENV = "INTERNAL_TICK_SECRET"  # noqa: S105
PUBLIC_URL_ENV = "PUBLIC_APP_URL"
TICK_SECRET_NAME = "internal_tick_secret"  # noqa: S105
TICK_URL_NAME = "tick_endpoint_url"
TICK_ENDPOINT_PATH = "/api/internal/tick-deadlines"


def _sql_literal(value: str) -> str:
    """Return a single-quoted SQL string literal safe for any non-NUL text."""
    if "\x00" in value:
        raise ValueError("Secret values cannot contain NUL bytes.")
    return "'" + value.replace("'", "''") + "'"


def build_tick_endpoint_url(public_app_url: str | None) -> str | None:
    """Normalize `PUBLIC_APP_URL` into the full internal tick endpoint URL, or `None`."""
    raw = (public_app_url or "").strip()
    if not raw:
        return None
    if not raw.startswith(("https://", "http://")):
        raise ValueError(f"{PUBLIC_URL_ENV} must start with http:// or https://.")
    return f"{raw.rstrip('/')}{TICK_ENDPOINT_PATH}"


def _upsert_vault_block(name: str, secret_value: str, description: str) -> str:
    name_sql = _sql_literal(name)
    value_sql = _sql_literal(secret_value)
    desc_sql = _sql_literal(description)
    return (
        f"  SELECT id INTO v_id FROM vault.secrets WHERE name = {name_sql} LIMIT 1;\n"  # noqa: S608
        f"  IF v_id IS NULL THEN\n"
        f"    PERFORM vault.create_secret({value_sql}, {name_sql}, {desc_sql});\n"
        f"  ELSE\n"
        f"    PERFORM vault.update_secret(v_id, {value_sql}, {name_sql}, {desc_sql});\n"
        f"  END IF;\n"
    )


def build_vault_sync_sql(
    *,
    tick_secret: str,
    public_app_url: str | None = None,
) -> str:
    """Build an idempotent PL/pgSQL block that upserts Vault secrets for deadline ticks."""
    secret = (tick_secret or "").strip()
    if not secret:
        raise ValueError(f"Missing {TICK_SECRET_ENV}.")

    blocks = [
        _upsert_vault_block(
            TICK_SECRET_NAME,
            secret,
            "Shared bearer secret authorizing POST /api/internal/tick-deadlines",
        )
    ]

    endpoint_url = build_tick_endpoint_url(public_app_url)
    if endpoint_url is not None:
        blocks.append(
            _upsert_vault_block(
                TICK_URL_NAME,
                endpoint_url,
                "Target URL for Supabase pg_cron + pg_net offline deadline ticks",
            )
        )

    body = "".join(blocks)
    return f"DO $sync$\nDECLARE\n  v_id uuid;\nBEGIN\n{body}END\n$sync$;"


def sync_tick_secret(
    *,
    project_ref: str | None,
    access_token: str | None,
    sql: str,
    dry_run: bool = False,
    client: httpx.Client | None = None,
) -> None:
    """Execute the Vault upsert SQL via the Supabase Management API (unless `dry_run=True`)."""
    if dry_run:
        return
    if not project_ref:
        raise ValueError("Missing Supabase project ref.")
    token = (access_token or "").strip()
    if not token:
        raise ValueError("Missing SUPABASE_ACCESS_TOKEN.")

    url = f"{MANAGEMENT_API_BASE}/projects/{project_ref}/database/query"
    headers = {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}
    payload = {"query": sql}
    if client is not None:
        resp = client.post(url, headers=headers, json=payload)
    else:
        with httpx.Client(timeout=20.0) as owned:
            resp = owned.post(url, headers=headers, json=payload)

    if resp.status_code < 200 or resp.status_code >= 300:
        # Never print the response body: it may echo the SQL containing the secret.
        raise RuntimeError(f"Supabase Management API returned HTTP {resp.status_code}.")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Sync internal_tick_secret into Supabase Vault via the Management API."
    )
    parser.add_argument(
        "--project-ref",
        default=os.environ.get("SUPABASE_PROJECT_REF", ""),
        help="Supabase project ref (defaults to SUPABASE_PROJECT_REF or parsed from SUPABASE_URL).",
    )
    parser.add_argument(
        "--supabase-url",
        default=os.environ.get("SUPABASE_URL") or os.environ.get("VITE_SUPABASE_URL", ""),
        help="Supabase project URL used to infer the project ref if --project-ref is unset.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Validate configuration without calling the Supabase Management API.",
    )
    args = parser.parse_args(argv)

    tick_secret = os.environ.get(TICK_SECRET_ENV, "")
    public_app_url = os.environ.get(PUBLIC_URL_ENV, "")
    project_ref = resolve_project_ref(args.project_ref or None, args.supabase_url or None)

    try:
        sql = build_vault_sync_sql(tick_secret=tick_secret, public_app_url=public_app_url)
        sync_tick_secret(
            project_ref=project_ref,
            access_token=os.environ.get("SUPABASE_ACCESS_TOKEN"),
            sql=sql,
            dry_run=args.dry_run,
        )
    except (ValueError, RuntimeError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1

    endpoint_url = build_tick_endpoint_url(public_app_url)
    targets = [TICK_SECRET_NAME] + ([TICK_URL_NAME] if endpoint_url else [])
    mode = "Dry run" if args.dry_run else "Synced"
    print(f"{mode}: Supabase Vault updated ({', '.join(targets)}) for project '{project_ref}'.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
