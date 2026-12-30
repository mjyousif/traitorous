"""The program behind the rules engine: finding it, asking it, and starting it again."""

import json
import sys
from concurrent.futures import ThreadPoolExecutor

import pytest
from engine.godip import process
from engine.godip.process import (
    BRIDGE_ENV,
    BridgeProcess,
    GodipError,
    GodipUnavailableError,
    find_bridge,
)

NO_MAP = '"map":{"powers":[],"provinces":{},"startingUnits":[]}'


@pytest.fixture
def bridge():
    bridge = BridgeProcess()
    yield bridge
    bridge.close()


def _python(program: str) -> BridgeProcess:
    """A stand-in for `godip-bridge`, for what the real one never does."""
    return BridgeProcess(lambda: [sys.executable, "-c", f"import json, sys\n{program}"])


def _map(province: str) -> str:
    """A map with one mistake, which names `province`."""
    nodes = {
        "powers": [],
        "provinces": {
            province: {"id": province, "name": province, "type": "LAND", "armyAdj": ["XXX"]}
        },
        "startingUnits": [],
    }
    return f'"map":{json.dumps(nodes)}'


def test_the_setting_wins_over_the_built_program(monkeypatch):
    monkeypatch.setenv(BRIDGE_ENV, "/somewhere/else/godip-bridge")
    assert find_bridge() == "/somewhere/else/godip-bridge"


def test_without_a_program_the_error_says_how_to_get_one(monkeypatch, tmp_path):
    monkeypatch.delenv(BRIDGE_ENV, raising=False)
    monkeypatch.setenv("PATH", str(tmp_path))
    monkeypatch.setattr(process, "_BUILT", tmp_path / "godip-bridge")
    with pytest.raises(GodipUnavailableError, match=r"scripts/build_bridge\.py"):
        BridgeProcess().ask("validate_map", NO_MAP)


def test_a_setting_that_names_no_program_is_an_error(monkeypatch, tmp_path):
    monkeypatch.setenv(BRIDGE_ENV, str(tmp_path / "missing"))
    with pytest.raises(GodipUnavailableError, match="missing"):
        BridgeProcess().ask("validate_map", NO_MAP)


def test_one_program_answers_every_question(bridge):
    bridge.ask("validate_map", NO_MAP)
    first = bridge._process
    bridge.ask("validate_map", NO_MAP)
    assert bridge._process is first


def test_a_question_it_refuses_leaves_it_running(bridge):
    with pytest.raises(GodipError, match="could not no_such_question"):
        bridge.ask("no_such_question", NO_MAP)
    first = bridge._process
    assert bridge.ask("validate_map", NO_MAP) is not None
    assert bridge._process is first


def test_a_program_that_died_is_started_again(bridge):
    before = bridge.ask("validate_map", NO_MAP)
    first = bridge._process
    first.kill()
    first.wait()
    assert bridge.ask("validate_map", NO_MAP) == before
    assert bridge._process is not first


def test_closing_ends_the_program(bridge):
    bridge.ask("validate_map", NO_MAP)
    first = bridge._process
    bridge.close()
    assert first.returncode == 0
    assert bridge.ask("validate_map", NO_MAP) is not None


def test_threads_get_the_answers_to_their_own_questions(bridge):
    provinces = [f"P{n:02}" for n in range(40)]
    with ThreadPoolExecutor(8) as pool:
        answers = pool.map(lambda p: bridge.ask("validate_map", _map(p)), provinces)
        named = [{problem.get("province") for problem in a["problems"]} - {None} for a in answers]
    assert named == [{province} for province in provinces]


def test_a_program_that_keeps_dying_is_an_error():
    dying = _python("sys.stdin.readline()")
    with pytest.raises(GodipError, match="stopped while asked to validate_map"):
        dying.ask("validate_map", NO_MAP)
    assert dying._process is None


def test_an_answer_to_another_question_is_never_used():
    confused = _python(
        "for line in sys.stdin:\n"
        "    print(json.dumps({'id': json.loads(line)['id'] - 1, 'result': {}}), flush=True)"
    )
    with pytest.raises(GodipError, match="answered another question"):
        confused.ask("validate_map", NO_MAP)
    assert confused._process is None
