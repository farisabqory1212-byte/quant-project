"""TTL cache with stale-while-revalidate (SWR) semantics.

Contract used by every router:
- fresh hit  -> served immediately (sub-100ms, zero provider calls)
- stale hit  -> stale value served immediately, a single background
                task refreshes the entry (request coalesced per key)
- miss       -> caller awaits the fetch once, result cached

This is the core defense against free-tier rate limits: the provider
is only hit when data is actually older than its TTL.
"""
import asyncio
import logging
import time
from typing import Any, Awaitable, Callable

log = logging.getLogger("quant.cache")


class SWRCache:
    def __init__(self) -> None:
        # key -> (stored_at_monotonic, ttl_seconds, value)
        self._store: dict[str, tuple[float, float, Any]] = {}
        self._locks: dict[str, asyncio.Lock] = {}
        self.stats = {"hits": 0, "stale": 0, "misses": 0, "refresh_fail": 0}

    # -- sync access ---------------------------------------------------

    def peek(self, key: str) -> tuple[Any, str]:
        entry = self._store.get(key)
        if entry is None:
            return None, "miss"
        stored_at, ttl, value = entry
        state = "fresh" if (time.monotonic() - stored_at) < ttl else "stale"
        return value, state

    def put(self, key: str, value: Any, ttl: float) -> None:
        self._store[key] = (time.monotonic(), ttl, value)

    def entry_age(self, key: str) -> float | None:
        entry = self._store.get(key)
        return None if entry is None else time.monotonic() - entry[0]

    # -- async access ---------------------------------------------------

    async def get_or_fetch(
        self,
        key: str,
        fetch: Callable[[], Awaitable[Any]],
        ttl: float,
    ) -> tuple[Any, str]:
        value, state = self.peek(key)
        if state == "fresh":
            self.stats["hits"] += 1
            return value, "fresh"

        if state == "stale":
            self.stats["stale"] += 1
            self._schedule_refresh(key, fetch, ttl)
            return value, "stale"

        # miss: single-flight the fetch per key
        lock = self._locks.setdefault(key, asyncio.Lock())
        async with lock:
            value, state = self.peek(key)
            if state in ("fresh", "stale"):
                if state == "stale":
                    self._schedule_refresh(key, fetch, ttl)
                return value, state
            value = await fetch()
            self.put(key, value, ttl)
            self.stats["misses"] += 1
            return value, "fresh"

    def _schedule_refresh(self, key: str, fetch: Callable[[], Awaitable[Any]], ttl: float) -> None:
        lock = self._locks.setdefault(key, asyncio.Lock())
        if lock.locked():
            return  # refresh already in flight for this key

        async def _refresh() -> None:
            async with lock:
                try:
                    value = await fetch()
                    self.put(key, value, ttl)
                except Exception as exc:  # keep serving stale data
                    self.stats["refresh_fail"] += 1
                    log.warning("background refresh failed for %s: %s", key, exc)

        asyncio.get_running_loop().create_task(_refresh())

    def snapshot(self) -> dict:
        return {**self.stats, "entries": len(self._store)}


cache = SWRCache()
