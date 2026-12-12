"""`scripts/seed_local.py` must keep importing and building every preset as the engine changes."""

import importlib.util
from pathlib import Path

import pytest
from scenarios.presets import SCENARIO_IDS

SCRIPT = Path(__file__).resolve().parents[3] / "scripts" / "seed_local.py"


def _load_script():
    spec = importlib.util.spec_from_file_location("seed_local", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.mark.parametrize("preset", ["all_pieces", *sorted(SCENARIO_IDS)])
def test_every_preset_builds(preset):
    state = _load_script().build_game_state(preset, f"seed_test_{preset}")
    assert state.units
