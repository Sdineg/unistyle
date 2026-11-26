"""Unit tests for the backend HTML allowlist sanitizer (stdlib only)."""

from __future__ import annotations

import unittest

from app.services.html_sanitizer import sanitize_html


class HtmlSanitizerTests(unittest.TestCase):
    def test_script_style_iframe_are_removed_with_content(self) -> None:
        raw = (
            "<p>До</p>"
            "<script>alert('xss')</script>"
            "<style>p{color:red}</style>"
            "<iframe src=\"https://evil.example\">fallback</iframe>"
            "<p>После</p>"
        )
        result = sanitize_html(raw)
        self.assertNotIn("script", result.lower())
        self.assertNotIn("alert", result)
        self.assertNotIn("<style", result.lower())
        self.assertNotIn("<iframe", result.lower())
        self.assertNotIn("evil.example", result)
        self.assertIn("<p>До</p>", result)
        self.assertIn("<p>После</p>", result)

    def test_event_handler_attributes_are_removed(self) -> None:
        raw = '<p onclick="alert(1)" onmouseover="x()">Текст</p>'
        result = sanitize_html(raw)
        self.assertNotIn("onclick", result.lower())
        self.assertNotIn("onmouseover", result.lower())
        self.assertIn("Текст", result)

    def test_colspan_and_rowspan_are_preserved(self) -> None:
        raw = '<table><tr><td colspan="2" rowspan="3" class="x">A</td></tr></table>'
        result = sanitize_html(raw)
        self.assertIn('colspan="2"', result)
        self.assertIn('rowspan="3"', result)
        self.assertNotIn("class=", result)

    def test_non_numeric_spans_are_dropped(self) -> None:
        raw = '<td colspan="2x" rowspan="-1">A</td>'
        result = sanitize_html(raw)
        self.assertNotIn("colspan", result)
        self.assertNotIn("rowspan", result)

    def test_allowed_formatting_survives(self) -> None:
        raw = "<p><strong>Ж</strong><em>К</em><sub>1</sub><sup>2</sup></p>"
        result = sanitize_html(raw)
        for tag in ("<strong>", "<em>", "<sub>", "<sup>"):
            self.assertIn(tag, result)

    def test_text_is_escaped(self) -> None:
        result = sanitize_html("<p>1 &lt; 2 &amp; 3</p>")
        self.assertIn("1 &lt; 2 &amp; 3", result)


if __name__ == "__main__":
    unittest.main()
