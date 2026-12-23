"""Unit tests for Map Pack art/flag upload security and sanitization."""

import base64
import re
import xml.etree.ElementTree as ET
from pathlib import Path

import pytest
from security.map_assets import (
    _ALLOWED_SVG_ELEMENTS,
    MAX_MAP_ASSET_BYTES,
    decode_base64_asset,
    sanitize_art_asset_path,
    sanitize_art_bytes,
    sanitize_svg_fragment,
)
from storage.map_store import InvalidMapAssetError


def test_valid_svg_png_and_webp_pass():
    rel, mime = sanitize_art_asset_path("art/flags/carthage.svg", "image/svg+xml")
    assert rel == "flags/carthage.svg"
    assert mime == "image/svg+xml"

    svg = b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 40"><rect width="60" height="40" fill="#2563eb"/></svg>'
    sanitize_art_bytes(svg, "image/svg+xml")
    sanitize_art_bytes(b"\x89PNG\r\n\x1a\nfake_png_body", "image/png")
    sanitize_art_bytes(b"RIFF\x00\x00\x00\x00WEBPfake_webp", "image/webp")
    sanitize_svg_fragment('<text x="10" y="10">NC</text>')


@pytest.mark.parametrize(
    "bad_svg",
    [
        b'<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg/>',
        b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
        b'<svg xmlns="http://www.w3.org/2000/svg"><rect onclick="alert(1)"/></svg>',
        b'<svg xmlns="http://www.w3.org/2000/svg"><image href="https://evil.example/x.png"/></svg>',
        b'<svg xmlns="http://www.w3.org/2000/svg"><a href="javascript:alert(1)"><rect/></a></svg>',
        b'<svg xmlns="http://www.w3.org/2000/svg"><foreignObject/></svg>',
        b"<not_svg/>",
        # Browsers drop tabs, newlines and leading spaces in a URL, so these still run script.
        b'<svg xmlns="http://www.w3.org/2000/svg"><a href="java&#9;script:alert(1)"><rect/></a></svg>',
        b'<svg xmlns="http://www.w3.org/2000/svg"><a href="java&#10;script:alert(1)"><rect/></a></svg>',
        b'<svg xmlns="http://www.w3.org/2000/svg"><a href=" javascript:alert(1)"><rect/></a></svg>',
        # Only references inside the SVG are allowed.
        b'<svg xmlns="http://www.w3.org/2000/svg"><use href="data:image/svg+xml;base64,AA"/></svg>',
        b'<svg xmlns="http://www.w3.org/2000/svg"><a href="/api/account"><rect/></a></svg>',
        b'<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url(https://evil.example/x)"/></svg>',
        b'<svg xmlns="http://www.w3.org/2000/svg"><style>@import "https://evil.example/x.css";</style></svg>',
        b'<svg xmlns="http://www.w3.org/2000/svg"><style>.a{background:url(//evil.example/x)}</style></svg>',
        b'<svg xmlns="http://www.w3.org/2000/svg"><rect style="fill:url(java&#9;script:x)"/></svg>',
        b'<svg xmlns="http://www.w3.org/2000/svg"><animateMotion/></svg>',
        b'<svg xmlns="http://www.w3.org/2000/svg"><animateTransform/></svg>',
    ],
)
def test_malicious_or_invalid_svg_rejected(bad_svg: bytes):
    with pytest.raises(InvalidMapAssetError):
        sanitize_art_bytes(bad_svg, "image/svg+xml")


def test_magic_bytes_path_traversal_and_size_cap():
    with pytest.raises(InvalidMapAssetError):
        sanitize_art_asset_path("../secret.svg", "image/svg+xml")

    with pytest.raises(InvalidMapAssetError):
        sanitize_art_asset_path("bg.png", "image/svg+xml")

    with pytest.raises(InvalidMapAssetError):
        sanitize_art_bytes(b"not_a_png", "image/png")

    with pytest.raises(InvalidMapAssetError):
        sanitize_art_bytes(b"RIFF\x00\x00\x00\x00XXXX", "image/webp")

    oversize = base64.b64encode(b"x" * (MAX_MAP_ASSET_BYTES + 1)).decode("ascii")
    with pytest.raises(InvalidMapAssetError):
        decode_base64_asset(oversize)


def test_local_references_still_pass():
    svg = (
        b'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">'
        b'<defs><linearGradient id="seaGrad"/></defs><rect fill="url(#seaGrad)" style="fill:url(&quot;#seaGrad&quot;)"/>'
        b'<use href="#seaGrad"/><use xlink:href="#seaGrad"/></svg>'
    )
    sanitize_art_bytes(svg, "image/svg+xml")


def _shape(svg: bytes):
    return [(e.tag, e.attrib, (e.text or "").strip()) for e in ET.fromstring(svg).iter()]  # noqa: S314


def test_every_bundled_map_svg_passes():
    maps = Path(__file__).resolve().parents[4] / "maps"
    svgs = list(maps.glob("*/art/**/*.svg"))
    assert svgs
    for path in svgs:
        original = path.read_bytes()
        cleaned = sanitize_art_bytes(original, "image/svg+xml")
        assert _shape(cleaned) == _shape(original), path


@pytest.mark.parametrize(
    "body",
    [
        r'<rect fill="u\72l(http://evil.example/x.svg#a)"/>',
        '<style>rect{background-image:image-set("http://evil.example/a.png" 1x)}</style>',
        "<rect style=\"background:image-set('http://evil.example/a.png' 1x)\"/>",
        '<rect style="background:url(http://evil.example/a.png"/>',
    ],
)
def test_disguised_external_css_references_are_refused(body):
    svg = f'<svg xmlns="http://www.w3.org/2000/svg">{body}</svg>'.encode()
    with pytest.raises(InvalidMapAssetError):
        sanitize_art_bytes(svg, "image/svg+xml")


NS = 'xmlns="http://www.w3.org/2000/svg"'


def test_only_the_parsed_elements_are_kept():
    """What is stored is written from the parsed tree, so nothing the parser skipped survives."""
    body = "<!-- note --><?tool data?><g><![CDATA[a < b]]><!-- <path/> --></g>"
    assert sanitize_svg_fragment(body) == "<g>a &lt; b</g>"
    document = sanitize_art_bytes(f"<svg {NS}>{body}</svg>".encode(), "image/svg+xml")
    assert document.decode() == f"<svg {NS}><g>a &lt; b</g></svg>"


def test_editor_data_is_left_out():
    svg = (
        f'<svg {NS} xmlns:e="urn:editor" xmlns:s="http://www.w3.org/2000/svg" e:version="1">'
        "<metadata><e:info/></metadata><e:view/><s:rect e:label='x' width='1'/></svg>"
    )
    cleaned = sanitize_art_bytes(svg.encode(), "image/svg+xml").decode()
    assert cleaned == f'<svg {NS}><rect width="1" /></svg>'


@pytest.mark.parametrize(
    "body",
    [
        "<style>.a{fill:red}</style>",
        "<div/>",
        "<img/>",
        "<image/>",
        "<a/>",
        "<title><g/></title>",
        "<desc><g/></desc>",
        "<g>" * 200 + "</g>" * 200,
    ],
)
def test_elements_outside_the_allowlist_are_refused(body):
    with pytest.raises(InvalidMapAssetError):
        sanitize_svg_fragment(body)


def test_cleaning_twice_changes_nothing():
    body = (
        '<g xmlns:xlink="http://www.w3.org/1999/xlink"><use xlink:href="#a"/>'
        '<text xml:space="preserve">A &amp; B</text></g>'
    )
    once = sanitize_svg_fragment(body)
    assert 'href="#a"' in once
    assert sanitize_svg_fragment(once) == once


def test_frontend_draws_the_same_svg_elements():
    source = Path(__file__).resolve().parents[4] / "frontend/src/map/cleanSvg.ts"
    block = re.search(r"ALLOWED_ELEMENTS = `([^`]*)`", source.read_text(encoding="utf-8"))
    assert block
    assert sorted(block.group(1).split()) == sorted(_ALLOWED_SVG_ELEMENTS)
