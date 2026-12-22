"""Message content moderation via the OpenAI Moderation API."""

from __future__ import annotations

import logging
import os
import re

import httpx
from fastapi import HTTPException

logger = logging.getLogger(__name__)

OPENAI_MODERATION_URL = "https://api.openai.com/v1/moderations"
DEFAULT_MODERATION_MODEL = "omni-moderation-latest"
MODERATION_TIMEOUT_SECONDS = 5.0

_MODERATION_CLIENT: httpx.AsyncClient | None = None


def _get_api_key() -> str:
    return os.getenv("OPENAI_API_KEY", "").strip()


def _get_model() -> str:
    return os.getenv("OPENAI_MODERATION_MODEL", "").strip() or DEFAULT_MODERATION_MODEL


def get_moderation_client() -> httpx.AsyncClient:
    """Return a shared async HTTP client for OpenAI moderation requests."""
    global _MODERATION_CLIENT
    if _MODERATION_CLIENT is None:
        _MODERATION_CLIENT = httpx.AsyncClient(
            timeout=httpx.Timeout(MODERATION_TIMEOUT_SECONDS),
            limits=httpx.Limits(max_keepalive_connections=5, max_connections=10),
        )
    return _MODERATION_CLIENT


async def close_moderation_client() -> None:
    """Close the shared moderation HTTP client on application shutdown."""
    global _MODERATION_CLIENT
    if _MODERATION_CLIENT is not None:
        await _MODERATION_CLIENT.aclose()
        _MODERATION_CLIENT = None


BLOCKED_CATEGORY_LABELS: dict[str, str] = {
    "hate": "hate",
    "hate/threatening": "hate",
}


_URL_PATTERN = re.compile(
    r"(?:https?://\S+|www\.\S+|(?<![a-z0-9-])(?:[a-z0-9-]+\.)+(?:com|org|net|io|co|gg|me|tv|dev|app|xyz|info|biz|edu|gov|uk|de|fr|ru|ca|au|ai|ly|to|cc|us|eu)(?::\d+)?(?:[/\\]\S*)?(?=$|[\s.,!?;:)>\]'\"]))",
    re.IGNORECASE,
)


def _extract_host(url_match: str) -> str:
    cleaned = url_match.rstrip(".,!?;:)>]'\"")
    # Browsers read a backslash in a web address as a slash.
    without_scheme = re.sub(r"^https?://", "", cleaned, flags=re.IGNORECASE).replace("\\", "/")
    authority = without_scheme.split("/", 1)[0].split("?", 1)[0].split("#", 1)[0]
    if "@" in authority:
        authority = authority.rsplit("@", 1)[1]
    return authority.split(":", 1)[0].lower().rstrip(".")


def _is_allowed_url(url_match: str) -> bool:
    host = _extract_host(url_match)
    return host == "traitoro.us" or host.endswith(".traitoro.us")


def contains_url(text: str) -> bool:
    """Return True if `text` contains a disallowed web link or URL (non-traitoro.us)."""
    return any(not _is_allowed_url(m.group(0)) for m in _URL_PATTERN.finditer(text))


def _flagged_categories(result: dict) -> list[str]:
    """Extract deduplicated blocked category labels flagged in a moderation result."""
    categories = result.get("categories")
    if not isinstance(categories, dict):
        return []
    seen: list[str] = []
    for name, label in BLOCKED_CATEGORY_LABELS.items():
        if categories.get(name) is True and label not in seen:
            seen.append(label)
    return seen


def _flagged_detail(categories: list[str]) -> str:
    if categories:
        joined = ", ".join(categories)
        return f"Your message was flagged by moderation as harmful ({joined}) and cannot be sent."
    return "Your message was flagged by moderation as harmful and cannot be sent."


async def moderate_message(
    text: str,
    *,
    client: httpx.AsyncClient | None = None,
) -> None:
    """Check `text` with the OpenAI Moderation API and raise 422 if flagged.

    No-ops when `OPENAI_API_KEY` is unset or `text` is empty. Transient network,
    timeout, or upstream errors fail open with a warning so chat remains usable.
    """
    if not text.strip():
        return
    if contains_url(text):
        raise HTTPException(
            status_code=422,
            detail="Links and URLs are not allowed in press messages.",
        )
    api_key = _get_api_key()
    if not api_key:
        return

    http = client or get_moderation_client()
    try:
        response = await http.post(
            OPENAI_MODERATION_URL,
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
            },
            json={
                "model": _get_model(),
                "input": text,
            },
        )
    except httpx.HTTPError as ex:
        logger.warning(
            "OpenAI moderation request failed (%s); allowing message.", type(ex).__name__
        )
        return

    if response.status_code != 200:
        logger.warning(
            "OpenAI moderation returned HTTP %s; allowing message.",
            response.status_code,
        )
        return

    try:
        payload = response.json()
        results = payload.get("results")
        if not isinstance(results, list) or not results or not isinstance(results[0], dict):
            logger.warning("OpenAI moderation returned unexpected payload shape; allowing message.")
            return
    except ValueError:
        logger.warning("OpenAI moderation returned invalid JSON; allowing message.")
        return

    flagged_labels = _flagged_categories(results[0])
    if flagged_labels:
        raise HTTPException(
            status_code=422,
            detail=_flagged_detail(flagged_labels),
        )
