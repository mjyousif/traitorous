"""Local development versus hosted: one module decides, and hosted always wins."""

import pytest
from runtime_mode import guest_seats_allowed, is_hosted, is_local_dev


@pytest.fixture
def clean_env(monkeypatch):
    for name in ("ENVIRONMENT", "K_SERVICE", "K_REVISION", "ALLOW_INSECURE_DEV_AUTH"):
        monkeypatch.delenv(name, raising=False)
    return monkeypatch


def test_nothing_set_is_treated_as_production(clean_env):
    assert not is_hosted()
    assert not is_local_dev()
    assert not guest_seats_allowed()


@pytest.mark.parametrize("environment", ["development", "test", "DEVELOPMENT"])
def test_local_mode_is_opt_in(clean_env, environment):
    clean_env.setenv("ENVIRONMENT", environment)
    assert is_local_dev()
    assert guest_seats_allowed()


@pytest.mark.parametrize(
    "hosted_var, value",
    [
        ("K_SERVICE", "traitorous"),
        ("K_REVISION", "traitorous-00001"),
        ("ENVIRONMENT", "production"),
    ],
)
def test_hosted_turns_local_mode_off_whatever_else_is_set(clean_env, hosted_var, value):
    clean_env.setenv("ENVIRONMENT", "development")
    clean_env.setenv("ALLOW_INSECURE_DEV_AUTH", "true")
    clean_env.setenv(hosted_var, value)
    assert is_hosted()
    assert not is_local_dev()
    assert not guest_seats_allowed()
