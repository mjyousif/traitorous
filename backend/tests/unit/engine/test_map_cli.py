"""Unit tests for the standalone agentic map CLI (`scripts/map_cli.py`)."""

from __future__ import annotations

import importlib.util
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
CLI = ROOT / "scripts" / "map_cli.py"

_spec = importlib.util.spec_from_file_location("map_cli", CLI)
assert _spec is not None and _spec.loader is not None
_map_cli = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_map_cli)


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


def test_map_cli_scaffold_render_and_broken_feedback(tmp_path: Path, capsys) -> None:
    blueprint = tmp_path / "starter.json"
    sc_code = _map_cli.main(
        [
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
        ]
    )
    capsys.readouterr()
    assert sc_code == 0
    assert blueprint.exists()

    val_ok_code = _map_cli.main(["validate", str(blueprint), "--json"])
    val_ok_out = capsys.readouterr().out
    assert val_ok_code == 0, val_ok_out
    ok_data = json.loads(val_ok_out)
    assert ok_data["datc_valid"] is True

    svg_out = tmp_path / "preview.svg"
    ren_code = _map_cli.main(["render", str(blueprint), "--out", str(svg_out)])
    capsys.readouterr()
    assert ren_code == 0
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

    val_bad_code = _map_cli.main(["validate", str(broken_file), "--json"])
    val_bad_out = capsys.readouterr().out
    assert val_bad_code == 1
    bad_data = json.loads(val_bad_out)
    assert bad_data["valid"] is False
    assert len(bad_data["errors"]) >= 1
    assert len(bad_data["fix_hints"]) >= 1
