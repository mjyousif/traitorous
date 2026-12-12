"""`scripts/e2e_runner.py list` must not crash on a console that cannot encode every character."""

import os
import subprocess
import sys
from pathlib import Path

RUNNER = Path(__file__).resolve().parents[3] / "scripts" / "e2e_runner.py"


def test_list_survives_a_cp1252_console():
    # Windows consoles and pipes default to cp1252, which has no glyph for
    # some characters used in scenario descriptions (e.g. the menu icon ≡).
    env = {**os.environ, "PYTHONIOENCODING": "cp1252"}
    result = subprocess.run(  # noqa: S603 - fixed argv, no user input
        [sys.executable, str(RUNNER), "list"],
        capture_output=True,
        env=env,
        timeout=60,
    )
    assert result.returncode == 0, result.stderr.decode("cp1252", "replace")
    assert b"Traceback" not in result.stderr
