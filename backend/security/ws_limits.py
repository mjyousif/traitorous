"""Connection and inbound-message limits for WebSocket endpoints."""

from __future__ import annotations

import time
from collections import Counter, deque

MAX_WS_CONNECTIONS_PER_IP = 25
MAX_WS_CONNECTIONS_GLOBAL = 500
WS_MESSAGE_LIMIT = 30
WS_MESSAGE_WINDOW_SECONDS = 10.0
# RFC 6455 "Try Again Later" — tells clients the server is temporarily at capacity.
CLOSE_TRY_AGAIN_LATER = 1013


class SocketConnectionTracker:
    """Tracks live WebSocket counts globally and per client IP."""

    def __init__(
        self,
        *,
        max_per_ip: int = MAX_WS_CONNECTIONS_PER_IP,
        max_global: int = MAX_WS_CONNECTIONS_GLOBAL,
    ) -> None:
        self.max_per_ip = max_per_ip
        self.max_global = max_global
        self.total = 0
        self.by_ip: Counter[str] = Counter()

    def try_acquire(self, ip: str) -> bool:
        if self.total >= self.max_global or self.by_ip[ip] >= self.max_per_ip:
            return False
        self.total += 1
        self.by_ip[ip] += 1
        return True

    def release(self, ip: str) -> None:
        if self.total > 0:
            self.total -= 1
        count = self.by_ip.get(ip, 0)
        if count <= 1:
            self.by_ip.pop(ip, None)
        else:
            self.by_ip[ip] = count - 1

    def reset(self) -> None:
        self.total = 0
        self.by_ip.clear()


class SocketMessageRateLimiter:
    """Per-socket sliding-window inbound message limiter."""

    def __init__(
        self,
        limit: int = WS_MESSAGE_LIMIT,
        window: float = WS_MESSAGE_WINDOW_SECONDS,
    ) -> None:
        self.limit = limit
        self.window = window
        self._timestamps: deque[float] = deque()

    def allow(self) -> bool:
        now = time.monotonic()
        while self._timestamps and now - self._timestamps[0] > self.window:
            self._timestamps.popleft()
        if len(self._timestamps) >= self.limit:
            return False
        self._timestamps.append(now)
        return True


WS_CONNECTION_TRACKER = SocketConnectionTracker()
