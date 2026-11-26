"""Unit tests for rate limit rule construction (stdlib only, no Starlette)."""

from __future__ import annotations

import unittest

from app.rate_limit_rules import (
    RateLimitRule,
    build_default_pattern_rules,
    build_default_rules,
    match_rate_limit_rule,
)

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


class PatternRulesTests(unittest.TestCase):
    def test_expensive_project_endpoints_match_shared_buckets(self) -> None:
        exact = build_default_rules("/api/v1")
        patterns = build_default_pattern_rules("/api/v1", export_attempts=5, upload_attempts=12)

        exp_a = match_rate_limit_rule("/api/v1/projects/proj-1/export", "POST", exact, patterns)
        exp_b = match_rate_limit_rule("/api/v1/projects/proj-2/export", "POST", exact, patterns)
        self.assertEqual(exp_a, ("projects:export", 5, 60))
        self.assertEqual(exp_b, exp_a)

        title = match_rate_limit_rule(
            "/api/v1/projects/proj-1/assets/title-docx", "POST", exact, patterns
        )
        self.assertEqual(title, ("projects:title-docx", 5, 60))

        img = match_rate_limit_rule(
            "/api/v1/projects/proj-1/assets/image", "POST", exact, patterns
        )
        self.assertEqual(img, ("projects:asset-image", 12, 60))

        imp = match_rate_limit_rule("/api/v1/projects/import-draft", "POST", exact, patterns)
        self.assertEqual(imp, ("projects:import-draft", 5, 60))

    def test_get_requests_and_unknown_routes_do_not_match(self) -> None:
        exact = build_default_rules("/api/v1")
        patterns = build_default_pattern_rules("/api/v1")
        self.assertIsNone(
            match_rate_limit_rule("/api/v1/projects/proj-1/export", "GET", exact, patterns)
        )
        self.assertIsNone(
            match_rate_limit_rule("/api/v1/projects", "GET", exact, patterns)
        )

    def test_non_positive_pattern_limits_fall_back_to_defaults(self) -> None:
        patterns = build_default_pattern_rules(
            "/api/v1/",
            export_attempts=0,
            export_window=-1,
            upload_attempts=-3,
            upload_window=0,
        )
        exact = build_default_rules("/api/v1/")
        self.assertEqual(
            match_rate_limit_rule("/api/v1/projects/a/export", "POST", exact, patterns),
            ("projects:export", 20, 60),
        )
        self.assertEqual(
            match_rate_limit_rule("/api/v1/projects/a/assets/image", "POST", exact, patterns),
            ("projects:asset-image", 60, 60),
        )


if __name__ == "__main__":
    unittest.main()
