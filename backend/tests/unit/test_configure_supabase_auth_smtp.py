"""Unit tests for `scripts/configure_supabase_auth_smtp.py` (Supabase Auth → Amazon SES SMTP)."""

import importlib.util
import sys
from pathlib import Path
from unittest.mock import MagicMock

import httpx
import pytest

REPO_ROOT = Path(__file__).resolve().parents[3]
SCRIPT_PATH = REPO_ROOT / "scripts" / "configure_supabase_auth_smtp.py"

_spec = importlib.util.spec_from_file_location("configure_supabase_auth_smtp", SCRIPT_PATH)
assert _spec is not None and _spec.loader is not None
_mod = importlib.util.module_from_spec(_spec)
sys.modules["configure_supabase_auth_smtp"] = _mod
_spec.loader.exec_module(_mod)

SMTP_USER = "AKIA_TEST_SMTP_USER"
SMTP_PASS = "ses_smtp_password_secret"
_ENV_VARS = (
    "SES_SMTP_USER",
    "SES_SMTP_PASS",
    "AWS_SES_REGION",
    "SUPABASE_ACCESS_TOKEN",
    "SUPABASE_PROJECT_REF",
    "SUPABASE_URL",
    "VITE_SUPABASE_URL",
    "AUTH_EMAIL_SENDER",
    "AUTH_EMAILS_PER_HOUR",
)


@pytest.fixture
def clean_env(monkeypatch):
    for name in _ENV_VARS:
        monkeypatch.delenv(name, raising=False)
    return monkeypatch


def test_payload_points_at_amazon_ses_and_raises_rate_limit():
    payload = _mod.build_auth_smtp_payload(smtp_user=SMTP_USER, smtp_pass=SMTP_PASS)
    assert payload == {
        "smtp_host": "email-smtp.us-east-1.amazonaws.com",
        "smtp_port": "465",
        "smtp_user": SMTP_USER,
        "smtp_pass": SMTP_PASS,
        "smtp_admin_email": "noreply@mail.traitoro.us",
        "smtp_sender_name": "Traitorous",
        "smtp_max_frequency": 60,
        "rate_limit_email_sent": _mod.DEFAULT_EMAILS_PER_HOUR,
    }
    assert payload["rate_limit_email_sent"] > 2


def test_payload_touches_only_smtp_and_email_rate_fields():
    payload = _mod.build_auth_smtp_payload(smtp_user=SMTP_USER, smtp_pass=SMTP_PASS)
    assert all(k.startswith(("smtp_", "rate_limit_email_")) for k in payload)
    for forbidden in ("site_url", "external_google_enabled", "mailer_templates_magic_link_content"):
        assert forbidden not in payload


@pytest.mark.parametrize(
    ("kwargs", "match"),
    [
        ({"smtp_user": "", "smtp_pass": SMTP_PASS}, "Missing SES_SMTP_USER"),
        ({"smtp_user": SMTP_USER, "smtp_pass": ""}, "Missing SES_SMTP_PASS"),
        (
            {"smtp_user": SMTP_USER, "smtp_pass": SMTP_PASS, "region": "us-east-1;bad"},
            "Invalid AWS SES region",
        ),
        (
            {"smtp_user": SMTP_USER, "smtp_pass": SMTP_PASS, "sender_email": "noreply@gmail.com"},
            "traitoro.us",
        ),
        (
            {"smtp_user": SMTP_USER, "smtp_pass": SMTP_PASS, "sender_email": "not-an-address"},
            "traitoro.us",
        ),
        (
            {"smtp_user": SMTP_USER, "smtp_pass": SMTP_PASS, "sender_name": "Diplomacy"},
            "sender name",
        ),
        (
            {"smtp_user": SMTP_USER, "smtp_pass": SMTP_PASS, "emails_per_hour": 0},
            "at least 1",
        ),
    ],
)
def test_payload_rejects_bad_inputs(kwargs, match):
    with pytest.raises(ValueError, match=match):
        _mod.build_auth_smtp_payload(**kwargs)


def test_redact_hides_only_the_password():
    payload = _mod.build_auth_smtp_payload(smtp_user=SMTP_USER, smtp_pass=SMTP_PASS)
    safe = _mod.redact(payload)
    assert safe["smtp_pass"] == "<redacted>"
    assert SMTP_PASS not in repr(safe)
    assert {k: v for k, v in safe.items() if k != "smtp_pass"} == {
        k: v for k, v in payload.items() if k != "smtp_pass"
    }


def test_configure_dry_run_skips_api_and_live_patches_config_auth():
    payload = _mod.build_auth_smtp_payload(smtp_user=SMTP_USER, smtp_pass=SMTP_PASS)
    client = MagicMock(spec=httpx.Client)
    _mod.configure_auth_smtp(
        project_ref="proj123", access_token="", payload=payload, dry_run=True, client=client
    )
    client.patch.assert_not_called()

    client.patch.return_value = httpx.Response(200, json={})
    _mod.configure_auth_smtp(
        project_ref="proj123", access_token="sbp_secret", payload=payload, client=client
    )
    call = client.patch.call_args
    assert call.args[0] == "https://api.supabase.com/v1/projects/proj123/config/auth"
    assert call.kwargs["headers"]["Authorization"] == "Bearer sbp_secret"
    assert call.kwargs["json"] == payload


def test_configure_errors_never_echo_the_response_body():
    payload = _mod.build_auth_smtp_payload(smtp_user=SMTP_USER, smtp_pass=SMTP_PASS)
    client = MagicMock(spec=httpx.Client)
    with pytest.raises(ValueError, match="SUPABASE_ACCESS_TOKEN"):
        _mod.configure_auth_smtp(
            project_ref="proj123", access_token="", payload=payload, client=client
        )

    client.patch.return_value = httpx.Response(400, text=f'{{"smtp_pass": "{SMTP_PASS}"}}')
    with pytest.raises(RuntimeError, match="HTTP 400") as exc:
        _mod.configure_auth_smtp(
            project_ref="proj123", access_token="sbp_secret", payload=payload, client=client
        )
    assert SMTP_PASS not in str(exc.value)


def test_cli_dry_run_prints_redacted_settings(clean_env, capsys):
    clean_env.setenv("SES_SMTP_USER", SMTP_USER)
    clean_env.setenv("SES_SMTP_PASS", SMTP_PASS)
    clean_env.setenv("AWS_SES_REGION", "us-east-2")
    clean_env.setenv("AUTH_EMAILS_PER_HOUR", "450")
    assert _mod.main(["--dry-run"]) == 0
    out = capsys.readouterr().out
    assert "Dry-run validated Amazon SES SMTP" in out
    assert "smtp_host = email-smtp.us-east-2.amazonaws.com" in out
    assert "rate_limit_email_sent = 450" in out
    assert "smtp_pass = <redacted>" in out
    assert SMTP_PASS not in out


def test_cli_fails_without_credentials(clean_env, capsys):
    assert _mod.main(["--dry-run"]) == 1
    assert "SES_SMTP_USER" in capsys.readouterr().err


def test_cli_live_run_needs_a_project_ref(clean_env, capsys):
    clean_env.setenv("SES_SMTP_USER", SMTP_USER)
    clean_env.setenv("SES_SMTP_PASS", SMTP_PASS)
    clean_env.setenv("SUPABASE_ACCESS_TOKEN", "sbp_secret")
    assert _mod.main([]) == 1
    assert "project ref" in capsys.readouterr().err
