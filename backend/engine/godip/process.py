"""The `godip-bridge` program: started on the first question, and kept running for the next ones.

The rules engine is `godip`, a Go library. `godip-bridge/` at the top of the repository wraps it in
a program that reads one JSON request per line and answers each with one line. It keeps nothing
between requests, so one that dies is simply started again and asked again.
"""

import atexit
import json
import os
import shutil
import subprocess
import sys
import threading
from collections.abc import Callable
from pathlib import Path
from typing import Any

BRIDGE_ENV = "GODIP_BRIDGE_BIN"
_NAME = "godip-bridge.exe" if sys.platform == "win32" else "godip-bridge"
# Where the scripts build it: `godip-bridge/bin/` next to `backend/`.
_BUILT = Path(__file__).resolve().parents[3] / "godip-bridge" / "bin" / _NAME


class GodipError(RuntimeError):
    """The rules engine could not answer."""


class GodipUnavailableError(GodipError):
    """There is no `godip-bridge` that runs."""


def find_bridge() -> str:
    """The program to run: `GODIP_BRIDGE_BIN`, else the one the scripts built, else on the PATH."""
    configured = os.environ.get(BRIDGE_ENV)
    if configured:
        return configured
    if _BUILT.is_file():
        return str(_BUILT)
    on_path = shutil.which(_NAME)
    if on_path:
        return on_path
    raise GodipUnavailableError(
        "The rules engine is not built. Install Go (https://go.dev/dl/) and run "
        f"`python scripts/build_bridge.py`, or set {BRIDGE_ENV} to a godip-bridge program."
    )


class BridgeProcess:
    """One `godip-bridge`, asked one question at a time by any number of threads."""

    def __init__(self, command: Callable[[], list[str]] = lambda: [find_bridge()]) -> None:
        self._command = command
        self._lock = threading.Lock()
        self._process: subprocess.Popen[bytes] | None = None
        self._last_id = 0
        atexit.register(self.close)

    def ask(self, op: str, body: str) -> dict[str, Any]:
        """The bridge's answer to `op`. `body` is the rest of the request: the members of a JSON
        object, without the braces."""
        with self._lock:
            try:
                reply = self._exchange(op, body)
            except OSError:
                # It died, between questions or on this one. A new one can answer: asking twice
                # changes nothing.
                self._stop()
                try:
                    reply = self._exchange(op, body)
                except OSError as ex:
                    self._stop()
                    raise GodipError(f"godip-bridge stopped while asked to {op}: {ex}") from ex
        if "error" in reply:
            raise GodipError(f"godip-bridge could not {op}: {reply['error']}")
        return reply["result"]

    def close(self) -> None:
        """Stop the program. The next question starts it again."""
        with self._lock:
            self._stop()

    def _exchange(self, op: str, body: str) -> dict[str, Any]:
        process = self._running()
        self._last_id += 1
        process.stdin.write(f'{{"id":{self._last_id},"op":"{op}",{body}}}\n'.encode())
        process.stdin.flush()
        line = process.stdout.readline()
        if not line.endswith(b"\n"):
            raise BrokenPipeError("it closed its output")
        reply = json.loads(line)
        if reply.get("id") != self._last_id:
            raise BrokenPipeError("it answered another question")
        return reply

    def _running(self) -> subprocess.Popen[bytes]:
        if self._process is None:
            command = self._command()
            try:
                self._process = subprocess.Popen(  # noqa: S603 - our own program and settings
                    command,
                    stdin=subprocess.PIPE,
                    stdout=subprocess.PIPE,
                    creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                )
            except OSError as ex:
                raise GodipUnavailableError(f"Cannot run the rules engine: {ex}") from ex
        return self._process

    def _stop(self) -> None:
        process, self._process = self._process, None
        if process is None:
            return
        try:
            process.stdin.close()  # It ends when its input does.
            process.wait(timeout=2)
        except (OSError, subprocess.TimeoutExpired):
            process.kill()
            process.wait()
        finally:
            process.stdout.close()
