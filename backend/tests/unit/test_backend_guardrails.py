"""Structural and schema-contract guardrails for the backend."""

import re
from enum import Enum
from pathlib import Path

import pytest
from domain.board import ProvinceType, UnitType
from domain.game_state import ClockMode, TimerStage
from domain.issues import IssueCode, IssueSeverity
from domain.orders import OrderType

BACKEND_DIR = Path(__file__).resolve().parents[2]
REPO_ROOT = BACKEND_DIR.parent
FRONTEND_TYPES_DIR = REPO_ROOT / "frontend" / "src" / "types"
FRONTEND_TYPES_PATH = FRONTEND_TYPES_DIR / "diplomacy.ts"

CEILING_LINES = 500
CEILING_ALLOWLIST: set[str] = set()


def test_production_modules_respect_500_line_ceiling():
    """Every production Python module in backend/ (except static province data) stays <= 500 lines."""
    offenders: list[str] = []
    for py_file in sorted(BACKEND_DIR.rglob("*.py")):
        if "tests" in py_file.parts or ".venv" in py_file.parts:
            continue
        rel = py_file.relative_to(BACKEND_DIR).as_posix()
        if rel in CEILING_ALLOWLIST:
            continue
        line_count = len(py_file.read_text(encoding="utf-8").splitlines())
        if line_count > CEILING_LINES:
            offenders.append(f"{rel}: {line_count} lines (ceiling {CEILING_LINES})")

    assert not offenders, (
        "Production modules exceeded the 500-line modularity ceiling:\n" + "\n".join(offenders)
    )


def _extract_ts_union_literals(ts_source: str, type_name: str) -> set[str]:
    pattern = rf"export\s+type\s+{re.escape(type_name)}\s*=\s*(.*?);"
    match = re.search(pattern, ts_source, flags=re.DOTALL)
    assert match is not None, f"Could not find `export type {type_name}` in {FRONTEND_TYPES_DIR}"
    return set(re.findall(r"'([^']+)'", match.group(1)))


@pytest.mark.parametrize(
    "py_enum, ts_name",
    [
        (UnitType, "UnitType"),
        (ProvinceType, "ProvinceType"),
        (OrderType, "OrderType"),
        (IssueSeverity, "IssueSeverity"),
        (IssueCode, "IssueCode"),
        (TimerStage, "TimerStage"),
        (ClockMode, "ClockMode"),
    ],
)
def test_backend_frontend_enum_contracts(py_enum: type[Enum], ts_name: str):
    """Backend enum values must match the union types in `frontend/src/types/` exactly
    (`diplomacy.ts` and the files it re-exports, such as `turnClock.ts`)."""
    ts_source = "\n".join(
        path.read_text(encoding="utf-8") for path in sorted(FRONTEND_TYPES_DIR.glob("*.ts"))
    )
    ts_values = _extract_ts_union_literals(ts_source, ts_name)
    py_values = {member.value for member in py_enum}
    assert py_values == ts_values, (
        f"Contract mismatch for {ts_name}: "
        f"backend-only={sorted(py_values - ts_values)}, "
        f"frontend-only={sorted(ts_values - py_values)}"
    )


def test_power_id_contract_is_open_string():
    """Power ids are dynamic Map Pack strings rather than a closed enum/union."""
    ts_source = FRONTEND_TYPES_PATH.read_text(encoding="utf-8")
    assert re.search(r"export\s+type\s+PowerId\s*=\s*string;", ts_source) is not None
    assert re.search(r"export\s+type\s+Power\s*=\s*PowerId;", ts_source) is not None
