"""Strict HTML allowlist sanitizer for imported DOCX title previews."""

from __future__ import annotations

import html
from html.parser import HTMLParser

_ALLOWED_TAGS = {
    "p",
    "br",
    "strong",
    "b",
    "em",
    "i",
    "u",
    "s",
    "sub",
    "sup",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "table",
    "thead",
    "tbody",
    "tfoot",
    "tr",
    "th",
    "td",
    "ul",
    "ol",
    "li",
    "span",
    "div",
    "blockquote",
    "pre",
    "code",
}

_VOID_TAGS = {"br"}
_DROP_CONTENT_TAGS = {"script", "style", "iframe", "object", "embed", "svg"}


class _AllowlistHTMLSanitizer(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self._skip_depth = 0
        self._open_stack: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        tag_l = tag.lower()
        if tag_l in _DROP_CONTENT_TAGS:
            self._skip_depth += 1
            return
        if self._skip_depth > 0 or tag_l not in _ALLOWED_TAGS:
            return

        safe_attrs = ""
        if tag_l in ("td", "th"):
            kept: list[str] = []
            for k, v in attrs:
                kl = k.lower()
                if kl in ("colspan", "rowspan") and v and v.strip().isdigit():
                    kept.append(f'{kl}="{v.strip()}"')
            if kept:
                safe_attrs = " " + " ".join(kept)

        if tag_l in _VOID_TAGS:
            self.parts.append("<br />")
        else:
            self._open_stack.append(tag_l)
            self.parts.append(f"<{tag_l}{safe_attrs}>")

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        tag_l = tag.lower()
        if tag_l in _VOID_TAGS and self._skip_depth == 0:
            self.parts.append("<br />")

    def handle_endtag(self, tag: str) -> None:
        tag_l = tag.lower()
        if tag_l in _DROP_CONTENT_TAGS:
            if self._skip_depth > 0:
                self._skip_depth -= 1
            return
        if self._skip_depth > 0 or tag_l not in _ALLOWED_TAGS or tag_l in _VOID_TAGS:
            return
        if tag_l in self._open_stack:
            while self._open_stack:
                top = self._open_stack.pop()
                self.parts.append(f"</{top}>")
                if top == tag_l:
                    break

    def handle_data(self, data: str) -> None:
        if self._skip_depth > 0:
            return
        self.parts.append(html.escape(data, quote=False))

    def get_html(self) -> str:
        while self._open_stack:
            self.parts.append(f"</{self._open_stack.pop()}>")
        return "".join(self.parts)


def sanitize_html(raw_html: str) -> str:
    """Return strictly sanitized HTML safe for innerHTML/preview rendering."""
    if not raw_html:
        return ""
    parser = _AllowlistHTMLSanitizer()
    parser.feed(raw_html)
    parser.close()
    return parser.get_html()
