"""Unit tests for content-based raster image format detection.

Pillow is not installed by the CI stdlib test job, so byte-detection tests are
skipped there; filename normalization tests always run.
"""

from __future__ import annotations

import io
import unittest

try:
    from PIL import Image, features

    PIL_AVAILABLE = True
except ImportError:  # pragma: no cover - only without Pillow
    Image = None  # type: ignore[assignment,misc]
    features = None  # type: ignore[assignment]
    PIL_AVAILABLE = False

from app.services.image_format import (
    RASTER_FORMATS,
    UnsupportedImageFormat,
    detect_raster_mime,
    normalize_image_filename,
)


def _image_bytes(image_format: str) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (2, 2), "red").save(buffer, format=image_format)
    return buffer.getvalue()


class NormalizeImageFilenameTests(unittest.TestCase):
    def test_declared_jpeg_name_becomes_png(self) -> None:
        self.assertEqual(normalize_image_filename("photo.jpg", "png"), "photo.png")

    def test_uppercase_and_missing_suffix(self) -> None:
        self.assertEqual(normalize_image_filename("PHOTO.JPEG", "jpg"), "PHOTO.jpg")
        self.assertEqual(normalize_image_filename("diagram", "webp"), "diagram.webp")

    def test_windows_and_unix_paths_are_stripped(self) -> None:
        self.assertEqual(normalize_image_filename(r"C:\tmp\photo.png", "jpg"), "photo.jpg")
        self.assertEqual(normalize_image_filename("/tmp/photo.png", "webp"), "photo.webp")

    def test_empty_and_dot_only_names_fall_back(self) -> None:
        self.assertEqual(normalize_image_filename("", "png"), "image.png")
        self.assertEqual(normalize_image_filename("..", "png"), "image.png")


@unittest.skipUnless(PIL_AVAILABLE, "Pillow is not installed")
class DetectRasterMimeTests(unittest.TestCase):
    def test_png_declared_as_jpeg_uses_real_format(self) -> None:
        png = _image_bytes("PNG")
        extension, mime_type = detect_raster_mime(png)
        self.assertEqual((extension, mime_type), ("png", "image/png"))
        self.assertEqual(normalize_image_filename("photo.jpg", extension), "photo.png")

    def test_jpeg_is_detected(self) -> None:
        self.assertEqual(detect_raster_mime(_image_bytes("JPEG")), ("jpg", "image/jpeg"))

    @unittest.skipUnless(
        PIL_AVAILABLE and features.check("webp"),
        "Pillow build without WebP support",
    )
    def test_webp_is_detected(self) -> None:
        self.assertEqual(detect_raster_mime(_image_bytes("WEBP")), ("webp", "image/webp"))

    def test_unsupported_format_is_rejected(self) -> None:
        with self.assertRaises(UnsupportedImageFormat):
            detect_raster_mime(_image_bytes("BMP"))

    def test_garbage_is_rejected(self) -> None:
        with self.assertRaises(UnsupportedImageFormat):
            detect_raster_mime(b"not an image at all")

    def test_mapping_is_canonical(self) -> None:
        self.assertEqual(RASTER_FORMATS["PNG"], ("png", "image/png"))
        self.assertEqual(RASTER_FORMATS["JPEG"], ("jpg", "image/jpeg"))
        self.assertEqual(RASTER_FORMATS["WEBP"], ("webp", "image/webp"))


if __name__ == "__main__":
    unittest.main()
