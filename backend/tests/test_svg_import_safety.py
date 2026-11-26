"""Security regression tests for SVG sanitization during DOCX rendering.

Inline/imported SVG must pass through :func:`sanitize_svg_bytes` before it is
rasterized, because import/export paths bypass the normal asset upload checks.
"""

from __future__ import annotations

import sys
import tempfile
import types
import unittest
import uuid
from pathlib import Path
from unittest import mock


def _install_stub(package: str, submodule: str, attributes: dict[str, object]) -> None:
    """Install a tiny stub only when an unrelated import dependency is missing."""
    try:
        __import__(f"{package}.{submodule}")
        return
    except ImportError:
        pass

    pkg = sys.modules.get(package)
    if pkg is None:
        pkg = types.ModuleType(package)
        pkg.__path__ = []  # type: ignore[attr-defined]
        sys.modules[package] = pkg

    module = types.ModuleType(f"{package}.{submodule}")
    for name, value in attributes.items():
        setattr(module, name, value)
    sys.modules[f"{package}.{submodule}"] = module
    setattr(pkg, submodule, module)


class _ComposerStub:
    def __init__(self, *_args, **_kwargs) -> None:
        pass


class ResolveImageStreamSvgSafetyTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        # docx_builder imports these modules only for real DOCX assembly; stub
        # them if the local stdlib test environment lacks the optional packages.
        _install_stub("docxcompose", "composer", {"Composer": _ComposerStub})
        _install_stub("latex2mathml", "converter", {"convert": lambda latex: latex})

        # The stdlib test environment may lack pydantic-settings; docx_builder
        # only needs the settings object for the SVG size limit in these tests.
        try:
            from app import config  # noqa: F401
        except ImportError:
            config_stub = types.ModuleType("app.config")
            config_stub.get_settings = lambda: types.SimpleNamespace(
                MAX_ASSET_SIZE_BYTES=15 * 1024 * 1024
            )
            sys.modules["app.config"] = config_stub

        try:
            from app.services import docx_builder
        except ImportError as exc:  # pragma: no cover - CI without python-docx
            raise unittest.SkipTest(f"docx_builder dependencies unavailable: {exc}")

        cls.builder = docx_builder

    def test_unsafe_inline_svg_returns_none_before_rasterization(self) -> None:
        unsafe_uri = (
            "data:image/svg+xml;utf8,"
            '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
        )
        with mock.patch.object(
            self.builder, "rasterize_svg_to_png", return_value=b"png"
        ) as rasterize:
            stream = self.builder._resolve_image_stream(unsafe_uri, {})

        self.assertIsNone(stream)
        rasterize.assert_not_called()

    def test_safe_inline_svg_is_sanitized_before_rasterization(self) -> None:
        safe_uri = (
            "data:image/svg+xml;utf8,"
            '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10">'
            '<rect width="10" height="10" fill="#000000"/></svg>'
        )
        captured: dict[str, bytes] = {}

        def _fake_rasterize(svg_bytes: bytes) -> bytes:
            captured["svg"] = svg_bytes
            return b"rasterized-png"

        with mock.patch.object(
            self.builder, "rasterize_svg_to_png", side_effect=_fake_rasterize
        ):
            stream = self.builder._resolve_image_stream(safe_uri, {})

        self.assertIsNotNone(stream)
        assert stream is not None
        self.assertEqual(stream.getvalue(), b"rasterized-png")
        self.assertIn(b"<?xml", captured["svg"])
        self.assertIn(b"<rect", captured["svg"])

    def test_unsafe_asset_svg_returns_none_before_rasterization(self) -> None:
        asset_id = uuid.uuid4()
        with tempfile.TemporaryDirectory() as tmp_dir:
            asset_path = Path(tmp_dir) / "unsafe.svg"
            asset_path.write_bytes(
                b'<svg xmlns="http://www.w3.org/2000/svg">'
                b"<script>alert(1)</script></svg>"
            )
            with mock.patch.object(
                self.builder, "rasterize_svg_to_png", return_value=b"png"
            ) as rasterize:
                stream = self.builder._resolve_image_stream(
                    f"asset://{asset_id}", {str(asset_id).lower(): asset_path}
                )

        self.assertIsNone(stream)
        rasterize.assert_not_called()


if __name__ == "__main__":
    unittest.main()
