"""In-memory hourly question caps: per visitor and overall (per instance)."""
from __future__ import annotations

import threading
import time
from collections import deque
from typing import Callable


class RateLimiter:
    def __init__(self, per_key: int, global_limit: int, window_s: float = 3600, clock: Callable[[], float] = time.monotonic):
        self.per_key = per_key
        self.global_limit = global_limit
        self.window_s = window_s
        self.clock = clock
        self._keys: dict[str, deque[float]] = {}
        self._all: deque[float] = deque()
        self._lock = threading.Lock()
        self._next_sweep = float("-inf")

    def _trim(self, q: deque[float], now: float) -> None:
        while q and q[0] <= now - self.window_s:
            q.popleft()

    def allow(self, key: str) -> bool:
        """Record one request for key; False if either cap is reached."""
        now = self.clock()
        with self._lock:
            self._trim(self._all, now)
            if now >= self._next_sweep:  # forget idle visitors, at most once per window
                self._next_sweep = now + self.window_s
                for k, q in list(self._keys.items()):
                    self._trim(q, now)
                    if not q:
                        del self._keys[k]
            mine = self._keys.setdefault(key, deque())
            self._trim(mine, now)
            if len(mine) >= self.per_key or len(self._all) >= self.global_limit:
                return False
            mine.append(now)
            self._all.append(now)
            return True
