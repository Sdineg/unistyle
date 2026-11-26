"""Rate limit rule model and builder.

Kept separate from :mod:`app.rate_limit` so the rules can be imported and
tested without FastAPI/Starlette installed (the CI stdlib test job does not
install backend requirements).
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class RateLimitRule:
    """Allowed number of requests per window for one path/method pair."""

    limit: int
    window_seconds: int
    method: str = "POST"


def _positive(value: int, fallback: int) -> int:
    try:
        parsed = int(value)
    except (TypeError, ValueError):
        return fallback
    return parsed if parsed >= 1 else fallback


def build_default_rules(
    api_prefix: str,
    *,
    auth_attempts: int = 10,
    auth_window: int = 60,
    documents_attempts: int = 120,
    documents_window: int = 60,
) -> dict[str, RateLimitRule]:
    """Return the endpoint -> rule mapping using the configured limits.

    Invalid (non-positive) values fall back to the secure defaults instead of
    disabling the limiter or creating a zero-length window.
    """

    prefix = api_prefix.rstrip("/")
    auth_rule = RateLimitRule(
        _positive(auth_attempts, 10),
        _positive(auth_window, 60),
    )
    documents_rule = RateLimitRule(
        _positive(documents_attempts, 120),
        _positive(documents_window, 60),
    )
    return {
        f"{prefix}/auth/login": auth_rule,
        f"{prefix}/auth/token": auth_rule,
        f"{prefix}/auth/register": auth_rule,
        f"{prefix}/auth/change-password": auth_rule,
        f"{prefix}/documents/lint": documents_rule,
        f"{prefix}/documents/autofix": documents_rule,
    }
