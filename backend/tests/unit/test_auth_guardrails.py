"""Structural auth guardrails mirroring `test_layering.py` and `test_match_guards.py`."""

import ast
from pathlib import Path

from fastapi.routing import APIRoute
from main import app
from starlette.routing import WebSocketRoute

BACKEND_DIR = Path(__file__).resolve().parents[2]

AUTH_REQUIRED_ROUTES: set[tuple[str, str]] = {
    ("DELETE", "/api/account"),
    ("GET", "/api/account/name"),
    ("PATCH", "/api/account/profile"),
    ("PUT", "/api/account/name"),
    ("PUT", "/api/account/portrait"),
    ("GET", "/api/games/mine"),
    ("POST", "/api/games/new-sandbox"),
    ("GET", "/api/notifications"),
    ("GET", "/api/notifications/unread"),
    ("POST", "/api/notifications/read"),
    ("GET", "/api/notifications/settings"),
    ("PUT", "/api/notifications/settings"),
    ("POST", "/api/studio/maps"),
    ("PUT", "/api/studio/maps/{map_id}"),
    ("POST", "/api/studio/maps/{map_id}/publish"),
    ("POST", "/api/studio/maps/{map_id}/unpublish"),
    ("DELETE", "/api/studio/maps/{map_id}"),
    ("GET", "/api/users/me/profile"),
    ("GET", "/api/users/me/games"),
    ("GET", "/api/users/me/stats"),
}

CONTEXT_AUTH_ROUTES: set[tuple[str, str]] = {
    ("GET", "/api/games/{game_id}"),
    ("POST", "/api/games/{game_id}/unlock"),
    ("DELETE", "/api/games/{game_id}"),
    ("POST", "/api/games"),
    ("POST", "/api/games/solo-sandbox"),
    ("POST", "/api/games/save-sandbox"),
    ("GET", "/api/game"),
    ("POST", "/api/games/{game_id}/join"),
    ("POST", "/api/games/{game_id}/release-seat"),
    ("POST", "/api/games/{game_id}/hide"),
    ("POST", "/api/games/{game_id}/surrender"),
    ("POST", "/api/power"),
    ("POST", "/api/games/{game_id}/acknowledge-game-over"),
    ("GET", "/api/games/{game_id}/bans"),
    ("POST", "/api/games/{game_id}/kick"),
    ("POST", "/api/games/{game_id}/ban"),
    ("POST", "/api/games/{game_id}/unban"),
    ("POST", "/api/games/{game_id}/start"),
    ("POST", "/api/games/{game_id}/draw/propose"),
    ("POST", "/api/games/{game_id}/draw/accept"),
    ("POST", "/api/games/{game_id}/draw/decline"),
    ("POST", "/api/order"),
    ("POST", "/api/orders/batch"),
    ("POST", "/api/orders/clear-all"),
    ("POST", "/api/finalize"),
    ("POST", "/api/unfinalize"),
    ("POST", "/api/simulate"),
    ("POST", "/api/adjudicate"),
    ("POST", "/api/games/{game_id}/timer/start"),
    ("POST", "/api/games/{game_id}/timer/vote"),
    ("POST", "/api/games/{game_id}/timer/extend"),
    ("POST", "/api/games/{game_id}/timer/pause"),
    ("POST", "/api/games/{game_id}/timer/ready"),
    ("POST", "/api/sandbox/enter"),
    ("POST", "/api/sandbox/exit"),
    ("POST", "/api/sandbox/clear-foreign"),
    ("POST", "/api/sandbox/rewind"),
    ("POST", "/api/sandbox/reset"),
    ("POST", "/api/scenario"),
    ("POST", "/api/test/seed"),
    ("GET", "/api/admin/status"),
    ("POST", "/api/admin/rollback"),
    ("POST", "/api/admin/set-turn"),
    ("POST", "/api/admin/acknowledge"),
    ("POST", "/api/admin/timer/pause"),
    ("POST", "/api/admin/timer/resume"),
    ("POST", "/api/admin/timer/deadline"),
    ("POST", "/api/admin/timer/stop"),
    ("PUT", "/api/admin/timer/settings"),
    ("POST", "/api/admin/board-edit"),
    ("GET", "/api/history"),
    ("GET", "/api/history/stats"),
    ("GET", "/api/history/{index}"),
    ("GET", "/api/maps/{map_id}"),
    ("GET", "/api/maps/{map_id}/nodes"),
    ("GET", "/api/maps/{map_id}/geometry"),
    ("GET", "/api/maps/{map_id}/style"),
    ("GET", "/api/maps/{map_id}/openings"),
    ("GET", "/api/maps/{map_id}/art/{asset_path}"),
    ("GET", "/api/press"),
    ("POST", "/api/press/read"),
    ("POST", "/api/press"),
    ("POST", "/api/press/{message_id}/decline"),
    ("GET", "/api/search"),
    ("GET", "/api/studio/maps"),
    ("GET", "/api/studio/maps/{map_id}"),
    ("POST", "/api/studio/maps/playtest"),
    ("POST", "/api/studio/maps/validate"),
    ("POST", "/api/studio/maps/{map_id}/playtest"),
    ("GET", "/api/users/{username}/profile"),
    ("GET", "/api/users/{username}/games"),
    ("GET", "/api/users/{username}/stats"),
}

INTERNAL_AUTH_ROUTES: set[tuple[str, str]] = {
    ("POST", "/api/internal/tick-deadlines"),
}

PUBLIC_ROUTES: set[tuple[str, str]] = {
    ("GET", "/api/features"),
    ("GET", "/api/games"),
    ("GET", "/api/games/browse"),
    ("GET", "/api/maps"),
    ("GET", "/api/stats/global"),
    ("POST", "/api/account/login"),
    ("POST", "/api/account/magic-link"),
    ("POST", "/api/account/password-reset"),
    ("POST", "/api/client-errors"),
    ("GET", "/api/notifications/unsubscribe/{token}"),
    ("POST", "/api/notifications/unsubscribe/{token}"),
    ("WS", "/ws/games/{game_id}"),
    ("WS", "/ws/lobby"),
}


def _collect_endpoint_dep_names(dependant) -> set[str]:
    """Collect dependency names declared on the endpoint itself, excluding router-level
    `saved_sandbox_guard` (which otherwise injects `get_current_user` onto every HTTP route)."""
    names: set[str] = set()
    if dependant is None:
        return names
    for dep in getattr(dependant, "dependencies", ()):
        call = getattr(dep, "call", None)
        name = getattr(call, "__name__", None)
        if name == "saved_sandbox_guard":
            continue
        if name is not None:
            names.add(name)
        names |= _collect_endpoint_dep_names(dep)
    return names


def _iter_routes(routes):
    for route in routes:
        include = getattr(route, "include_context", None)
        if include is not None:
            yield from _iter_routes(route.original_router.routes)
        elif isinstance(route, (APIRoute, WebSocketRoute)):
            yield route


def test_every_api_and_ws_route_has_explicit_auth_classification():
    seen: dict[tuple[str, str], set[str]] = {}
    for route in _iter_routes(app.routes):
        path = getattr(route, "path_format", route.path)
        if not path.startswith(("/api", "/ws")):
            continue
        methods = sorted(getattr(route, "methods", {"WS"}))
        deps = _collect_endpoint_dep_names(getattr(route, "dependant", None))
        for method in methods:
            seen[(method, path)] = deps

    classified = AUTH_REQUIRED_ROUTES | CONTEXT_AUTH_ROUTES | INTERNAL_AUTH_ROUTES | PUBLIC_ROUTES
    assert set(seen) == classified, (
        f"Unclassified routes: {sorted(set(seen) - classified)}; "
        f"Stale classifications: {sorted(classified - set(seen))}"
    )

    # Disjointness
    groups = [AUTH_REQUIRED_ROUTES, CONTEXT_AUTH_ROUTES, INTERNAL_AUTH_ROUTES, PUBLIC_ROUTES]
    assert sum(len(g) for g in groups) == len(classified)

    for key in AUTH_REQUIRED_ROUTES:
        assert seen[key] & {"require_authenticated_user", "require_account_user"}, (
            f"{key} must declare require_authenticated_user or require_account_user, got {seen[key]}"
        )
    for key in CONTEXT_AUTH_ROUTES:
        assert "get_current_user" in seen[key], (
            f"{key} must declare get_current_user on the endpoint, got {seen[key]}"
        )
    for key in INTERNAL_AUTH_ROUTES:
        assert "_require_internal_tick_auth" in seen[key], (
            f"{key} must declare _require_internal_tick_auth, got {seen[key]}"
        )
    # Sanity check: router-level saved_sandbox_guard must NOT leak get_current_user onto public routes.
    assert "get_current_user" not in seen[("GET", "/api/features")]


def _is_raw_games_expr(node: ast.AST) -> bool:
    if isinstance(node, ast.Subscript):
        return isinstance(node.value, ast.Name) and node.value.id == "GAMES"
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute):
        return (
            isinstance(node.func.value, ast.Name)
            and node.func.value.id == "GAMES"
            and node.func.attr == "get"
        )
    return False


def test_api_handlers_never_return_raw_games_dict_entry():
    offenders: list[str] = []
    for py_file in sorted((BACKEND_DIR / "api").glob("*.py")):
        tree = ast.parse(py_file.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                # Only the local-only test seed endpoint returns raw seeded state.
                if py_file.name == "admin.py" and node.name == "seed_test_scenario":
                    continue
                for child in ast.walk(node):
                    if not isinstance(child, ast.Return) or child.value is None:
                        continue
                    if _is_raw_games_expr(child.value):
                        offenders.append(f"{py_file.name}:{child.lineno} in {node.name}")
                    elif isinstance(child.value, ast.Call):
                        for kw in child.value.keywords:
                            if kw.arg == "state" and _is_raw_games_expr(kw.value):
                                offenders.append(f"{py_file.name}:{child.lineno} in {node.name}")
    assert not offenders, f"Handlers returning raw GAMES[...] state: {offenders}"


def test_host_ban_checks_live_only_in_security_package():
    offenders: list[str] = []
    for py_file in sorted(BACKEND_DIR.rglob("*.py")):
        if "tests" in py_file.parts or ".venv" in py_file.parts or "security" in py_file.parts:
            continue
        tree = ast.parse(py_file.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if isinstance(node, ast.Compare):
                for op, comparator in zip(node.ops, node.comparators, strict=False):
                    if (
                        isinstance(op, ast.Eq)
                        and isinstance(comparator, ast.Constant)
                        and comparator.value == "host_ban"
                        and isinstance(node.left, ast.Attribute)
                        and node.left.attr == "reason"
                    ):
                        rel = py_file.relative_to(BACKEND_DIR).as_posix()
                        offenders.append(f"{rel}:{node.lineno}")
    assert not offenders, f"Direct reason == 'host_ban' outside security/: {offenders}"


def test_redirect_allowlist_checks_is_local_dev_not_is_hosted():
    src = (BACKEND_DIR / "security" / "redirect.py").read_text(encoding="utf-8")
    tree = ast.parse(src)
    imported = {
        alias.name
        for node in ast.walk(tree)
        if isinstance(node, ast.ImportFrom) and node.module == "runtime_mode"
        for alias in node.names
    }
    assert "is_local_dev" in imported
    assert "is_hosted" not in imported
