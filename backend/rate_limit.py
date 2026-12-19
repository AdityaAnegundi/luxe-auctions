"""Sliding-window rate limiter with in-memory default and Redis-ready seam."""

import asyncio
import time
from collections import deque
from typing import Deque, Dict, Optional

from fastapi import HTTPException, Request, status


class InMemoryRateLimiter:
    """Thread/async-safe per-key sliding-window rate limiter."""

    def __init__(self) -> None:
        self._buckets: Dict[str, Deque[float]] = {}
        self._lock = asyncio.Lock()

    async def check(self, key: str, limit: int, window_seconds: int = 60) -> None:
        now = time.monotonic()
        cutoff = now - window_seconds
        async with self._lock:
            bucket = self._buckets.get(key)
            if bucket is None:
                bucket = deque()
                self._buckets[key] = bucket
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= limit:
                retry_after = max(1, int(window_seconds - (now - bucket[0])) + 1)
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Rate limit exceeded. Please wait {}s before retrying.".format(retry_after),
                    headers={"Retry-After": str(retry_after)},
                )
            bucket.append(now)

            # Opportunistic cleanup so idle keys don't grow unbounded.
            if len(self._buckets) > 4096:
                stale_keys = [k for k, v in self._buckets.items() if not v or v[-1] <= cutoff]
                for stale_key in stale_keys:
                    self._buckets.pop(stale_key, None)

    async def reset(self) -> None:
        async with self._lock:
            self._buckets.clear()


rate_limiter = InMemoryRateLimiter()


def get_client_ip(request: Request) -> str:
    forwarded = request.headers.get("X-Forwarded-For")
    if forwarded:
        return forwarded.split(",")[0].strip()
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


async def enforce_rate_limit(
    request: Request,
    scope: str,
    limit: int,
    user_id: Optional[str] = None,
    window_seconds: int = 60,
) -> None:
    ip = get_client_ip(request)
    key = "{}:{}:{}".format(scope, ip, user_id or "anon")
    await rate_limiter.check(key=key, limit=limit, window_seconds=window_seconds)
