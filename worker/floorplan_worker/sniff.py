"""Magic-byte content sniffing.

Recognition dispatch uses ONLY these results.  File names and extensions are
never consulted for format selection.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

MIME_TYPES = {
    "png": "image/png",
    "jpeg": "image/jpeg",
    "webp": "image/webp",
    "bmp": "image/bmp",
    "tiff": "image/tiff",
    "pdf": "application/pdf",
    "svg": "image/svg+xml",
    "dxf": "image/vnd.dxf",
    "ifc": "application/x-step",
    "unknown": "application/octet-stream",
}
FAMILIES = {
    "png": "raster",
    "jpeg": "raster",
    "webp": "raster",
    "bmp": "raster",
    "tiff": "raster",
    "pdf": "pdf",
    "svg": "svg",
    "dxf": "dxf",
    "ifc": "ifc",
    "unknown": "unknown",
}


@dataclass(frozen=True)
class SniffResult:
    format: str
    mime: str
    family: str
    detail: str = ""


_SVG_RE = re.compile(rb"<(?:[A-Za-z0-9_.-]+:)?svg(?:\s|>)", re.IGNORECASE)
_DXF_TEXT_RE = re.compile(rb"\b(?:SECTION|ENTITIES|HEADER|LWPOLYLINE|POLYLINE|LINE)\b")


def _text_prefix(data: bytes, limit: int = 128 * 1024) -> bytes:
    return data[:limit]


def _looks_like_text(data: bytes) -> bool:
    sample = data[:4096]
    if not sample:
        return False
    if b"\x00" in sample:
        return False
    try:
        sample.decode("utf-8")
    except UnicodeDecodeError:
        return False
    return True


def sniff_bytes(data: bytes) -> SniffResult:
    """Return the detected content format.  Never accepts a filename."""
    if not data:
        return SniffResult("unknown", MIME_TYPES["unknown"], "unknown", "empty input")

    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return SniffResult("png", MIME_TYPES["png"], "raster", "PNG signature")
    if data.startswith(b"\xff\xd8\xff"):
        return SniffResult("jpeg", MIME_TYPES["jpeg"], "raster", "JPEG SOI marker")
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return SniffResult("webp", MIME_TYPES["webp"], "raster", "RIFF/WEBP")
    if data.startswith(b"BM"):
        return SniffResult("bmp", MIME_TYPES["bmp"], "raster", "BMP signature")
    if data.startswith((b"II*\x00", b"MM\x00*")):
        return SniffResult("tiff", MIME_TYPES["tiff"], "raster", "TIFF header")
    if b"%PDF-" in data[:1024]:
        return SniffResult("pdf", MIME_TYPES["pdf"], "pdf", "PDF header")
    if data.startswith(b"AutoCAD Binary DXF"):
        return SniffResult("dxf", MIME_TYPES["dxf"], "dxf", "AutoCAD binary DXF")

    stripped = data[3:] if data.startswith(b"\xef\xbb\xbf") else data
    stripped = stripped.lstrip()
    if stripped.startswith(b"ISO-10303-21;"):
        return SniffResult("ifc", MIME_TYPES["ifc"], "ifc", "ISO-10303-21 STEP header")

    # SVG: XML with an <svg> root (not an HTML page that merely mentions svg).
    if _looks_like_text(data):
        head = _text_prefix(data).lower()
        if _SVG_RE.search(head) and (
            head.lstrip().startswith(b"<?xml")
            or b"<svg" in head
            or b"<!doctype svg" in head
        ):
            # Exclude HTML documents that happen to embed an svg element.
            if not head.lstrip().startswith((b"<!doctype html", b"<html")):
                return SniffResult("svg", MIME_TYPES["svg"], "svg", "SVG XML root")

        head_text = _text_prefix(data)
        if (
            head_text.lstrip().startswith((b"0\r\nSECTION", b"0\nSECTION", b"999"))
            or (head_text.lstrip().startswith(b"0") and _DXF_TEXT_RE.search(head_text))
        ):
            return SniffResult("dxf", MIME_TYPES["dxf"], "dxf", "ASCII DXF group-code text")

    return SniffResult("unknown", MIME_TYPES["unknown"], "unknown", "no supported signature")


def detected_format_summary(sniff: SniffResult) -> dict[str, str]:
    return {"format": sniff.format, "mimeType": sniff.mime, "family": sniff.family, "detail": sniff.detail}
