"""Security validation and sanitization for custom Map Pack art and flag assets."""

import base64
import binascii
import re
import xml.etree.ElementTree as ET  # noqa: S405 - DOCTYPE/ENTITY declarations rejected before parsing
from xml.sax.saxutils import escape

from storage.map_store import InvalidMapAssetError

MAX_MAP_ASSET_BYTES = 5 * 1024 * 1024  # 5 MiB

_ALLOWED_EXTENSIONS: dict[str, str] = {
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".webp": "image/webp",
}

_SVG_NS = "http://www.w3.org/2000/svg"
_XLINK_HREF = "{http://www.w3.org/1999/xlink}href"
_XML_ATTR_PREFIX = "{http://www.w3.org/XML/1998/namespace}"
_MAX_SVG_DEPTH = 100
# The elements map art may use. `frontend/src/map/cleanSvg.ts` draws the same list
# (`test_frontend_draws_the_same_svg_elements`).
_ALLOWED_SVG_ELEMENTS = (
    "svg g defs symbol use switch title desc "
    "path rect circle ellipse line polyline polygon text tspan textPath "
    "linearGradient radialGradient stop pattern clipPath mask marker filter "
    "feBlend feColorMatrix feComponentTransfer feComposite feConvolveMatrix feDiffuseLighting "
    "feDisplacementMap feDistantLight feDropShadow feFlood feFuncA feFuncB feFuncG feFuncR "
    "feGaussianBlur feMerge feMergeNode feMorphology feOffset fePointLight feSpecularLighting "
    "feSpotLight feTile feTurbulence"
).split()
_CANONICAL_TAGS = {name.lower(): name for name in _ALLOWED_SVG_ELEMENTS}
# Elements that hold plain text only.
_TEXT_ONLY_TAGS = frozenset({"title", "desc"})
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


def _split_name(name: str) -> tuple[str, str]:
    """An ElementTree name as `(namespace, local name)`."""
    if name.startswith("{"):
        namespace, _, local = name[1:].partition("}")
        return namespace, local
    return "", name


def _clean_attributes(elem: ET.Element) -> dict[str, str]:
    """The attributes to keep, checked. Attributes of other vocabularies are left out."""
    cleaned: dict[str, str] = {}
    for name, value in elem.attrib.items():
        namespace, local = _split_name(name)
        lower = local.lower()
        if lower.startswith("on"):
            raise InvalidMapAssetError(f"SVG contains forbidden event handler attribute '{lower}'.")
        if lower in ("href", "src", "action", "formaction"):
            if not _is_local_ref(value):
                raise InvalidMapAssetError(
                    f"SVG attribute '{lower}' may only point inside the SVG ('#id')."
                )
        elif "url(" in value.lower() or lower in _CSS_VALUE_ATTRS:
            _check_css(value, f"attribute '{lower}'")
        if not namespace:
            cleaned[local] = value
        elif name == _XLINK_HREF:
            # Plain `href` means the same and needs no namespace declaration.
            cleaned.setdefault("href", value)
        elif name.startswith(_XML_ATTR_PREFIX):
            cleaned[name] = value
    return cleaned


def _clean_element(elem: ET.Element, depth: int = 0) -> ET.Element | None:
    """A copy of `elem` holding only allowed SVG, or None for editor data the map never draws."""
    if depth > _MAX_SVG_DEPTH:
        raise InvalidMapAssetError("SVG elements are nested too deeply.")
    namespace, local = _split_name(elem.tag)
    lower = local.lower()
    if namespace not in ("", _SVG_NS) or lower == "metadata":
        return None
    if lower == "style":
        raise InvalidMapAssetError(
            "SVG <style> blocks are not supported. Export with inline styles or attributes."
        )
    tag = _CANONICAL_TAGS.get(lower)
    if tag is None:
        raise InvalidMapAssetError(f"SVG contains unsupported element '<{lower}>'.")
    cleaned = ET.Element(tag, _clean_attributes(elem))
    cleaned.text = elem.text
    last: ET.Element | None = None
    for child in elem:
        if tag in _TEXT_ONLY_TAGS:
            raise InvalidMapAssetError(f"SVG <{tag}> may only contain text.")
        kept = _clean_element(child, depth + 1)
        if kept is not None:
            kept.tail = child.tail
            cleaned.append(kept)
            last = kept
        elif child.tail and last is not None:
            last.tail = (last.tail or "") + child.tail
        elif child.tail:
            cleaned.text = (cleaned.text or "") + child.tail
    return cleaned


def _parse_svg(text: str) -> ET.Element:
    if _DANGEROUS_XML_DECL_RE.search(text):
        raise InvalidMapAssetError("SVG cannot contain DOCTYPE or ENTITY declarations.")
    try:
        return ET.fromstring(text)  # noqa: S314
    except (ET.ParseError, ValueError) as ex:
        raise InvalidMapAssetError(f"Malformed SVG XML: {ex}") from ex


def sanitize_svg_document(svg_bytes: bytes) -> bytes:
    """Check a full SVG document and return it rewritten from its parsed elements."""
    try:
        text = svg_bytes.decode("utf-8")
    except UnicodeDecodeError as ex:
        raise InvalidMapAssetError("SVG payload must be valid UTF-8.") from ex
    root = _clean_element(_parse_svg(text))
    if root is None or root.tag != "svg":
        raise InvalidMapAssetError("SVG root element must be <svg>.")
    root.set("xmlns", _SVG_NS)
    return ET.tostring(root, encoding="unicode").encode("utf-8")


def sanitize_svg_fragment(svg_text: str) -> str:
    """Check an inline SVG fragment (e.g. `style.coastTags[].svg`) and return it rewritten."""
    if not svg_text.strip():
        return ""
    root = _clean_element(_parse_svg(f"<svg xmlns='{_SVG_NS}'>{svg_text}</svg>"))
    if root is None:  # The wrapper is always kept.
        return ""
    children = "".join(ET.tostring(child, encoding="unicode") for child in root)
    return escape(root.text or "") + children


def sanitize_art_bytes(data: bytes, content_type: str) -> bytes:
    """Check an uploaded `.svg`, `.png` or `.webp` and return the bytes to store."""
    if content_type == "image/svg+xml":
        return sanitize_svg_document(data)
    if content_type == "image/png":
        if not data.startswith(b"\x89PNG\r\n\x1a\n"):
            raise InvalidMapAssetError("File bytes do not match PNG signature.")
        return data
    if content_type == "image/webp":
        if len(data) < 12 or data[:4] != b"RIFF" or data[8:12] != b"WEBP":
            raise InvalidMapAssetError("File bytes do not match WebP signature.")
        return data
    raise InvalidMapAssetError(f"Unsupported content type '{content_type}'.")
