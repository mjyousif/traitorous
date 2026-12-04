"""Unit tests for the standalone agentic map CLI (`scripts/map_cli.py`)."""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
CLI = ROOT / "scripts" / "map_cli.py"


def _run_cli(*args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(  # noqa: S603
        [sys.executable, str(CLI), *args],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=False,
    )


def test_map_cli_validate_europe_1901() -> None:
    proc = _run_cli("validate", "maps/europe_1901", "--json")
    assert proc.returncode == 0, proc.stderr
    data = json.loads(proc.stdout)
    assert data["valid"] is True
    assert data["datc_valid"] is True
    assert data["errors"] == []
    assert data["border_fidelity"]["phantom_borders"] == []


def test_map_cli_scaffold_render_and_broken_feedback(tmp_path: Path) -> None:
    blueprint = tmp_path / "starter.json"
    sc = _run_cli(
        "scaffold",
        "--id",
        "cli_test",
        "--name",
        "CLI Test",
        "--powers",
        "3",
        "--provinces",
        "10",
        "--out",
        str(blueprint),
    )
    assert sc.returncode == 0, sc.stderr
    assert blueprint.exists()

    val_ok = _run_cli("validate", str(blueprint), "--json")
    assert val_ok.returncode == 0, val_ok.stdout
    ok_data = json.loads(val_ok.stdout)
    assert ok_data["datc_valid"] is True

    svg_out = tmp_path / "preview.svg"
    ren = _run_cli("render", str(blueprint), "--out", str(svg_out))
    assert ren.returncode == 0, ren.stderr
    assert "<svg" in svg_out.read_text(encoding="utf-8")

    # Introduce DATC keyword + asymmetry + phantom overlap
    broken_payload = json.loads(blueprint.read_text(encoding="utf-8"))
    broken_payload["nodes"]["provinces"]["THE"] = broken_payload["nodes"]["provinces"].pop("PR0")
    broken_payload["nodes"]["provinces"]["THE"]["id"] = "THE"
    broken_payload["nodes"]["provinces"]["THE"]["armyAdj"] = []
    broken_payload["geometry"]["provinces"]["THE"] = broken_payload["geometry"]["provinces"]["PR1"]
    broken_payload["style"]["provinces"]["THE"] = broken_payload["style"]["provinces"]["PR1"]
    broken_file = tmp_path / "broken.json"
    broken_file.write_text(json.dumps(broken_payload), encoding="utf-8")

    val_bad = _run_cli("validate", str(broken_file), "--json")
    assert val_bad.returncode == 1
    bad_data = json.loads(val_bad.stdout)
    assert bad_data["valid"] is False
    assert len(bad_data["errors"]) >= 1
    assert len(bad_data["fix_hints"]) >= 1
