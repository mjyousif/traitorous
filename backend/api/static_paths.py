"""Safe lookup of a file the single-page app serves from its static build directory."""

import mimetypes
from pathlib import Path

# python:3.13-slim has no /etc/mime.types, so FileResponse would serve the web app
# manifest as text/plain. Register its type so browsers get application/manifest+json.
mimetypes.add_type("application/manifest+json", ".webmanifest")


def resolve_static_path(static_root: str, requested: str) -> str | None:
    """Return the file `requested` names inside static_root, or None if it is missing or outside it."""
    if not requested or requested.startswith(("/", "\\")) or "\x00" in requested:
        return None
    root = Path(static_root).resolve()
    try:
        candidate = (root / requested).resolve()
        if candidate.is_relative_to(root) and candidate.is_file():
            return str(candidate)
    except (OSError, ValueError):
        pass
    return None
