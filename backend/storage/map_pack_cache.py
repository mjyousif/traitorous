"""In-memory copies of a map pack's layers and art, kept until the pack changes.

Each entry is tagged with the pack version it was read at (`map_packs.updated_at`). While the
pack keeps that version the entry holds, so an unchanged pack is read from Supabase once per
instance instead of once every TTL (#586). An entry read without a version (a pack only the
local fallback knows) lapses after the TTL, as every entry used to. A TTL of 0 turns caching
off.
"""

import time
from typing import Generic, TypeVar

V = TypeVar("V")
Key = str | tuple[str, str]


class PackCache(Generic[V]):
    """Entries keyed by a map id, or a `(map_id, part)` pair, with the version they were read at."""

    def __init__(self, ttl_seconds: float) -> None:
        self._ttl = ttl_seconds
        self._entries: dict[Key, tuple[float, str | None, V]] = {}

    def get(self, key: Key, version: str | None) -> V | None:
        entry = self._entries.get(key)
        if entry is None or self._ttl <= 0:
            return None
        read_at, read_version, value = entry
        if version is not None:
            return value if read_version == version else None
        return value if read_version is None and time.monotonic() - read_at < self._ttl else None

    def put(self, key: Key, version: str | None, value: V) -> None:
        self._entries[key] = (time.monotonic(), version, value)

    def drop(self, map_id: str) -> None:
        for key in [
            k for k in self._entries if k == map_id or (isinstance(k, tuple) and k[0] == map_id)
        ]:
            del self._entries[key]

    def clear(self) -> None:
        self._entries.clear()
