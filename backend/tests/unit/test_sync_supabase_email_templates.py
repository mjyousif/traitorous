"""Unit tests for `scripts/sync_supabase_email_templates.py` and `supabase/templates/`."""

import importlib.util
import sys
from pathlib import Path
from unittest.mock import MagicMock

import httpx
import pytest

REPO_ROOT = Path(__file__).resolve().parents[3]
SCRIPT_PATH = REPO_ROOT / "scripts" / "sync_supabase_email_templates.py"

_spec = importlib.util.spec_from_file_location("sync_supabase_email_templates", SCRIPT_PATH)
assert _spec is not None and _spec.loader is not None
_mod = importlib.util.module_from_spec(_spec)
sys.modules["sync_supabase_email_templates"] = _mod
_spec.loader.exec_module(_mod)


def test_repo_templates_exist_contain_confirmation_url_and_have_no_trademark():
    payload = _mod.build_auth_template_payload()
    expected_keys = {
        "mailer_subjects_confirmation",
        "mailer_templates_confirmation_content",
        "mailer_subjects_magic_link",
        "mailer_templates_magic_link_content",
        "mailer_subjects_recovery",
        "mailer_templates_recovery_content",
        "mailer_subjects_email_change",
        "mailer_templates_email_change_content",
    }
    assert set(payload) == expected_keys
    for key, value in payload.items():
        assert "diplomacy" not in value.lower()
        assert "traitorous" in value.lower()
        if key.startswith("mailer_templates_"):
            assert "{{ .ConfirmationURL }}" in value


def test_extract_project_ref_parses_supabase_url_and_rejects_invalid():
    assert _mod.extract_project_ref("https://abcdefghijklmnopqrst.supabase.co") == (
        "abcdefghijklmnopqrst"
    )
    assert _mod.extract_project_ref("https://my-proj.supabase.co/") == "my-proj"
    for bad in ("http://abc.supabase.co", "https://example.com", "not-a-url", ""):
        with pytest.raises(ValueError):
            _mod.extract_project_ref(bad)


def test_payload_touches_only_email_template_and_subject_fields():
    payload = _mod.build_auth_template_payload()
    assert all(k.startswith(("mailer_subjects_", "mailer_templates_")) for k in payload)
    for forbidden in ("site_url", "smtp_host", "external_google_enabled", "passkey"):
        assert forbidden not in payload


def test_sync_email_templates_dry_run_and_live_patch():
    mock_client = MagicMock(spec=httpx.Client)
    dry_payload = _mod.sync_email_templates(
        project_ref="proj123",
        access_token="",
        dry_run=True,
        client=mock_client,
    )
    assert len(dry_payload) == 8
    mock_client.patch.assert_not_called()

    mock_client.patch.return_value = httpx.Response(200, json={})
    _mod.sync_email_templates(
        project_ref="proj123",
        access_token="sbp_secret",
        dry_run=False,
        client=mock_client,
    )
    mock_client.patch.assert_called_once()
    call = mock_client.patch.call_args
    assert call.args[0] == "https://api.supabase.com/v1/projects/proj123/config/auth"
    assert call.kwargs["headers"]["Authorization"] == "Bearer sbp_secret"
    assert set(call.kwargs["json"]) == set(dry_payload)


def test_sync_email_templates_raises_on_http_error_or_missing_token():
    mock_client = MagicMock(spec=httpx.Client)
    with pytest.raises(ValueError, match="SUPABASE_ACCESS_TOKEN"):
        _mod.sync_email_templates(
            project_ref="proj123", access_token="", dry_run=False, client=mock_client
        )

    mock_client.patch.return_value = httpx.Response(401, text="unauthorized")
    with pytest.raises(RuntimeError, match="HTTP 401"):
        _mod.sync_email_templates(
            project_ref="proj123",
            access_token="bad_token",
            dry_run=False,
            client=mock_client,
        )


def test_cli_dry_run_exits_zero_without_credentials(monkeypatch, capsys):
    monkeypatch.delenv("SUPABASE_ACCESS_TOKEN", raising=False)
    monkeypatch.delenv("SUPABASE_PROJECT_REF", raising=False)
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.delenv("VITE_SUPABASE_URL", raising=False)
    assert _mod.main(["--dry-run"]) == 0
    out = capsys.readouterr().out
    assert "Dry-run validated 4 Supabase Auth email templates" in out
