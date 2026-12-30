#!/usr/bin/env python3
"""Build godip-bridge, the rules engine, into `godip-bridge/bin/`, where the backend finds it.

Needs Go. The dev and test scripts run this for you, and it takes a moment when nothing has
changed. A backend that is already running keeps the old program until it restarts.
"""

import os
import shutil
import subprocess
import sys
from pathlib import Path

BRIDGE_DIR = Path(__file__).resolve().parent.parent / "godip-bridge"
BRIDGE = BRIDGE_DIR / "bin" / ("godip-bridge.exe" if os.name == "nt" else "godip-bridge")


def build_bridge() -> None:
    go = shutil.which("go")
    if go is None:
        sys.exit(
            "Error: Go is required to build the rules engine (godip-bridge), but `go` is not on "
            "your PATH. Install it from https://go.dev/dl/, then open a new terminal."
        )
    print("Building godip-bridge...", flush=True)
    build = subprocess.run(  # noqa: S603 - fixed arguments, go from PATH
        [go, "build", "-trimpath", "-o", str(BRIDGE), "."],
        cwd=BRIDGE_DIR,
        env={**os.environ, "CGO_ENABLED": "0"},
    )
    if build.returncode != 0:
        sys.exit("Error: godip-bridge did not build. See the messages from Go above.")


if __name__ == "__main__":
    build_bridge()
