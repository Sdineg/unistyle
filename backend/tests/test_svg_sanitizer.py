"""Unit tests for the SVG allowlist sanitizer.

The sanitizer depends on ``defusedxml``, which the CI stdlib suite does not
install. The whole test class is skipped in that case instead of failing the
import, so CI stays green while local runs with backend requirements installed
exercise the real parser.
"""

from __future__ import annotations

import unittest

try:
    from app.services.svg_sanitizer import SvgValidationError, sanitize_svg_bytes
except ImportError:  # pragma: no cover - only when defusedxml is missing
    SvgValidationError = ValueError  # type: ignore[assignment,misc]
    sanitize_svg_bytes = None  # type: ignore[assignment]


SVG_HEADER = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">'


@unittest.skipIf(sanitize_svg_bytes is None, "defusedxml is not installed")
class SvgSanitizerTests(unittest.TestCase):
    def assert_rejected(self, raw: str) -> None:
        with self.assertRaises(SvgValidationError):
            sanitize_svg_bytes(raw.encode("utf-8"))

    def test_safe_illustration_is_preserved(self) -> None:
        raw = (
            SVG_HEADER
            + '<defs><linearGradient id="g"><stop offset="0" stop-color="#fff"/></linearGradient></defs>'
            + '<rect x="1" y="2" width="5" height="5" fill="url(#g)"/>'
            + '<use href="#g"/>'
            + '<text font-size="10" text-anchor="middle">Рисунок</text>'
            + "</svg>"
        )
        result = sanitize_svg_bytes(raw.encode("utf-8")).decode("utf-8")
        self.assertIn("<rect", result)
        self.assertIn('fill="url(#g)"', result)
        self.assertIn("<text", result)

    def test_script_element_is_rejected(self) -> None:
        self.assert_rejected(SVG_HEADER + "<script>alert(1)</script></svg>")

    def test_event_handler_attribute_is_rejected(self) -> None:
        self.assert_rejected(SVG_HEADER + '<rect onclick="alert(1)"/></svg>')

    def test_style_attribute_is_rejected(self) -> None:
        self.assert_rejected(SVG_HEADER + '<rect style="fill:red"/></svg>')

    def test_foreign_object_and_image_are_rejected(self) -> None:
        self.assert_rejected(SVG_HEADER + "<foreignObject/></svg>")
        self.assert_rejected(SVG_HEADER + '<image href="https://evil.example/x.png"/></svg>')

    def test_animation_elements_are_rejected(self) -> None:
        self.assert_rejected(SVG_HEADER + '<animate attributeName="fill"/></svg>')

    def test_external_and_data_href_are_rejected(self) -> None:
        self.assert_rejected(SVG_HEADER + '<use href="https://evil.example"/></svg>')
        self.assert_rejected(SVG_HEADER + '<use href="data:image/svg+xml,%3Csvg/%3E"/></svg>')

    def test_external_url_reference_is_rejected(self) -> None:
        self.assert_rejected(SVG_HEADER + '<rect fill="url(https://evil.example/x)"/></svg>')

    def test_doctype_is_rejected(self) -> None:
        self.assert_rejected('<!DOCTYPE svg><svg xmlns="http://www.w3.org/2000/svg"/>')

    def test_non_svg_root_is_rejected(self) -> None:
        self.assert_rejected('<html xmlns="http://www.w3.org/1999/xhtml"/>')

    def test_malformed_xml_is_rejected(self) -> None:
        self.assert_rejected("<svg><rect></svg>")

    def test_aria_attributes_are_allowed(self) -> None:
        raw = SVG_HEADER + '<rect role="img" aria-label="Схема" width="1" height="1"/></svg>'
        result = sanitize_svg_bytes(raw.encode("utf-8")).decode("utf-8")
        self.assertIn('aria-label="Схема"', result)

    def test_self_and_mutual_use_cycles_are_rejected(self) -> None:
        self.assert_rejected(
            SVG_HEADER + '<defs><g id="a"><use href="#a"/></g></defs><use href="#a"/></svg>'
        )
        self.assert_rejected(
            SVG_HEADER
            + '<defs><g id="a"><use href="#b"/></g><g id="b"><use href="#a"/></g></defs>'
            + '<use href="#a"/></svg>'
        )
        self.assert_rejected(
            SVG_HEADER + '<defs><g id="orphan"><use href="#orphan"/></g></defs></svg>'
        )

    def test_exponential_use_expansion_is_rejected(self) -> None:
        layers = ['<g id="a0"><rect width="1" height="1"/></g>']
        for i in range(1, 20):
            prev = f"a{i - 1}"
            layers.append(f'<g id="a{i}"><use href="#{prev}"/><use href="#{prev}"/></g>')
        raw = SVG_HEADER + "<defs>" + "".join(layers) + '</defs><use href="#a19"/></svg>'
        self.assert_rejected(raw)

    def test_non_cyclic_diamond_use_dag_is_allowed(self) -> None:
        raw = (
            SVG_HEADER
            + '<defs><rect id="base" width="2" height="2"/>'
            + '<g id="left"><use href="#base"/></g>'
            + '<g id="right"><use href="#base"/></g></defs>'
            + '<use href="#left"/><use href="#right"/></svg>'
        )
        result = sanitize_svg_bytes(raw.encode("utf-8")).decode("utf-8")
        self.assertIn('id="base"', result)

    def test_newline_split_javascript_in_attribute_is_rejected(self) -> None:
        self.assert_rejected(
            SVG_HEADER + '<rect fill="java\nscript:alert(1)" width="1" height="1"/></svg>'
        )


if __name__ == "__main__":
    unittest.main()
