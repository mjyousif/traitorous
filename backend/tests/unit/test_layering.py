"""Which way backend packages may import (AGENTS.md section 2).

domain <- engine <- storage / security / ws / scenarios <- services <- api <- main

`engine/` is the pure rules: it reads map packs through the `storage.map_store` port and nothing
else outside `domain/`. Imports inside functions count too, since that is how a cycle gets hidden.
"""

import ast
from pathlib import Path

import pytest

BACKEND_DIR = Path(__file__).resolve().parents[2]

HTTP = {"fastapi", "starlette"}
APP = {"api", "services", "main"}

# Package -> top-level modules it must never import.
FORBIDDEN: dict[str, set[str]] = {
    "domain": {"engine", "storage", "security", "ws", "scenarios", *APP, *HTTP},
    "engine": {"storage", "security", "ws", "scenarios", *APP, *HTTP},
    "storage": APP,
    "security": APP,
    "ws": APP,
    "scenarios": APP,
    "services": {"api", "main"},
}

# Dotted modules a package may import even though their top-level package is forbidden.
ALLOWED: dict[str, set[str]] = {
    "engine": {"storage.map_store"},
}


def _imported_modules(tree: ast.AST) -> list[tuple[int, str]]:
    """Every absolute module an AST imports, with `from pkg import mod` read as `pkg.mod`."""
    found: list[tuple[int, str]] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            found.extend((node.lineno, alias.name) for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module and node.level == 0:
            found.append((node.lineno, node.module))
            found.extend((node.lineno, f"{node.module}.{alias.name}") for alias in node.names)
    return found


def _violations(package: str) -> list[str]:
    allowed = ALLOWED.get(package, set())
    out: list[str] = []
    for path in sorted((BACKEND_DIR / package).rglob("*.py")):
        tree = ast.parse(path.read_text(encoding="utf-8"))
        imports = _imported_modules(tree)
        # A `from pkg import mod` is fine when `pkg.mod` is allowed.
        allowed_lines = {
            line
            for line, mod in imports
            if any(mod == a or mod.startswith(f"{a}.") for a in allowed)
        }
        for line, mod in imports:
            if mod.split(".")[0] not in FORBIDDEN[package] or line in allowed_lines:
                continue
            rel = path.relative_to(BACKEND_DIR).as_posix()
            out.append(f"{rel}:{line} imports {mod}")
    return sorted(set(out))


@pytest.mark.parametrize("package", sorted(FORBIDDEN))
def test_package_imports_point_inward(package: str):
    assert (BACKEND_DIR / package).is_dir()
    assert _violations(package) == []


def test_engine_reads_storage_only_through_the_map_store_port():
    """The one storage module engine may import must itself stay free of engine, or it cycles."""
    tree = ast.parse((BACKEND_DIR / "storage" / "map_store.py").read_text(encoding="utf-8"))
    assert not [m for _, m in _imported_modules(tree) if m.split(".")[0] in {"engine", *APP}]


def test_the_guard_catches_a_hidden_import():
    tree = ast.parse("def f():\n    from storage.store import GAME_SUMMARIES\n")
    assert (2, "storage.store") in _imported_modules(tree)
