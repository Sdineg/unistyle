"""Unit tests for inline data:image URI helpers (stdlib only)."""

from __future__ import annotations

import base64
import unittest

from app.services.data_uri import MARKDOWN_DATA_IMAGE_RE, parse_data_uri


class DataUriRegexTests(unittest.TestCase):
    def test_utf8_svg_with_parentheses_is_matched_in_full(self) -> None:
        markdown = (
            '![Схема](data:image/svg+xml;utf8,'
            '<svg xmlns="http://www.w3.org/2000/svg">'
            '<g transform="translate(10,10)"><rect width="5" height="5"/></g>'
            "</svg>)"
        )
        match = MARKDOWN_DATA_IMAGE_RE.search(markdown)
        self.assertIsNotNone(match)
        assert match is not None
        self.assertEqual(match.group(0), markdown)
        parsed = parse_data_uri(match.group(2))
        self.assertIsNotNone(parsed)
        assert parsed is not None
        subtype, payload = parsed
        self.assertEqual(subtype, "svg+xml")
        self.assertIn(b"translate(10,10)", payload)

    def test_base64_png_is_decoded(self) -> None:
        png_bytes = b"\x89PNG\r\n\x1a\nfake"
        encoded = base64.b64encode(png_bytes).decode("ascii")
        markdown = f"![Иконка](data:image/png;base64,{encoded})"
        match = MARKDOWN_DATA_IMAGE_RE.search(markdown)
        self.assertIsNotNone(match)
        assert match is not None
        subtype, payload = parse_data_uri(match.group(2))  # type: ignore[misc]
        self.assertEqual(subtype, "png")
        self.assertEqual(payload, png_bytes)

    def test_image_extension_mapping(self) -> None:
        from app.services.data_uri import image_ext_for_subtype

        self.assertEqual(image_ext_for_subtype("svg+xml"), ("svg", "image/svg+xml"))
        self.assertEqual(image_ext_for_subtype("jpeg"), ("jpg", "image/jpeg"))
        self.assertIsNone(image_ext_for_subtype("gif"))


if __name__ == "__main__":
    unittest.main()
