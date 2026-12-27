"""Shared ISO-8601 UTC timestamp parsing and epoch conversion helpers."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any


def parse_iso_utc(stamp: str | None) -> datetime | None:
    """Parse an ISO-8601 timestamp string into a timezone-aware UTC `datetime`, or None."""
    if not stamp:
        return None
    raw = stamp.strip()
    if not raw:
        return None
    try:
        dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


def iso_timestamp(stamp: str | None) -> float:
    """Parse an ISO-8601 timestamp string to a Unix epoch float, returning 0.0 when invalid."""
    dt = parse_iso_utc(stamp)
    return dt.timestamp() if dt is not None else 0.0


def parse_iso_timestamp_to_epoch(val: Any) -> float | None:
    """Convert an ISO-8601 timestamp string or numeric epoch to a Unix float, or None."""
    if val is None:
        return None
    if isinstance(val, int | float):
        return float(val)
    if isinstance(val, str):
        dt = parse_iso_utc(val)
        return dt.timestamp() if dt is not None else None
    return None


def epoch_to_iso_timestamp(val: float | None) -> str | None:
    """Convert a Unix epoch float to an ISO-8601 UTC timestamp string."""
    if val is None:
        return None
    return datetime.fromtimestamp(float(val), tz=UTC).isoformat()
