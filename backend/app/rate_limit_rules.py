"""Rate limit rule model and builder.

Kept separate from :mod:`app.rate_limit` so the rules can be imported and
tested without FastAPI/Starlette installed (the CI stdlib test job does not
install backend requirements).
"""

from __future__ import annotations

from dataclasses import dataclass
import re
from typing import Mapping, Sequence


@dataclass(frozen=True)
class RateLimitRule:
    """Allowed number of requests per window for one path/method pair."""

    limit: int
    window_seconds: int
    method: str = "POST"


@dataclass(frozen=True)
class PatternRateLimitRule:
    """Allowed number of requests per window for parameterized paths."""

    pattern: re.Pattern[str]
    bucket_name: str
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


def build_default_pattern_rules(
    api_prefix: str,
    *,
    export_attempts: int = 20,
    export_window: int = 60,
    upload_attempts: int = 60,
    upload_window: int = 60,
) -> tuple[PatternRateLimitRule, ...]:
    """Return pattern rules covering expensive project export/import/upload routes."""

    prefix = re.escape(api_prefix.rstrip("/"))
    safe_export_limit = _positive(export_attempts, 20)
    safe_export_window = _positive(export_window, 60)
    safe_upload_limit = _positive(upload_attempts, 60)
    safe_upload_window = _positive(upload_window, 60)

    return (
        PatternRateLimitRule(
            pattern=re.compile(rf"^{prefix}/projects/import-draft$"),
            bucket_name="projects:import-draft",
            limit=safe_export_limit,
            window_seconds=safe_export_window,
        ),
        PatternRateLimitRule(
            pattern=re.compile(rf"^{prefix}/projects/[^/]+/export$"),
            bucket_name="projects:export",
            limit=safe_export_limit,
            window_seconds=safe_export_window,
        ),
        PatternRateLimitRule(
            pattern=re.compile(rf"^{prefix}/projects/[^/]+/assets/title-docx$"),
            bucket_name="projects:title-docx",
            limit=safe_export_limit,
            window_seconds=safe_export_window,
        ),
        PatternRateLimitRule(
            pattern=re.compile(rf"^{prefix}/projects/[^/]+/assets/image$"),
            bucket_name="projects:asset-image",
            limit=safe_upload_limit,
            window_seconds=safe_upload_window,
        ),
    )


def match_rate_limit_rule(
    path: str,
    method: str,
    exact_rules: Mapping[str, RateLimitRule],
    pattern_rules: Sequence[PatternRateLimitRule] = (),
) -> tuple[str, int, int] | None:
    """Return ``(bucket_scope, limit, window_seconds)`` if the request is rate-limited."""

    normalized_method = method.upper()
    exact = exact_rules.get(path)
    if exact is not None and normalized_method == exact.method:
        return (path, exact.limit, exact.window_seconds)

    for pattern_rule in pattern_rules:
        if normalized_method == pattern_rule.method and pattern_rule.pattern.match(path):
            return (pattern_rule.bucket_name, pattern_rule.limit, pattern_rule.window_seconds)

    return None
