"""Unit tests for Map Pack art reference and inline SVG checks."""

import re
import xml.etree.ElementTree as ET
from pathlib import Path

import pytest
from security.map_assets import (
    _ALLOWED_SVG_ELEMENTS,
    sanitize_art_asset_path,
    sanitize_svg_fragment,
)
from storage.map_store import InvalidMapAssetError


def test_valid_art_path_and_svg_pass():
    rel, mime = sanitize_art_asset_path("art/flags/carthage.svg", "image/svg+xml")
    assert rel == "flags/carthage.svg"
    assert mime == "image/svg+xml"

    sanitize_svg_fragment('<text x="10" y="10">NC</text>')


@pytest.mark.parametrize(
    "bad_svg",
    [
        '<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg/>',
        '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
        '<svg xmlns="http://www.w3.org/2000/svg"><rect onclick="alert(1)"/></svg>',
        '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://evil.example/x.png"/></svg>',
        '<svg xmlns="http://www.w3.org/2000/svg"><a href="javascript:alert(1)"><rect/></a></svg>',
        '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject/></svg>',
        "<not_svg/>",
        # Browsers drop tabs, newlines and leading spaces in a URL, so these still run script.
        '<svg xmlns="http://www.w3.org/2000/svg"><a href="java&#9;script:alert(1)"><rect/></a></svg>',
        '<svg xmlns="http://www.w3.org/2000/svg"><a href="java&#10;script:alert(1)"><rect/></a></svg>',
        '<svg xmlns="http://www.w3.org/2000/svg"><a href=" javascript:alert(1)"><rect/></a></svg>',
        # Only references inside the SVG are allowed.
        '<svg xmlns="http://www.w3.org/2000/svg"><use href="data:image/svg+xml;base64,AA"/></svg>',
        '<svg xmlns="http://www.w3.org/2000/svg"><a href="/api/account"><rect/></a></svg>',
        '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url(https://evil.example/x)"/></svg>',
        '<svg xmlns="http://www.w3.org/2000/svg"><style>@import "https://evil.example/x.css";</style></svg>',
        '<svg xmlns="http://www.w3.org/2000/svg"><style>.a{background:url(//evil.example/x)}</style></svg>',
        '<svg xmlns="http://www.w3.org/2000/svg"><rect style="fill:url(java&#9;script:x)"/></svg>',
        '<svg xmlns="http://www.w3.org/2000/svg"><animateMotion/></svg>',
        '<svg xmlns="http://www.w3.org/2000/svg"><animateTransform/></svg>',
    ],
)
def test_malicious_or_invalid_svg_rejected(bad_svg: str):
    with pytest.raises(InvalidMapAssetError):
        sanitize_svg_fragment(bad_svg)


def test_path_traversal_and_wrong_extension_refused():
    with pytest.raises(InvalidMapAssetError):
        sanitize_art_asset_path("../secret.svg", "image/svg+xml")

    with pytest.raises(InvalidMapAssetError):
        sanitize_art_asset_path("bg.png", "image/svg+xml")


def test_local_references_still_pass():
    svg = (
        '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">'
        '<defs><linearGradient id="seaGrad"/></defs><rect fill="url(#seaGrad)" style="fill:url(&quot;#seaGrad&quot;)"/>'
        '<use href="#seaGrad"/><use xlink:href="#seaGrad"/></svg>'
    )
    sanitize_svg_fragment(svg)


def _shape(svg: str):
    return [
        (e.tag.rpartition("}")[2], e.attrib, (e.text or "").strip())
        for e in ET.fromstring(svg).iter()  # noqa: S314
    ]


def test_every_bundled_map_svg_passes():
    maps = Path(__file__).resolve().parents[4] / "maps"
    svgs = list(maps.glob("*/art/**/*.svg"))
    assert svgs
    for path in svgs:
        original = re.sub(r"^\s*<\?xml[^>]*\?>", "", path.read_text(encoding="utf-8"))
        cleaned = sanitize_svg_fragment(original)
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
    svg = f'<svg xmlns="http://www.w3.org/2000/svg">{body}</svg>'
    with pytest.raises(InvalidMapAssetError):
        sanitize_svg_fragment(svg)


NS = 'xmlns="http://www.w3.org/2000/svg"'


def test_only_the_parsed_elements_are_kept():
    """What is stored is written from the parsed tree, so nothing the parser skipped survives."""
    body = "<!-- note --><?tool data?><g><![CDATA[a < b]]><!-- <path/> --></g>"
    assert sanitize_svg_fragment(body) == "<g>a &lt; b</g>"


def test_editor_data_is_left_out():
    svg = (
        f'<svg {NS} xmlns:e="urn:editor" xmlns:s="http://www.w3.org/2000/svg" e:version="1">'
        "<metadata><e:info/></metadata><e:view/><s:rect e:label='x' width='1'/></svg>"
    )
    assert sanitize_svg_fragment(svg) == '<svg><rect width="1" /></svg>'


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
