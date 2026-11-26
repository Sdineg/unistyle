"""Unit tests for rate limit rule construction (stdlib only, no Starlette)."""

from __future__ import annotations

import unittest

from app.rate_limit_rules import RateLimitRule, build_default_rules

AUTH_PATHS = (
    "/api/v1/auth/login",
    "/api/v1/auth/token",
    "/api/v1/auth/register",
    "/api/v1/auth/change-password",
)
DOCUMENT_PATHS = (
    "/api/v1/documents/lint",
    "/api/v1/documents/autofix",
)


class BuildDefaultRulesTests(unittest.TestCase):
    def test_configured_limits_are_applied(self) -> None:
        rules = build_default_rules(
            "/api/v1",
            auth_attempts=3,
            auth_window=15,
            documents_attempts=7,
            documents_window=30,
        )
        for path in AUTH_PATHS:
            self.assertEqual(rules[path], RateLimitRule(3, 15))
        for path in DOCUMENT_PATHS:
            self.assertEqual(rules[path], RateLimitRule(7, 30))

    def test_defaults_match_config_defaults(self) -> None:
        rules = build_default_rules("/api/v1")
        for path in AUTH_PATHS:
            self.assertEqual(rules[path], RateLimitRule(10, 60))
        for path in DOCUMENT_PATHS:
            self.assertEqual(rules[path], RateLimitRule(120, 60))

    def test_refresh_is_not_limited(self) -> None:
        rules = build_default_rules("/api/v1", auth_attempts=1, auth_window=1)
        self.assertNotIn("/api/v1/auth/refresh", rules)

    def test_trailing_slash_in_prefix_is_normalized(self) -> None:
        rules = build_default_rules("/api/v1/", auth_attempts=2, auth_window=5)
        self.assertIn("/api/v1/auth/login", rules)
        self.assertNotIn("/api/v1//auth/login", rules)

    def test_non_positive_values_fall_back_to_defaults(self) -> None:
        rules = build_default_rules(
            "/api/v1",
            auth_attempts=0,
            auth_window=-5,
            documents_attempts=0,
            documents_window=0,
        )
        self.assertEqual(rules["/api/v1/auth/login"], RateLimitRule(10, 60))
        self.assertEqual(rules["/api/v1/documents/lint"], RateLimitRule(120, 60))


if __name__ == "__main__":
    unittest.main()
