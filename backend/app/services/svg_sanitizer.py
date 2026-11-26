"""Strict allowlist sanitizer for user-uploaded SVG illustrations.

The sanitizer parses the document with ``defusedxml`` (DTDs, entities and
external references are rejected), validates every element and attribute
against an allowlist and re-serializes the tree. Anything outside the
allowlist aborts the upload with :class:`SvgValidationError`; unsafe markup is
never silently "repaired", so a caller can never accidentally store the
original file instead of the sanitized one.

Design decisions:

* ``style`` attributes are rejected entirely. Presentation attributes
  (``fill``, ``stroke``, ``font-size``, ...) are enough for illustrations and
  remove the whole CSS attack surface.
* ``url(...)`` is only accepted as an internal fragment reference such as
  ``fill="url(#gradient)"``.
* ``href``/``xlink:href`` is only accepted on ``<use>`` and only as ``#id``.
* Links (``<a>``), raster images, animation elements, ``foreignObject`` and
  script-like elements are not in the allowlist, hence rejected.

The module has no FastAPI imports so it can be unit tested with stdlib +
defusedxml only.
"""

from __future__ import annotations

import re
from xml.etree import ElementTree as StdlibElementTree

from defusedxml import ElementTree as SafeElementTree
from defusedxml.common import DefusedXmlException

SVG_NAMESPACE = "http://www.w3.org/2000/svg"
XLINK_NAMESPACE = "http://www.w3.org/1999/xlink"
XML_NAMESPACE = "http://www.w3.org/XML/1998/namespace"

ALLOWED_ELEMENTS = frozenset(
    {
        "svg",
        "g",
        "path",
        "rect",
        "circle",
        "ellipse",
        "line",
        "polyline",
        "polygon",
        "text",
        "tspan",
        "defs",
        "linearGradient",
        "radialGradient",
        "stop",
        "clipPath",
        "title",
        "desc",
        "use",
        "symbol",
    }
)

# Values are matched case-sensitively: SVG attribute names are camelCase
# (viewBox, gradientUnits, ...), so lower-casing the set would be wrong.
ALLOWED_ATTRIBUTES = frozenset(
    {
        "id",
        "class",
        "role",
        "lang",
        "version",
        "baseProfile",
        "d",
        "fill",
        "fill-opacity",
        "fill-rule",
        "stroke",
        "stroke-width",
        "stroke-linecap",
        "stroke-linejoin",
        "stroke-dasharray",
        "stroke-dashoffset",
        "stroke-opacity",
        "opacity",
        "transform",
        "x",
        "y",
        "x1",
        "y1",
        "x2",
        "y2",
        "width",
        "height",
        "rx",
        "ry",
        "cx",
        "cy",
        "r",
        "points",
        "pathLength",
        "viewBox",
        "preserveAspectRatio",
        "font-family",
        "font-size",
        "font-weight",
        "font-style",
        "font-variant",
        "font-stretch",
        "letter-spacing",
        "word-spacing",
        "text-anchor",
        "dominant-baseline",
        "alignment-baseline",
        "baseline-shift",
        "stop-color",
        "stop-opacity",
        "offset",
        "gradientUnits",
        "gradientTransform",
        "spreadMethod",
        "fx",
        "fy",
        "fr",
        "clip-path",
        "clip-rule",
        "mask",
        "marker-start",
        "marker-mid",
        "marker-end",
        "color",
        "visibility",
        "display",
        "vector-effect",
        "paint-order",
        "shape-rendering",
        "text-rendering",
        "xml:space",
    }
)

ALLOWED_ARIA_PREFIX = "aria-"
ALLOWED_FRAGMENT_ATTRIBUTES = frozenset({"href", "xlink:href"})
_FRAGMENT_RE = re.compile(r"^#[A-Za-z_][A-Za-z0-9_.:-]*$")
_URL_FUNCTION_RE = re.compile(
    r"^url\(\s*#[A-Za-z_][A-Za-z0-9_.:-]*\s*\)$", re.IGNORECASE
)
_FORBIDDEN_VALUE_PARTS = ("javascript:", "expression(", "behavior:", "@import")


class SvgValidationError(ValueError):
    """Raised when an SVG document contains markup outside the allowlist."""


def _split_name(name: str) -> tuple[str, str]:
    """Split ``{namespace}local`` into ``(namespace, local)``."""

    if name.startswith("{"):
        namespace, _, local = name[1:].partition("}")
        return namespace, local
    return "", name


def _is_allowed_namespace(namespace: str) -> bool:
    return namespace in ("", SVG_NAMESPACE)


def _validate_attribute_value(element_name: str, attribute_name: str, value: str) -> None:
    lowered = value.lower()
    if any(part in lowered for part in _FORBIDDEN_VALUE_PARTS):
        raise SvgValidationError(f"unsafe attribute value in {attribute_name}")
    if any(ord(char) < 0x20 and char not in "\t\n\r" for char in value):
        raise SvgValidationError(f"control character in {attribute_name}")
    if "url(" in lowered and not _URL_FUNCTION_RE.match(value.strip()):
        raise SvgValidationError(f"external url() reference in {attribute_name}")

    if attribute_name in ALLOWED_FRAGMENT_ATTRIBUTES:
        if element_name != "use":
            raise SvgValidationError(f"{attribute_name} is only allowed on <use>")
        if not _FRAGMENT_RE.match(value.strip()):
            raise SvgValidationError(f"external {attribute_name} is not allowed")


def _validate_element(element: StdlibElementTree.Element) -> None:
    namespace, local_name = _split_name(element.tag)
    if not _is_allowed_namespace(namespace):
        raise SvgValidationError(f"namespace {namespace!r} is not allowed")
    if local_name not in ALLOWED_ELEMENTS:
        raise SvgValidationError(f"element <{local_name}> is not allowed")

    for raw_attribute, raw_value in element.attrib.items():
        attribute_namespace, attribute_name = _split_name(raw_attribute)
        if attribute_namespace == XML_NAMESPACE:
            if attribute_name != "space":
                raise SvgValidationError(f"attribute {raw_attribute!r} is not allowed")
            continue
        if attribute_namespace == XLINK_NAMESPACE:
            if attribute_name != "href":
                raise SvgValidationError(f"attribute {raw_attribute!r} is not allowed")
        elif attribute_namespace:
            raise SvgValidationError(f"attribute {raw_attribute!r} is not allowed")

        is_fragment_attribute = attribute_name == "href"
        is_aria = attribute_name.startswith(ALLOWED_ARIA_PREFIX)
        if (
            not is_fragment_attribute
            and attribute_name not in ALLOWED_ATTRIBUTES
            and not is_aria
        ):
            raise SvgValidationError(f"attribute {raw_attribute!r} is not allowed")

        value = raw_value if isinstance(raw_value, str) else str(raw_value)
        reported_name = "xlink:href" if attribute_namespace == XLINK_NAMESPACE else attribute_name
        _validate_attribute_value(local_name, reported_name, value)


def _validate_tree(
    root: StdlibElementTree.Element,
    *,
    max_elements: int,
    max_depth: int,
) -> None:
    root_namespace, root_name = _split_name(root.tag)
    if root_name != "svg" or not _is_allowed_namespace(root_namespace):
        raise SvgValidationError("root element must be <svg>")

    stack: list[tuple[StdlibElementTree.Element, int]] = [(root, 1)]
    seen = 0
    while stack:
        element, depth = stack.pop()
        seen += 1
        if seen > max_elements:
            raise SvgValidationError("too many elements")
        if depth > max_depth:
            raise SvgValidationError("element nesting is too deep")
        _validate_element(element)
        for child in element:
            if isinstance(child.tag, str):
                stack.append((child, depth + 1))


def sanitize_svg_bytes(
    content: bytes,
    *,
    max_bytes: int | None = None,
    max_elements: int = 20_000,
    max_depth: int = 64,
) -> bytes:
    """Validate an SVG document and return a canonical sanitized byte string."""

    if max_bytes is not None and len(content) > max_bytes:
        raise SvgValidationError("SVG document is too large")
    if not content.strip():
        raise SvgValidationError("SVG document is empty")

    try:
        root = SafeElementTree.fromstring(
            content,
            forbid_dtd=True,
            forbid_entities=True,
            forbid_external=True,
        )
    except (DefusedXmlException, SafeElementTree.ParseError, ValueError, LookupError) as exc:
        raise SvgValidationError("malformed or unsafe SVG XML") from exc

    _validate_tree(root, max_elements=max_elements, max_depth=max_depth)

    StdlibElementTree.register_namespace("", SVG_NAMESPACE)
    StdlibElementTree.register_namespace("xlink", XLINK_NAMESPACE)
    serialized = StdlibElementTree.tostring(root, encoding="utf-8", xml_declaration=False)
    return b'<?xml version="1.0" encoding="UTF-8"?>\n' + serialized
