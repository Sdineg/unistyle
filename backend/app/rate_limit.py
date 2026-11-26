"""In-memory per-process rate limiting middleware.

The limiter uses a fixed window per (client IP, path) pair. It is deliberately
process-local: when uvicorn runs with several workers (or the app is scaled to
several containers) every worker keeps its own counters, so the effective
cluster-wide limit is ``workers * limit``. For a distributed deployment use a
shared backend (Redis, reverse-proxy limits) instead.
"""

from __future__ import annotations

import asyncio
import math
import time
from dataclasses import dataclass
from typing import Mapping, Sequence

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.types import ASGIApp

from app.rate_limit_rules import (
    PatternRateLimitRule,
    RateLimitRule,
    build_default_pattern_rules,
    build_default_rules,
    match_rate_limit_rule,
)

__all__ = [
    "PatternRateLimitRule",
    "RATE_LIMIT_MESSAGE",
    "RateLimitMiddleware",
    "RateLimitRule",
    "build_default_pattern_rules",
    "build_default_rules",
]

RATE_LIMIT_MESSAGE = "Слишком много запросов. Повторите позже."


@dataclass
class _Bucket:
    window_start: float
    count: int
    window_seconds: int


class RateLimitMiddleware(BaseHTTPMiddleware):
    """Fixed-window rate limiter for a small allowlist of expensive endpoints.

    ``/auth/refresh`` is intentionally not limited so that token rotation keeps
    working for active clients.
    """

    def __init__(
        self,
        app: ASGIApp,
        rules: Mapping[str, RateLimitRule],
        *,
        pattern_rules: Sequence[PatternRateLimitRule] = (),
        trust_proxy_headers: bool = False,
        cleanup_interval_seconds: float = 60.0,
        max_buckets: int = 20_000,
    ) -> None:
        super().__init__(app)
        self._rules = dict(rules)
        self._pattern_rules = tuple(pattern_rules)
        self._trust_proxy_headers = trust_proxy_headers
        self._cleanup_interval = max(1.0, cleanup_interval_seconds)
        self._max_buckets = max(1, max_buckets)
        self._buckets: dict[str, _Bucket] = {}
        self._lock = asyncio.Lock()
        self._last_cleanup = 0.0

    @staticmethod
    def _client_ip(request: Request, trust_proxy_headers: bool) -> str:
        if trust_proxy_headers:
            real_ip = (request.headers.get("x-real-ip") or "").split(",")[0].strip()
            if real_ip:
                return real_ip[:64]
        client = request.client
        return client.host if client is not None else "unknown"

    async def dispatch(self, request: Request, call_next):
        if request.method == "OPTIONS":
            return await call_next(request)

        matched = match_rate_limit_rule(
            request.url.path,
            request.method,
            self._rules,
            self._pattern_rules,
        )
        if matched is None:
            return await call_next(request)

        bucket_scope, limit, window_seconds = matched
        key = f"{self._client_ip(request, self._trust_proxy_headers)}|{bucket_scope}"
        now = time.monotonic()

        async with self._lock:
            self._maybe_cleanup(now)
            bucket = self._buckets.get(key)
            if bucket is None or now - bucket.window_start >= bucket.window_seconds:
                bucket = _Bucket(window_start=now, count=0, window_seconds=window_seconds)
                self._buckets[key] = bucket
            bucket.count += 1

            allowed = bucket.count <= limit
            retry_after = max(1, math.ceil(bucket.window_start + bucket.window_seconds - now))

        if not allowed:
            return JSONResponse(
                status_code=429,
                content={"detail": RATE_LIMIT_MESSAGE},
                headers={"Retry-After": str(retry_after)},
            )
        return await call_next(request)

    def _maybe_cleanup(self, now: float) -> None:
        """Drop expired buckets so the in-memory map does not grow forever.

        Must be called while ``self._lock`` is held.
        """

        if now - self._last_cleanup < self._cleanup_interval:
            return
        self._last_cleanup = now
        expired = [
            key
            for key, bucket in self._buckets.items()
            if now - bucket.window_start >= bucket.window_seconds
        ]
        for key in expired:
            del self._buckets[key]

        if len(self._buckets) > self._max_buckets:
            # Pathological key growth: keep the most recently started windows.
            ordered = sorted(self._buckets.items(), key=lambda item: item[1].window_start)
            excess = len(self._buckets) - self._max_buckets
            for key, _ in ordered[:excess]:
                del self._buckets[key]
