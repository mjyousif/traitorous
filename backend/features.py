"""Runtime feature flags read from environment variables (fail-closed by default)."""

import logging
import os

from pydantic import BaseModel

logger = logging.getLogger("diplomacy.features")

_TRUTHY = frozenset({"1", "true", "yes", "on"})
_FALSY = frozenset({"0", "false", "no", "off"})


class FeatureFlags(BaseModel):
    """Public runtime feature flags returned by `GET /api/features`."""

    map_studio: bool = False


def parse_bool_env(name: str, *, default: bool = False) -> bool:
    """Parse a boolean environment variable, failing closed to `default` on unset or unknown values."""
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    normalized = raw.strip().lower()
    if normalized in _TRUTHY:
        return True
    if normalized in _FALSY:
        return False
    logger.warning("Unrecognized boolean value for %s=%r; using default=%s", name, raw, default)
    return default


def is_map_studio_enabled() -> bool:
    """Whether the Map & Nation Creator Studio UI and `/api/studio/maps/*` API are enabled."""
    return parse_bool_env("ENABLE_MAP_STUDIO", default=False)


def get_feature_flags() -> FeatureFlags:
    """Return the current public runtime feature flags."""
    return FeatureFlags(map_studio=is_map_studio_enabled())
