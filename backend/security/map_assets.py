"""Security validation and sanitization for custom Map Pack art and flag assets."""

import base64
import binascii
import re
import xml.etree.ElementTree as ET  # noqa: S405 - DOCTYPE/ENTITY declarations rejected before parsing

from storage.map_store import InvalidMapAssetError

MAX_MAP_ASSET_BYTES = 5 * 1024 * 1024  # 5 MiB

_ALLOWED_EXTENSIONS: dict[str, str] = {
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".webp": "image/webp",
}

_FORBIDDEN_SVG_TAGS = frozenset(
    {
        "script",
        "foreignobject",
        "iframe",
        "object",
        "embed",
        "audio",
        "video",
        "animate",
        "animatemotion",
        "animatetransform",
        "animatecolor",
        "set",
        "handler",
        "listener",
    }
)
_DANGEROUS_XML_DECL_RE = re.compile(r"<!\s*(?:DOCTYPE|ENTITY)\b", re.IGNORECASE)
# Browsers drop ASCII tabs and newlines anywhere in a URL, and leading or trailing control
# characters and spaces, so `java&#9;script:` still runs. Values are compared with them removed.
_URL_IGNORED_CHARS_RE = re.compile(r"[\x00-\x20\x7f]")
# Map art is drawn inline in the page, so a link or reference may only point inside the SVG
# (`#id`). An allowlist, because every list of bad schemes has had a way around it.
_LOCAL_REF_RE = re.compile(r"^#[A-Za-z_][\w.\-:]*$")
_CSS_URL_RE = re.compile(r"url\(\s*(['\"]?)(.*?)\1\s*\)", re.IGNORECASE | re.DOTALL)
_CSS_URL_OPEN_RE = re.compile(r"url\(", re.IGNORECASE)
# `image-set()`, `image()` and `src()` load a URL given as a bare string, with no `url()`.
_CSS_FORBIDDEN_RE = re.compile(
    r"@import|expression\(|javascript:|behavior:|image-set\(|image\(|src\(", re.IGNORECASE
)
# SVG attributes whose value is read as CSS, so escapes in them can spell `url(`.
_CSS_VALUE_ATTRS = frozenset(
    {
        "style",
        "fill",
        "stroke",
        "filter",
        "mask",
        "clip-path",
        "marker",
        "marker-start",
        "marker-mid",
        "marker-end",
        "cursor",
    }
)


def _is_local_ref(value: str) -> bool:
    return bool(_LOCAL_REF_RE.match(_URL_IGNORED_CHARS_RE.sub("", value)))


def _check_css(css: str, where: str) -> None:
    """Refuse CSS that imports or references anything outside the SVG, or runs script."""
    squashed = _URL_IGNORED_CHARS_RE.sub("", css)
    if _CSS_FORBIDDEN_RE.search(squashed) or "\\" in css:
        raise InvalidMapAssetError(f"SVG {where} contains forbidden CSS.")
    targets = _CSS_URL_RE.findall(css)
    # CSS closes an unterminated `url(` at the end of the value and still loads it.
    if len(targets) != len(_CSS_URL_OPEN_RE.findall(css)):
        raise InvalidMapAssetError(f"SVG {where} has a malformed url().")
    for _quote, target in targets:
        if not _is_local_ref(target):
            raise InvalidMapAssetError(f"SVG {where} may only reference '#id' URLs.")


def sanitize_art_asset_path(asset_path: str, content_type: str) -> tuple[str, str]:
    """Validate relative art path and ensure its extension matches `content_type`."""
    rel = asset_path.strip().lstrip("/")
    if rel.startswith("art/"):
        rel = rel[4:]
    if not rel or "\\" in rel or ".." in rel.split("/") or "//" in rel:
        raise InvalidMapAssetError(f"Invalid art asset path '{asset_path}'.")
    segments = rel.split("/")
    if any(not seg or seg in (".", "..") for seg in segments):
        raise InvalidMapAssetError(f"Invalid art asset path '{asset_path}'.")
    dot_idx = rel.rfind(".")
    suffix = rel[dot_idx:].lower() if dot_idx != -1 else ""
    expected_mime = _ALLOWED_EXTENSIONS.get(suffix)
    if not expected_mime:
        raise InvalidMapAssetError(f"Unsupported art asset extension '{suffix}'.")
    if expected_mime != content_type:
        raise InvalidMapAssetError(
            f"Asset extension '{suffix}' does not match content type '{content_type}'."
        )
    return rel, expected_mime


def decode_base64_asset(content_base64: str) -> bytes:
    """Decode base64 payload (stripping optional data URI prefix) and enforce size limit."""
    raw = content_base64.strip()
    if raw.startswith("data:"):
        comma_idx = raw.find(",")
        if comma_idx == -1:
            raise InvalidMapAssetError("Malformed data URI payload.")
        raw = raw[comma_idx + 1 :]
    try:
        data = base64.b64decode(raw, validate=True)
    except (binascii.Error, ValueError) as ex:
        raise InvalidMapAssetError("Invalid base64 art asset payload.") from ex
    if not data:
        raise InvalidMapAssetError("Art asset payload cannot be empty.")
    if len(data) > MAX_MAP_ASSET_BYTES:
        raise InvalidMapAssetError(
            f"Art asset exceeds maximum size of {MAX_MAP_ASSET_BYTES // (1024 * 1024)} MiB."
        )
    return data


def _local_tag(tag: str) -> str:
    return tag.split("}", 1)[-1].lower()


def _validate_svg_element_tree(root: ET.Element) -> None:
    for elem in root.iter():
        tag_name = _local_tag(elem.tag)
        if tag_name in _FORBIDDEN_SVG_TAGS:
            raise InvalidMapAssetError(f"SVG contains forbidden element '<{tag_name}>'.")
        if tag_name == "style":
            _check_css("".join(elem.itertext()), "<style>")
        for attr_name, attr_val in elem.attrib.items():
            attr_local = _local_tag(attr_name)
            if attr_local.startswith("on"):
                raise InvalidMapAssetError(
                    f"SVG contains forbidden event handler attribute '{attr_local}'."
                )
            if attr_local in ("href", "src", "action", "formaction"):
                if not _is_local_ref(attr_val):
                    raise InvalidMapAssetError(
                        f"SVG attribute '{attr_local}' may only point inside the SVG ('#id')."
                    )
            elif "url(" in attr_val.lower() or attr_local in _CSS_VALUE_ATTRS:
                _check_css(attr_val, f"attribute '{attr_local}'")


def validate_svg_document(svg_bytes: bytes) -> None:
    """Validate a full SVG document against XXE, scripts, event handlers, and external links."""
    try:
        text = svg_bytes.decode("utf-8")
    except UnicodeDecodeError as ex:
        raise InvalidMapAssetError("SVG payload must be valid UTF-8.") from ex
    if _DANGEROUS_XML_DECL_RE.search(text):
        raise InvalidMapAssetError("SVG cannot contain DOCTYPE or ENTITY declarations.")
    try:
        root = ET.fromstring(text)  # noqa: S314
    except ET.ParseError as ex:
        raise InvalidMapAssetError(f"Malformed SVG XML: {ex}") from ex
    if _local_tag(root.tag) != "svg":
        raise InvalidMapAssetError("SVG root element must be <svg>.")
    _validate_svg_element_tree(root)


def validate_svg_fragment(svg_text: str) -> None:
    """Validate an inline SVG fragment (e.g. `style.coastTags[].svg`) against XSS/XXE."""
    if not svg_text.strip():
        return
    if _DANGEROUS_XML_DECL_RE.search(svg_text):
        raise InvalidMapAssetError("SVG fragment cannot contain DOCTYPE or ENTITY declarations.")
    wrapped = f"<svg xmlns='http://www.w3.org/2000/svg'>{svg_text}</svg>"
    try:
        root = ET.fromstring(wrapped)  # noqa: S314
    except ET.ParseError as ex:
        raise InvalidMapAssetError(f"Malformed SVG fragment: {ex}") from ex
    _validate_svg_element_tree(root)


def validate_art_bytes(data: bytes, content_type: str) -> None:
    """Verify magic bytes or XML structure for uploaded `.svg`, `.png`, or `.webp` payloads."""
    if content_type == "image/svg+xml":
        validate_svg_document(data)
        return
    if content_type == "image/png":
        if not data.startswith(b"\x89PNG\r\n\x1a\n"):
            raise InvalidMapAssetError("File bytes do not match PNG signature.")
        return
    if content_type == "image/webp":
        if len(data) < 12 or data[:4] != b"RIFF" or data[8:12] != b"WEBP":
            raise InvalidMapAssetError("File bytes do not match WebP signature.")
        return
    raise InvalidMapAssetError(f"Unsupported content type '{content_type}'.")
