"""Fixtures shared by the API tests."""

import pytest
from tests.auth_helpers import TEST_JWT_SECRET


@pytest.fixture(autouse=True)
def setup_jwt_secret(monkeypatch):
    monkeypatch.setenv("SUPABASE_JWT_SECRET", TEST_JWT_SECRET)
