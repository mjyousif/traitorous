"""Runtime feature flags read from environment variables (fail-closed by default)."""

import json
import logging
import os
import re
from pathlib import Path

from pydantic import BaseModel

logger = logging.getLogger("diplomacy.features")

_TRUTHY = frozenset({"1", "true", "yes", "on"})
_FALSY = frozenset({"0", "false", "no", "off"})


class CopyrightAgent(BaseModel):
    """The DMCA designated agent registered with the US Copyright Office (17 U.S.C. §512(c)(2)).

    The statute asks for the agent's name, address, phone and email on the site, and the Copyright
    Office publishes them in its directory, so all of it is public. The Terms of Service page shows
    it so a rights holder knows where to send a takedown notice.
    """

    name: str
    address: str
    phone: str
    email: str
    designation: str


class FeatureFlags(BaseModel):
    """Public runtime feature flags returned by `GET /api/features`."""

    map_studio: bool = True
    map_studio_publish: bool = False
    aero_theme: bool = False
    copyright_agent: CopyrightAgent | None = None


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


COPYRIGHT_AGENT_PATH = Path(__file__).with_name("copyright_agent.json")
_DESIGNATION = re.compile(r"^DMCA-\d{6,}$")
_EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_AGENT_FIELDS = ("name", "address", "phone", "email", "designation")


def get_copyright_agent() -> CopyrightAgent | None:
    """The registered DMCA agent from `copyright_agent.json`, or None until every field is filled
    in and the designation looks like the Copyright Office's `DMCA-<number>`."""
    try:
        raw = json.loads(COPYRIGHT_AGENT_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        logger.warning(
            "Could not read %s; treating the DMCA agent as unregistered", COPYRIGHT_AGENT_PATH
        )
        return None
    if not isinstance(raw, dict):
        return None
    values = {field: raw.get(field) for field in _AGENT_FIELDS}
    if all(value is None for value in values.values()):
        return None
    if not all(isinstance(value, str) and value.strip() for value in values.values()):
        logger.warning("Ignoring %s: every field must be filled in", COPYRIGHT_AGENT_PATH.name)
        return None
    agent = CopyrightAgent(**{field: value.strip() for field, value in values.items()})
    if not _EMAIL.match(agent.email) or not _DESIGNATION.match(agent.designation):
        logger.warning(
            "Ignoring %s: email must be an address and designation must look like DMCA-1234567",
            COPYRIGHT_AGENT_PATH.name,
        )
        return None
    return agent


def is_map_studio_enabled() -> bool:
    """Whether the Map & Nation Creator Studio UI, validation, and ephemeral playtesting are enabled.

    Authoring, validation, and in-memory sandbox playtesting are public so players can experiment
    and give feedback; saving, updating, deleting, and publishing custom maps remain gated by
    `is_map_studio_publish_enabled()`.
    """
    return True


def is_map_studio_publish_enabled() -> bool:
    """Whether creating, updating, deleting, and publishing custom maps is enabled."""
    return parse_bool_env("ENABLE_MAP_STUDIO", default=False)


def is_aero_theme_enabled() -> bool:
    """Whether players may pick the Frutiger Aero theme. A theme is drawn only in the browser, so
    there is no endpoint to guard: the frontend reads this flag and hides the theme."""
    return parse_bool_env("ENABLE_AERO_THEME", default=False)


def get_feature_flags() -> FeatureFlags:
    """Return the current public runtime feature flags."""
    return FeatureFlags(
        map_studio=is_map_studio_enabled(),
        map_studio_publish=is_map_studio_publish_enabled(),
        aero_theme=is_aero_theme_enabled(),
        copyright_agent=get_copyright_agent(),
    )
