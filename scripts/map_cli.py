"""Standalone agentic CLI for authoring, building borders, validating, and rendering Traitorous maps."""

from __future__ import annotations

import argparse
import json
import math
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from domain.board import ProvinceType  # noqa: E402
from domain.map_pack import GeometryLayer, MapManifest, NodeLayer, StyleLayer  # noqa: E402
from pydantic import ValidationError  # noqa: E402
from services.map_validator import validate_map_pack  # noqa: E402

_CMD_RE = re.compile(r"([MmLlHhVvCcQqSsTtAaZz])|(-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)")
_HINT_BY_CODE = {
    "ASYMMETRIC_ARMY_EDGE": "Mirror every A <-> B in both provinces' `armyAdj` arrays.",
    "ASYMMETRIC_FLEET_EDGE": "Mirror every A <-> B in both provinces' `fleetAdj` dictionaries.",
    "DATC_KEYWORD_COLLISION": "Rename reserved 3-char province IDs/names (never THE, CUT, TSR, VIA, HOLD, MOVE, WITH).",
    "INVALID_POWER_ID": "Power IDs must be [A-Z][A-Z0-9_]{1,31} and NEVER 1 or 3 characters (e.g. UNITED_STATES).",
    "MISSING_POWER_STYLE": "Add matching entry under `style.powers`.",
    "MISSING_PROVINCE_STYLE": "Add `{unit: [x, y], star?: [x, y], name: {x, y, angle, size}}` under `style.provinces`.",
    "MISSING_PROVINCE_GEOMETRY": "Run `scripts/map_cli.py build-borders` to synthesize missing polygon geometry.",
    "INVALID_ARMY_EDGE": "Remove SEA or IMPASSABLE provinces from `armyAdj`.",
    "SCHEMA_VALIDATION_ERROR": "Fix invalid JSON schema types or malformed province/power IDs reported above.",
}


def _load_pack_payload(target: Path) -> dict[str, Any]:
    if target.is_dir():
        return {
            name: json.loads((target / f"{name}.json").read_text(encoding="utf-8"))
            for name in ("manifest", "nodes", "geometry", "style")
        }
    return json.loads(target.read_text(encoding="utf-8"))


def _parse_rings(path_d: str) -> list[list[tuple[float, float]]]:
    if not path_d:
        return []
    tokens = [c or n for c, n in _CMD_RE.findall(path_d)]
    rings: list[list[tuple[float, float]]] = []
    cur: list[tuple[float, float]] = []
    x = y = sx = sy = 0.0
    i, cmd = 0, ""

    def has_num() -> bool:
        return i < len(tokens) and not tokens[i].isalpha()

    def nf() -> float:
        nonlocal i
        v = float(tokens[i])
        i += 1
        return v

    while i < len(tokens):
        if tokens[i].isalpha():
            cmd = tokens[i]
            i += 1
            if cmd in ("Z", "z"):
                if len(cur) >= 3:
                    rings.append(cur)
                cur = []
                x, y = sx, sy
            continue
        if cmd in ("M", "m") and i + 1 < len(tokens) and has_num():
            nx, ny = (nf(), nf()) if cmd == "M" else (x + nf(), y + nf())
            if len(cur) >= 3:
                rings.append(cur)
            x, y = sx, sy = nx, ny
            cur, cmd = [(x, y)], ("L" if cmd == "M" else "l")
        elif cmd in ("L", "l") and i + 1 < len(tokens):
            x, y = (nf(), nf()) if cmd == "L" else (x + nf(), y + nf())
            cur.append((x, y))
        elif cmd in ("H", "h"):
            x = nf() if cmd == "H" else x + nf()
            cur.append((x, y))
        elif cmd in ("V", "v"):
            y = nf() if cmd == "V" else y + nf()
            cur.append((x, y))
        elif cmd in ("C", "c") and i + 5 < len(tokens):
            bx, by = (0.0, 0.0) if cmd == "C" else (x, y)
            i += 4
            x, y = bx + nf(), by + nf()
            cur.append((x, y))
        elif cmd in ("S", "s", "Q", "q") and i + 3 < len(tokens):
            bx, by = (0.0, 0.0) if cmd.isupper() else (x, y)
            i += 2
            x, y = bx + nf(), by + nf()
            cur.append((x, y))
        else:
            i += 1
    if len(cur) >= 3:
        rings.append(cur)
    return rings


def _point_in_ring(px: float, py: float, ring: list[tuple[float, float]]) -> bool:
    inside, j = False, len(ring) - 1
    for i, (xi, yi) in enumerate(ring):
        xj, yj = ring[j]
        if (yi > py) != (yj > py) and px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi:
            inside = not inside
        j = i
    return inside


def _bbox(
    rings: list[list[tuple[float, float]]], pad: float = 6.0
) -> tuple[float, float, float, float]:
    xs, ys = [p[0] for r in rings for p in r], [p[1] for r in rings for p in r]
    return min(xs) - pad, min(ys) - pad, max(xs) + pad, max(ys) + pad


def _pt_to_seg(px: float, py: float, ax: float, ay: float, bx: float, by: float) -> float:
    dx, dy = bx - ax, by - ay
    lsq = dx * dx + dy * dy
    t = 0.0 if lsq <= 1e-6 else max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / lsq))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def _seg_overlap(
    a1: tuple[float, float],
    a2: tuple[float, float],
    b1: tuple[float, float],
    b2: tuple[float, float],
) -> float:
    da, db = math.hypot(a2[0] - a1[0], a2[1] - a1[1]), math.hypot(b2[0] - b1[0], b2[1] - b1[1])
    if da < 1.0 or db < 1.0:
        return 0.0
    ux, uy = (a2[0] - a1[0]) / da, (a2[1] - a1[1]) / da
    if abs(ux * ((b2[1] - b1[1]) / db) - uy * ((b2[0] - b1[0]) / db)) > 0.25:
        return 0.0
    t1, t2 = (
        (b1[0] - a1[0]) * ux + (b1[1] - a1[1]) * uy,
        (b2[0] - a1[0]) * ux + (b2[1] - a1[1]) * uy,
    )
    lo, hi = max(0.0, min(t1, t2)), min(da, max(t1, t2))
    if hi - lo <= 1.0:
        return 0.0
    mid = (lo + hi) * 0.5
    return (
        hi - lo
        if _pt_to_seg(a1[0] + mid * ux, a1[1] + mid * uy, b1[0], b1[1], b2[0], b2[1]) <= 4.5
        else 0.0
    )


def _build_ring_segments(
    rings: list[list[tuple[float, float]]],
) -> list[tuple[float, float, float, float, float, float, float, float, float, float, float]]:
    segs: list[
        tuple[float, float, float, float, float, float, float, float, float, float, float]
    ] = []
    for ring in rings:
        n = len(ring)
        for idx in range(n):
            x1, y1 = ring[idx]
            x2, y2 = ring[(idx + 1) % n]
            length = math.hypot(x2 - x1, y2 - y1)
            if length < 1.0:
                continue
            segs.append(
                (
                    x1,
                    y1,
                    x2,
                    y2,
                    min(x1, x2),
                    min(y1, y2),
                    max(x1, x2),
                    max(y1, y2),
                    (x2 - x1) / length,
                    (y2 - y1) / length,
                    length,
                )
            )
    return segs


def _seg_overlap_precomputed(
    sa: tuple[float, float, float, float, float, float, float, float, float, float, float],
    sb: tuple[float, float, float, float, float, float, float, float, float, float, float],
) -> float:
    ax1, ay1, _ax2, _ay2, aminx, aminy, amaxx, amaxy, ux, uy, da = sa
    bx1, by1, bx2, by2, bminx, bminy, bmaxx, bmaxy, vx, vy, _db = sb
    if amaxx + 4.5 < bminx or bmaxx + 4.5 < aminx or amaxy + 4.5 < bminy or bmaxy + 4.5 < aminy:
        return 0.0
    if abs(ux * vy - uy * vx) > 0.25:
        return 0.0
    t1, t2 = (
        (bx1 - ax1) * ux + (by1 - ay1) * uy,
        (bx2 - ax1) * ux + (by2 - ay1) * uy,
    )
    lo, hi = max(0.0, min(t1, t2)), min(da, max(t1, t2))
    if hi - lo <= 1.0:
        return 0.0
    mid = (lo + hi) * 0.5
    return hi - lo if _pt_to_seg(ax1 + mid * ux, ay1 + mid * uy, bx1, by1, bx2, by2) <= 4.5 else 0.0


def audit_border_fidelity_py(
    nodes: NodeLayer, geometry: GeometryLayer, style: StyleLayer
) -> dict[str, Any]:
    nav_ids = sorted(pid for pid, p in nodes.provinces.items() if p.type != ProvinceType.IMPASSABLE)
    segs_by_id, boxes, outside = {}, {}, []
    for pid in nav_ids:
        geom = geometry.provinces.get(pid)
        rings = _parse_rings(geom.path if geom else "")
        if rings:
            segs_by_id[pid] = _build_ring_segments(rings)
            boxes[pid] = _bbox(rings)
            ps = style.provinces.get(pid)
            if (
                ps
                and ps.unit
                and sum(1 for r in rings if _point_in_ring(ps.unit[0], ps.unit[1], r)) % 2 == 0
            ):
                outside.append(pid)

    canonical: set[tuple[str, str]] = set()
    for pid in nav_ids:
        prov = nodes.provinces[pid]
        nbrs = [n.split("/", 1)[0].upper() for n in prov.army_adj]
        for targets in prov.fleet_adj.values():
            nbrs.extend(t.split("/", 1)[0].upper() for t in targets)
        for nbr in nbrs:
            other = nodes.provinces.get(nbr)
            if other and nbr != pid and other.type != ProvinceType.IMPASSABLE:
                canonical.add((min(pid, nbr), max(pid, nbr)))

    touching, phantoms = set(), []
    for i, a in enumerate(nav_ids):
        sa_all, ba = segs_by_id.get(a), boxes.get(a)
        if not sa_all or not ba:
            continue
        for b in nav_ids[i + 1 :]:
            sb_all, bb = segs_by_id.get(b), boxes.get(b)
            if (
                not sb_all
                or not bb
                or ba[0] > bb[2]
                or ba[2] < bb[0]
                or ba[1] > bb[3]
                or ba[3] < bb[1]
            ):
                continue
            ox1, oy1, ox2, oy2 = (
                max(ba[0], bb[0]),
                max(ba[1], bb[1]),
                min(ba[2], bb[2]),
                min(ba[3], bb[3]),
            )
            sa_sub = [
                s for s in sa_all if s[6] >= ox1 and s[4] <= ox2 and s[7] >= oy1 and s[5] <= oy2
            ]
            if not sa_sub:
                continue
            sb_sub = [
                s for s in sb_all if s[6] >= ox1 and s[4] <= ox2 and s[7] >= oy1 and s[5] <= oy2
            ]
            if not sb_sub:
                continue
            shared = 0.0
            for sa in sa_sub:
                for sb in sb_sub:
                    shared += _seg_overlap_precomputed(sa, sb)
                    if shared >= 6.0:
                        break
                if shared >= 6.0:
                    break
            if shared >= 6.0:
                touching.add((a, b))
                if (a, b) not in canonical:
                    phantoms.append([a, b])

    missing = [[a, b] for a, b in sorted(canonical) if (a, b) not in touching]
    return {
        "canonical_edge_count": len(canonical),
        "matched_edge_count": len(canonical) - len(missing),
        "missing_borders": missing,
        "phantom_borders": phantoms,
        "nodes_outside_polygon": outside,
    }


def _collect_live_art_svgs(pack_dir: Path, manifest: MapManifest) -> dict[str, str]:
    art_svgs: dict[str, str] = {}
    art_sets = [("", manifest.layers.art)] + [(f"skin '{s.id}' ", s.art) for s in manifest.skins]
    for prefix, art in art_sets:
        for slot in ("defs", "background", "overlay", "foreground"):
            ref = getattr(art, slot)
            if ref is None or ref.kind != "svg":
                continue
            path = pack_dir / ref.asset
            if path.is_file():
                art_svgs[f"{prefix}{slot}"] = path.read_text(encoding="utf-8")
    return art_svgs


def cmd_validate(args: argparse.Namespace) -> int:
    target = Path(args.path)
    try:
        payload = _load_pack_payload(target)
        manifest = MapManifest.model_validate(payload["manifest"])
        nodes = NodeLayer.model_validate(payload["nodes"])
        geometry = GeometryLayer.model_validate(payload["geometry"])
        style = StyleLayer.model_validate(payload["style"])
    except (ValidationError, KeyError, ValueError, OSError) as ex:
        err_out = {
            "valid": False,
            "datc_valid": False,
            "errors": [
                {"code": "SCHEMA_VALIDATION_ERROR", "severity": "error", "message": str(ex)}
            ],
            "warnings": [],
            "border_fidelity": None,
            "fix_hints": [_HINT_BY_CODE["SCHEMA_VALIDATION_ERROR"]],
        }
        print(
            json.dumps(err_out, indent=2) if args.json else f"[ERROR] SCHEMA_VALIDATION_ERROR: {ex}"
        )
        return 1

    art_svgs = _collect_live_art_svgs(target, manifest) if target.is_dir() else None
    report = validate_map_pack(manifest, nodes, geometry, style, art_svgs=art_svgs)
    fidelity = audit_border_fidelity_py(nodes, geometry, style)
    border_ok = not fidelity["missing_borders"] and not fidelity["phantom_borders"]
    strict_ok = report.valid and (border_ok if args.strict_borders else True)
    hints = [
        h for c in dict.fromkeys(e.code for e in report.errors) if (h := _HINT_BY_CODE.get(c, ""))
    ]
    if fidelity["missing_borders"]:
        hints.append(
            f"Move nodes closer or rerun Mode A/C `build-borders` so edges touch: {', '.join(f'{a}-{b}' for a, b in fidelity['missing_borders'][:5])}."
        )
    if fidelity["phantom_borders"]:
        hints.append(
            f"Add graph edge OR rerun `build-borders` to separate touching polygons: {', '.join(f'{a}-{b}' for a, b in fidelity['phantom_borders'][:5])}."
        )
    if fidelity["nodes_outside_polygon"]:
        hints.append(
            f"Move unit anchors inside their polygons: {', '.join(fidelity['nodes_outside_polygon'][:6])}."
        )

    out = {
        "valid": strict_ok,
        "datc_valid": report.valid,
        "stats": report.stats.model_dump(by_alias=True),
        "errors": [e.model_dump(by_alias=True) for e in report.errors],
        "warnings": [w.model_dump(by_alias=True) for w in report.warnings],
        "border_fidelity": fidelity,
        "fix_hints": hints,
    }
    if args.json:
        print(json.dumps(out, indent=2))
    else:
        print(
            f"Map: {manifest.name} ({manifest.id}) | DATC={report.valid} | Borders={fidelity['matched_edge_count']}/{fidelity['canonical_edge_count']} | Phantoms={len(fidelity['phantom_borders'])}"
        )
        for e in report.errors:
            print(f"  [ERROR] {e.code}: {e.message}")
        for w in report.warnings:
            print(f"  [WARN]  {w.code}: {w.message}")
        for h in hints:
            print(f"  [HINT] {h}")
    return 0 if strict_ok else 1


def cmd_scaffold(args: argparse.Namespace) -> int:
    w, h = args.width, args.height
    n_powers, n_provs = max(2, args.powers), max(args.powers + 2, args.provinces)
    palette = ["#2563eb", "#dc2626", "#16a34a", "#d97706", "#7c3aed", "#0891b2", "#db2777"]
    powers = [
        {
            "id": f"POWER_{i + 1}",
            "name": f"Power {i + 1}",
            "shortName": f"P{i + 1}",
            "adjective": f"P{i + 1}",
        }
        for i in range(n_powers)
    ]
    power_styles = {
        p["id"]: {
            "color": palette[i % len(palette)],
            "fillColor": palette[i % len(palette)],
            "borderColor": palette[i % len(palette)],
            "lightBg": "rgba(100,116,139,0.16)",
        }
        for i, p in enumerate(powers)
    }
    ring_ids = [f"PR{idx}" if idx < 10 else f"P{idx:02d}" for idx in range(n_provs - 1)]
    cx, cy, rx, ry = w / 2, h / 2, w * 0.34, h * 0.34
    provs, geom_provs, style_provs, node_pos, units = {}, {}, {}, {}, []

    for idx, pid in enumerate(ring_ids):
        ang = (2 * math.pi * idx) / len(ring_ids)
        x, y = round(cx + rx * math.cos(ang), 1), round(cy + ry * math.sin(ang), 1)
        prev_id, next_id = ring_ids[(idx - 1) % len(ring_ids)], ring_ids[(idx + 1) % len(ring_ids)]
        home, is_sc = (powers[idx]["id"] if idx < n_powers else None), idx < n_powers * 2
        provs[pid] = {
            "id": pid,
            "name": f"Province {idx + 1}",
            "type": "COAST",
            "isSupplyCenter": is_sc,
            "homePower": home,
            "coasts": [],
            "armyAdj": [prev_id, next_id],
            "fleetAdj": {"": [prev_id, next_id, "SEA"]},
        }
        geom_provs[pid] = {
            "path": f"M{x - 24},{y - 24} L{x + 24},{y - 24} L{x + 24},{y + 24} L{x - 24},{y + 24} Z"
        }
        style_provs[pid] = {
            "unit": [x, y],
            **({"star": [x - 14, y - 14]} if is_sc else {}),
            "name": {"x": x, "y": y + 18, "angle": 0, "size": 12},
        }
        node_pos[pid] = {"x": x, "y": y}
        if home:
            units.append(
                {
                    "id": f"{home}_A_{pid}",
                    "power": home,
                    "unitType": "A",
                    "province": pid,
                    "coast": None,
                }
            )

    provs["SEA"] = {
        "id": "SEA",
        "name": "Central Sea",
        "type": "SEA",
        "isSupplyCenter": False,
        "homePower": None,
        "coasts": [],
        "armyAdj": [],
        "fleetAdj": {"": ring_ids},
    }
    geom_provs["SEA"] = {
        "path": f"M{cx - 40},{cy - 40} L{cx + 40},{cy - 40} L{cx + 40},{cy + 40} L{cx - 40},{cy + 40} Z"
    }
    style_provs["SEA"] = {"unit": [cx, cy], "name": {"x": cx, "y": cy + 16, "angle": 0, "size": 11}}
    node_pos["SEA"] = {"x": cx, "y": cy}

    bundle = {
        "manifest": {
            "schemaVersion": 1,
            "id": args.id,
            "version": "1.0.0",
            "name": args.name,
            "viewBox": {"x": 0, "y": 0, "width": w, "height": h},
            "victoryCenters": max(2, min(len(ring_ids), n_powers + 2)),
            "startSeason": "Spring",
            "startYear": 1901,
            "layers": {
                "nodes": "nodes.json",
                "geometry": "geometry.json",
                "style": "style.json",
                "art": {},
            },
        },
        "nodes": {"powers": powers, "provinces": provs, "startingUnits": units},
        "geometry": {"provinces": geom_provs, "impassableShapes": []},
        "style": {
            "theme": {
                "parchment": "#efd3b0",
                "neutralFill": "#f4d7b5",
                "neutralHoverFill": "#fffbeb",
                "seaFill": "#9ec5d6",
                "voidFill": "#2c2926",
                "defaultFillOpacity": 0.48,
                "defaultHoverOpacity": 0.68,
                "defaultShiftOpacity": 0.54,
                "renderNativeBorders": True,
            },
            "typography": {
                "LAND": {
                    "fontStyle": "normal",
                    "fontWeight": 700,
                    "uppercase": False,
                    "halo": True,
                },
                "COAST": {
                    "fontStyle": "normal",
                    "fontWeight": 700,
                    "uppercase": False,
                    "halo": True,
                },
                "SEA": {"fontStyle": "italic", "fontWeight": 600, "uppercase": True, "halo": False},
                "IMPASSABLE": {
                    "fontStyle": "normal",
                    "fontWeight": 600,
                    "uppercase": False,
                    "halo": True,
                },
            },
            "powers": power_styles,
            "provinces": style_provs,
            "coastTags": [],
        },
        "nodePositions": node_pos,
        "openings": {"openings": []},
    }
    out_text = json.dumps(bundle, indent=2)
    if args.out:
        Path(args.out).write_text(out_text, encoding="utf-8")
        print(f"Wrote starter blueprint -> {args.out}")
    else:
        print(out_text)
    return 0


def cmd_render(args: argparse.Namespace) -> int:
    payload = _load_pack_payload(Path(args.path))
    vb, provs, geom_provs, style = (
        payload["manifest"]["viewBox"],
        payload["nodes"]["provinces"],
        payload["geometry"]["provinces"],
        payload["style"],
    )
    sea_fill, neutral_fill, void_fill = (
        style.get("theme", {}).get("seaFill", "#9ec5d6"),
        style.get("theme", {}).get("neutralFill", "#f4d7b5"),
        style.get("theme", {}).get("voidFill", "#2c2926"),
    )
    ordered = sorted(
        geom_provs.items(), key=lambda kv: 0 if provs.get(kv[0], {}).get("type") == "SEA" else 1
    )
    parts = [
        f'<rect x="{vb["x"]}" y="{vb["y"]}" width="{vb["width"]}" height="{vb["height"]}" fill="{void_fill}"/>'
    ]
    for pid, g in ordered:
        is_sea = provs.get(pid, {}).get("type") == "SEA"
        fill = (
            sea_fill
            if is_sea
            else style.get("powers", {})
            .get(provs.get(pid, {}).get("homePower"), {})
            .get("fillColor", neutral_fill)
        )
        stroke = "#4b6c80" if is_sea else "#2f2a24"
        dash = ' stroke-dasharray="5 4"' if is_sea else ""
        parts.append(
            f'<path d="{g["path"]}" fill="{fill}" stroke="{stroke}" stroke-width="1.3"{dash}/>'
        )
    for pid, ps in style.get("provinces", {}).items():
        if ps.get("unit"):
            ux, uy = ps["unit"]
            parts.append(
                f'<circle cx="{ux}" cy="{uy}" r="3.5" fill="#1e293b" stroke="#fff" stroke-width="1"/><text x="{ux}" y="{uy + 12}" text-anchor="middle" font-size="9" font-family="sans-serif" fill="#111827" stroke="#fffbeb" stroke-width="2" paint-order="stroke">{pid}</text>'
            )

    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{vb["width"]}" height="{vb["height"]}" viewBox="{vb["x"]} {vb["y"]} {vb["width"]} {vb["height"]}">\n'
        + "\n".join(parts)
        + "\n</svg>"
    )
    out_path = Path(args.out)
    if out_path.suffix.lower() == ".png":
        from playwright.sync_api import sync_playwright  # noqa: PLC0415

        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True)
            page = browser.new_page(
                viewport={"width": int(vb["width"]), "height": int(vb["height"])}
            )
            page.set_content(f"<html><body style='margin:0'>{svg}</body></html>")
            page.screenshot(path=str(out_path))
            browser.close()
    else:
        out_path.write_text(svg, encoding="utf-8")
    print(f"Rendered preview -> {out_path}")
    return 0


def cmd_build_borders(args: argparse.Namespace) -> int:
    cmd = [
        shutil.which("node") or "node",
        str(ROOT / "scripts" / "map_border_bridge.mjs"),
        args.path,
        "--mode",
        args.mode,
        "--seed",
        str(args.seed),
    ]
    if args.silhouette:
        cmd.extend(["--silhouette", args.silhouette])
    if args.out:
        cmd.extend(["--out", args.out])
    return subprocess.run(cmd, check=False).returncode  # noqa: S603


def _rasterize_svg_to_webp(svg_path: Path, out_path: Path, *, scale: float = 2.0) -> None:
    try:
        from PIL import Image  # noqa: PLC0415
    except ModuleNotFoundError as ex:
        raise SystemExit(
            "Pillow is required to bake WebP map art (run with system Python that has Pillow installed)."
        ) from ex
    node = shutil.which("node")
    if node is None:
        raise SystemExit("Node.js is needed to rasterize map art via scripts/rasterize_svg.mjs")
    if not (ROOT / "frontend" / "node_modules" / "playwright").exists():
        raise SystemExit(
            "frontend/node_modules/playwright is needed (run `npm ci` in frontend/) to rasterize map art"
        )
    rasterizer = ROOT / "scripts" / "rasterize_svg.mjs"
    with tempfile.TemporaryDirectory() as tmp:
        png_path = Path(tmp) / "out.png"
        # Inputs are trusted pack SVG paths from maps/, not user-supplied content.
        subprocess.run(  # noqa: S603
            [
                node,
                str(rasterizer),
                "--in",
                str(svg_path),
                "--out",
                str(png_path),
                "--scale",
                str(scale),
            ],
            check=True,
        )
        Image.open(png_path).convert("RGB").save(out_path, "WEBP", quality=82, method=6)


def _resolve_pack_dir(target: str) -> Path:
    p = Path(target)
    if p.is_dir() and (p / "manifest.json").is_file():
        return p
    candidate = ROOT / "maps" / target
    if candidate.is_dir() and (candidate / "manifest.json").is_file():
        return candidate
    raise SystemExit(f"Map pack not found: {target}")


def cmd_bake_art(args: argparse.Namespace) -> int:
    if args.all:
        pack_dirs = sorted(
            d for d in (ROOT / "maps").iterdir() if d.is_dir() and (d / "manifest.json").is_file()
        )
    elif args.path:
        pack_dirs = [_resolve_pack_dir(args.path)]
    else:
        raise SystemExit("Provide a map pack path/id or --all")

    for pack_dir in pack_dirs:
        if pack_dir.name == "europe_1901":
            import build_map_looks  # noqa: PLC0415

            build_map_looks.main()
            continue
        baked = 0
        bg_svg = pack_dir / "art" / "background.svg"
        if bg_svg.is_file():
            out_webp = pack_dir / "art" / "background.webp"
            _rasterize_svg_to_webp(bg_svg, out_webp, scale=args.scale)
            print(f"{pack_dir.name}: {out_webp.name} {out_webp.stat().st_size // 1024} KB")
            baked += 1
        skins_dir = pack_dir / "art" / "skins"
        if skins_dir.is_dir():
            for skin_dir in sorted(d for d in skins_dir.iterdir() if d.is_dir()):
                skin_svg = skin_dir / "background.svg"
                if skin_svg.is_file():
                    skin_webp = skin_dir / "background.webp"
                    _rasterize_svg_to_webp(skin_svg, skin_webp, scale=args.scale)
                    print(
                        f"{pack_dir.name}/{skin_dir.name}: {skin_webp.name} {skin_webp.stat().st_size // 1024} KB"
                    )
                    baked += 1
        if baked == 0:
            print(f"{pack_dir.name}: no background.svg found to bake")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Traitorous Map Authoring & Validation CLI")
    sub = parser.add_subparsers(dest="cmd", required=True)
    p_val = sub.add_parser(
        "validate", help="Validate a map pack or bundle JSON with DATC + border fidelity"
    )
    p_val.add_argument("path")
    p_val.add_argument("--json", action="store_true")
    p_val.add_argument("--strict-borders", action="store_true")
    p_bb = sub.add_parser(
        "build-borders", help="Run Mode A, B, or C border engine via frontend bridge"
    )
    p_bb.add_argument("path")
    p_bb.add_argument("--mode", choices=["A", "B", "C"], default="A")
    p_bb.add_argument("--silhouette")
    p_bb.add_argument("--seed", type=int, default=42)
    p_bb.add_argument("--out")
    p_sc = sub.add_parser("scaffold", help="Generate a starter map-pack blueprint JSON")
    p_sc.add_argument("--id", default="custom_map")
    p_sc.add_argument("--name", default="Custom Map")
    p_sc.add_argument("--powers", type=int, default=4)
    p_sc.add_argument("--provinces", type=int, default=16)
    p_sc.add_argument("--width", type=int, default=1200)
    p_sc.add_argument("--height", type=int, default=900)
    p_sc.add_argument("--out")
    p_rn = sub.add_parser("render", help="Render map preview to SVG or PNG")
    p_rn.add_argument("path")
    p_rn.add_argument("--out", required=True)
    p_bake = sub.add_parser(
        "bake-art",
        help="Rasterize art/background.svg (and look backgrounds) to 2x WebP via Playwright",
    )
    p_bake.add_argument("path", nargs="?", help="Map pack directory or id (omit with --all)")
    p_bake.add_argument("--all", action="store_true", help="Bake every map pack under maps/")
    p_bake.add_argument("--scale", type=float, default=2.0, help="Raster scale factor (default: 2)")
    args = parser.parse_args(argv)
    return {
        "validate": cmd_validate,
        "build-borders": cmd_build_borders,
        "scaffold": cmd_scaffold,
        "render": cmd_render,
        "bake-art": cmd_bake_art,
    }[args.cmd](args)


if __name__ == "__main__":
    raise SystemExit(main())
