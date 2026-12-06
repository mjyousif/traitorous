"""Where this process runs: on a developer's machine or hosted. The one place that decides.

Everything that only belongs on a developer's machine (unsigned demo tokens, the test seed
endpoint, seats claimed without an account, the interactive API docs) asks this module, and every
answer fails closed: on Cloud Run (`K_SERVICE`/`K_REVISION`, which Cloud Run always sets) or under
`ENVIRONMENT=production`, nothing here turns on, whatever else the environment says. So a dev flag
that leaks into a deployment is inert.

Local mode itself is opt-in: `ENVIRONMENT=development` or `test` (the launchers, the E2E runner and
the test suite set one). A process with neither set is treated as production.
"""

import os

LOCAL_ENVIRONMENTS = ("development", "test")


def hosted_reason() -> str | None:
    """Why this process is not a developer's machine, or None when nothing says it is hosted."""
    if os.getenv("K_SERVICE") or os.getenv("K_REVISION"):
        return "it is running on Cloud Run (K_SERVICE is set)"
    if os.getenv("ENVIRONMENT", "").lower() == "production":
        return "ENVIRONMENT=production"
    return None


def is_hosted() -> bool:
    """True on Cloud Run or under `ENVIRONMENT=production`."""
    return hosted_reason() is not None


def is_local_dev() -> bool:
    """True only on a developer's machine that asked for local mode (`ENVIRONMENT=development|test`)."""
    if is_hosted():
        return False
    return os.getenv("ENVIRONMENT", "").lower() in LOCAL_ENVIRONMENTS


def guest_seats_allowed() -> bool:
    """Whether a caller with no account may create, claim or command a seat.

    The app itself asks for an account before creating or joining a match, so seats without an
    account exist only for local development and tests. In production a caller with no token
    never holds a seat: they may watch, use the Solo Sandbox and the shared default board.
    """
    return is_local_dev()
