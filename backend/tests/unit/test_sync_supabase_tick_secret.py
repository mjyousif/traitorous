"""Unit tests for `scripts/sync_supabase_tick_secret.py`."""

import importlib.util
import subprocess
import sys
from pathlib import Path
from unittest.mock import MagicMock

import pytest

REPO_ROOT = Path(__file__).resolve().parents[3]
SCRIPT_PATH = REPO_ROOT / "scripts" / "sync_supabase_tick_secret.py"

_spec = importlib.util.spec_from_file_location("sync_supabase_tick_secret", SCRIPT_PATH)
assert _spec is not None and _spec.loader is not None
_mod = importlib.util.module_from_spec(_spec)
sys.modules["sync_supabase_tick_secret"] = _mod
_spec.loader.exec_module(_mod)

SECRET = "test-internal-tick-secret-placeholder-value"  # noqa: S105
_ENV_VARS = (
    "INTERNAL_TICK_SECRET",
    "PUBLIC_APP_URL",
    "DATABASE_URL",
    "SUPABASE_DB_URL",
)


@pytest.fixture
def clean_env(monkeypatch):
    for name in _ENV_VARS:
        monkeypatch.delenv(name, raising=False)
    return monkeypatch


def test_build_sql_upserts_secret_without_public_url():
    sql = _mod.build_vault_sync_sql(tick_secret=SECRET)
    assert "vault.create_secret" in sql
    assert "vault.update_secret" in sql
    assert "'internal_tick_secret'" in sql
    assert f"'{SECRET}'" in sql
    assert "tick_endpoint_url" not in sql


def test_build_sql_includes_tick_endpoint_url_when_public_url_set():
    sql = _mod.build_vault_sync_sql(tick_secret=SECRET, public_app_url="https://traitoro.us/")
    assert "'tick_endpoint_url'" in sql
    assert "'https://traitoro.us/api/internal/tick-deadlines'" in sql


def test_build_sql_escapes_single_quotes():
    sql = _mod.build_vault_sync_sql(tick_secret="abc'def")
    assert "'abc''def'" in sql


@pytest.mark.parametrize(
    ("kwargs", "match"),
    [
        ({"tick_secret": ""}, "Missing INTERNAL_TICK_SECRET"),
        ({"tick_secret": "  \n  "}, "Missing INTERNAL_TICK_SECRET"),
        ({"tick_secret": "bad\x00secret"}, "NUL"),
        ({"tick_secret": SECRET, "public_app_url": "traitoro.us"}, "http:// or https://"),
    ],
)
def test_build_sql_rejects_bad_inputs(kwargs, match):
    with pytest.raises(ValueError, match=match):
        _mod.build_vault_sync_sql(**kwargs)


def test_sync_pipes_sql_to_psql_stdin():
    mock_runner = MagicMock(return_value=subprocess.CompletedProcess(args=["psql"], returncode=0))
    sql = _mod.build_vault_sync_sql(tick_secret=SECRET)

    _mod.sync_tick_secret(
        database_url="postgresql://postgres:pw@db.example:6543/postgres",
        sql=sql,
        runner=mock_runner,
    )

    mock_runner.assert_called_once()
    cmd = mock_runner.call_args.args[0]
    assert cmd[:2] == ["psql", "postgresql://postgres:pw@db.example:6543/postgres"]
    assert "--single-transaction" in cmd
    assert mock_runner.call_args.kwargs["input"] == sql


def test_sync_error_never_leaks_secret():
    mock_runner = MagicMock(
        return_value=subprocess.CompletedProcess(
            args=["psql"],
            returncode=1,
            stderr=f"ERROR: failed near {SECRET}",
        )
    )
    sql = _mod.build_vault_sync_sql(tick_secret=SECRET)

    with pytest.raises(RuntimeError, match="psql exited with status 1") as exc_info:
        _mod.sync_tick_secret(
            database_url="postgresql://postgres:pw@db.example:6543/postgres",
            sql=sql,
            runner=mock_runner,
        )
    assert SECRET not in str(exc_info.value)


def test_main_dry_run_prints_only_secret_names(clean_env, capsys):
    clean_env.setenv("INTERNAL_TICK_SECRET", SECRET)
    clean_env.setenv("PUBLIC_APP_URL", "https://traitoro.us")

    rc = _mod.main(["--dry-run"])
    assert rc == 0
    out = capsys.readouterr().out
    assert "internal_tick_secret" in out
    assert "tick_endpoint_url" in out
    assert SECRET not in out
