#!/usr/bin/env python3
"""Sync `internal_tick_secret` (and optional `tick_endpoint_url`) into Supabase Vault.

Cloud Run authenticates `POST /api/internal/tick-deadlines` against `INTERNAL_TICK_SECRET`,
while Supabase `pg_cron` + `pg_net` (`private.dispatch_overdue_deadlines()`) reads
`internal_tick_secret` and `tick_endpoint_url` from `vault.decrypted_secrets`. Running this
script in CI via `psql` (`DATABASE_URL` / `SUPABASE_DB_URL`) keeps both sides in lockstep
whenever `INTERNAL_TICK_SECRET` or `PUBLIC_APP_URL` changes.

Secrets are read from environment variables only, piped via stdin to `psql`, and never printed.
"""

from __future__ import annotations

import argparse
import os
import subprocess
import sys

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
    return f"DO $sync$\nDECLARE\n  v_id uuid;\nBEGIN\n{body}END\n$sync$;\n"


def sync_tick_secret(
    *,
    database_url: str | None,
    sql: str,
    dry_run: bool = False,
    runner=subprocess.run,
) -> None:
    """Execute the Vault upsert SQL via `psql` over `DATABASE_URL` (unless `dry_run=True`)."""
    if dry_run:
        return
    db_url = (database_url or "").strip()
    if not db_url:
        raise ValueError("Missing DATABASE_URL (or SUPABASE_DB_URL).")

    # Pass SQL via stdin and connection string via env/arg without echoing output.
    env = os.environ.copy()
    env["PGCONNECT_TIMEOUT"] = "15"
    result = runner(
        ["psql", db_url, "-v", "ON_ERROR_STOP=1", "--single-transaction", "-q"],
        input=sql,
        text=True,
        capture_output=True,
        env=env,
        check=False,
    )
    if result.returncode != 0:
        raise RuntimeError(f"psql exited with status {result.returncode}.")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Sync internal_tick_secret into Supabase Vault via psql."
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Validate configuration without connecting to PostgreSQL.",
    )
    args = parser.parse_args(argv)

    tick_secret = os.environ.get(TICK_SECRET_ENV, "")
    public_app_url = os.environ.get(PUBLIC_URL_ENV, "")
    database_url = os.environ.get("DATABASE_URL") or os.environ.get("SUPABASE_DB_URL", "")

    try:
        sql = build_vault_sync_sql(tick_secret=tick_secret, public_app_url=public_app_url)
        sync_tick_secret(
            database_url=database_url,
            sql=sql,
            dry_run=args.dry_run,
        )
    except (ValueError, RuntimeError, FileNotFoundError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1

    endpoint_url = build_tick_endpoint_url(public_app_url)
    targets = [TICK_SECRET_NAME] + ([TICK_URL_NAME] if endpoint_url else [])
    mode = "Dry run" if args.dry_run else "Synced"
    print(f"{mode}: Supabase Vault updated ({', '.join(targets)}).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
