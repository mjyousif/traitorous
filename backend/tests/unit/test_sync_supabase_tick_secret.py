"""Unit tests for `scripts/sync_supabase_tick_secret.py`."""

import importlib.util
import sys
from pathlib import Path
from unittest.mock import MagicMock

import httpx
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
    "SUPABASE_ACCESS_TOKEN",
    "SUPABASE_PROJECT_REF",
    "SUPABASE_URL",
    "VITE_SUPABASE_URL",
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


def test_sync_posts_to_management_api_database_query():
    mock_client = MagicMock(spec=httpx.Client)
    mock_client.post.return_value = httpx.Response(201, json=[])
    sql = _mod.build_vault_sync_sql(tick_secret=SECRET)

    _mod.sync_tick_secret(
        project_ref="ykdolgwnvebuilhpvrih",
        access_token="sbp_test_token",
        sql=sql,
        client=mock_client,
    )

    mock_client.post.assert_called_once()
    url = mock_client.post.call_args.args[0]
    assert url.endswith("/v1/projects/ykdolgwnvebuilhpvrih/database/query")
    assert mock_client.post.call_args.kwargs["headers"]["Authorization"] == "Bearer sbp_test_token"
    assert mock_client.post.call_args.kwargs["json"] == {"query": sql}


def test_sync_error_never_leaks_secret():
    mock_client = MagicMock(spec=httpx.Client)
    mock_client.post.return_value = httpx.Response(403, text=f"Forbidden: {SECRET}")
    sql = _mod.build_vault_sync_sql(tick_secret=SECRET)

    with pytest.raises(RuntimeError, match="HTTP 403") as exc_info:
        _mod.sync_tick_secret(
            project_ref="ykdolgwnvebuilhpvrih",
            access_token="sbp_test_token",
            sql=sql,
            client=mock_client,
        )
    assert SECRET not in str(exc_info.value)


def test_main_dry_run_prints_only_secret_names(clean_env, capsys):
    clean_env.setenv("INTERNAL_TICK_SECRET", SECRET)
    clean_env.setenv("PUBLIC_APP_URL", "https://traitoro.us")
    clean_env.setenv("VITE_SUPABASE_URL", "https://ykdolgwnvebuilhpvrih.supabase.co")

    rc = _mod.main(["--dry-run"])
    assert rc == 0
    out = capsys.readouterr().out
    assert "internal_tick_secret" in out
    assert "tick_endpoint_url" in out
    assert SECRET not in out
