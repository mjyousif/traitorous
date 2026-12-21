"""CORS policy follows runtime_mode.is_hosted(), not just ENVIRONMENT=production (#873)."""

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

BACKEND_DIR = Path(__file__).resolve().parents[2]

_PREFLIGHT_SCRIPT = """
import json
import sys
from fastapi.testclient import TestClient

import main

client = TestClient(main.app)
results = {}
for origin in sys.argv[1:]:
    resp = client.options(
        "/api/features",
        headers={
            "Origin": origin,
            "Access-Control-Request-Method": "GET",
        },
    )
    results[origin] = {
        "status": resp.status_code,
        "allow_origin": resp.headers.get("access-control-allow-origin"),
        "allow_credentials": resp.headers.get("access-control-allow-credentials"),
    }
print(json.dumps(results))
"""


def _probe_cors(env_overrides: dict[str, str], origins: list[str]) -> dict[str, dict]:
    env = os.environ.copy()
    for key in ("ENVIRONMENT", "K_SERVICE", "K_REVISION", "FRONTEND_ORIGIN"):
        env.pop(key, None)
    env.update(env_overrides)
    env["PYTHONPATH"] = str(BACKEND_DIR)

    proc = subprocess.run(  # noqa: S603
        [sys.executable, "-c", _PREFLIGHT_SCRIPT, *origins],
        cwd=str(BACKEND_DIR),
        env=env,
        capture_output=True,
        text=True,
        check=True,
    )
    return json.loads(proc.stdout.strip().splitlines()[-1])


@pytest.mark.parametrize(
    "hosted_env",
    [
        {"K_SERVICE": "traitorous"},
        {"K_REVISION": "traitorous-00001"},
        {"K_SERVICE": "traitorous", "ENVIRONMENT": "development"},
        {"ENVIRONMENT": "production"},
    ],
)
def test_hosted_cors_allows_only_frontend_origin(hosted_env: dict[str, str]):
    results = _probe_cors(
        {**hosted_env, "FRONTEND_ORIGIN": "https://traitoro.us"},
        ["https://traitoro.us", "http://localhost:5173"],
    )

    assert results["https://traitoro.us"]["allow_origin"] == "https://traitoro.us"
    assert results["https://traitoro.us"]["allow_credentials"] == "true"
    assert results["http://localhost:5173"]["allow_origin"] is None


def test_hosted_cors_without_frontend_origin_allows_no_cross_origin():
    results = _probe_cors(
        {"K_SERVICE": "traitorous"},
        ["https://traitoro.us", "http://localhost:5173"],
    )

    assert results["https://traitoro.us"]["allow_origin"] is None
    assert results["http://localhost:5173"]["allow_origin"] is None


def test_local_dev_cors_allows_localhost_origins():
    results = _probe_cors(
        {"ENVIRONMENT": "development"},
        ["http://localhost:5173", "https://traitoro.us"],
    )

    assert results["http://localhost:5173"]["allow_origin"] == "http://localhost:5173"
    assert results["http://localhost:5173"]["allow_credentials"] == "true"
    assert results["https://traitoro.us"]["allow_origin"] is None
