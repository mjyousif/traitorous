"""Safe lookup of a file the single-page app serves from its static build directory."""

from pathlib import Path


def resolve_static_path(static_root: str, requested: str) -> str | None:
    """Return the file `requested` names inside static_root, or None if it is missing or outside it."""
    root = Path(static_root).resolve()
    try:
        candidate = (root / requested).resolve()
        if candidate.is_relative_to(root) and candidate.is_file():
            return str(candidate)
    except (OSError, ValueError):
        pass
    return None
