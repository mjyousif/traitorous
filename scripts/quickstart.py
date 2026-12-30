#!/usr/bin/env python3
"""
Quickstart script for Diplomacy 1901 Tactical Engine.
Sets up dependencies and launches both the backend (FastAPI) and frontend (Vite) servers.
"""

import argparse
import os
import platform
import shutil
import subprocess
import sys
import threading
import time
import webbrowser
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
SCRIPTS_DIR = ROOT_DIR / "scripts"
BACKEND_DIR = ROOT_DIR / "backend"
FRONTEND_DIR = ROOT_DIR / "frontend"

if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from build_bridge import build_bridge  # noqa: E402
from link_skills import main as link_skills  # noqa: E402
from local_supabase import (  # noqa: E402
    DEFAULT_DEV_EMAIL,
    DEFAULT_DEV_PASSWORD,
    bootstrap_full_local,
    stop_local_supabase,
)

IS_WINDOWS = platform.system() == "Windows"
VENV_DIR = ROOT_DIR / ".venv"
VENV_PYTHON = (
    VENV_DIR / ("Scripts" if IS_WINDOWS else "bin") / ("python.exe" if IS_WINDOWS else "python")
)
NPM_CMD = "npm.cmd" if IS_WINDOWS else "npm"


class Colors:
    HEADER = "\033[95m"
    BLUE = "\033[94m"
    CYAN = "\033[96m"
    GREEN = "\033[92m"
    YELLOW = "\033[93m"
    RED = "\033[91m"
    RESET = "\033[0m"
    BOLD = "\033[1m"


def print_colored(text: str, color: str = ""):
    if sys.stdout.isatty():
        print(f"{color}{text}{Colors.RESET}")
    else:
        print(text)


def stream_logs(pipe, prefix: str, color: str):
    """Read lines from a sub-process stdout/stderr and output with prefix."""
    try:
        for line in iter(pipe.readline, ""):
            if not line:
                break
            clean_line = line.rstrip()
            if clean_line:
                if sys.stdout.isatty():
                    print(f"{color}[{prefix}]{Colors.RESET} {clean_line}")
                else:
                    print(f"[{prefix}] {clean_line}")
    except Exception:
        pass
    finally:
        try:
            pipe.close()
        except Exception:
            pass


def check_prerequisites():
    print_colored("--> Checking prerequisites...", Colors.HEADER)

    # Check python
    python_version = sys.version_info
    if python_version < (3, 10):
        print_colored(f"Error: Python 3.10+ is required (found {python_version.major}.{python_version.minor})", Colors.RED)
        sys.exit(1)
    print_colored(f"  [OK] Python {python_version.major}.{python_version.minor}.{python_version.micro}", Colors.GREEN)

    # Check npm / node
    npm_path = shutil.which(NPM_CMD) or shutil.which("npm")
    if not npm_path:
        print_colored("Warning: Node.js / npm not found in PATH. Frontend startup may fail.", Colors.YELLOW)
        print_colored("  Please install Node.js from https://nodejs.org/", Colors.YELLOW)
    else:
        print_colored(f"  [OK] npm detected ({npm_path})", Colors.GREEN)


def setup_backend():
    print_colored("--> Setting up Python backend environment...", Colors.HEADER)

    uv = shutil.which("uv")
    if not uv:
        print_colored("Error: uv is required. Install it from https://docs.astral.sh/uv/", Colors.RED)
        sys.exit(1)

    # Creates ROOT_DIR/.venv if needed and installs exactly what uv.lock pins (a no-op when current).
    print_colored("  Syncing Python dependencies with uv...", Colors.CYAN)
    subprocess.run([uv, "sync", "--frozen"], cwd=str(ROOT_DIR), check=True)
    print_colored("  [OK] Backend Python dependencies verified.", Colors.GREEN)

    build_bridge()
    print_colored("  [OK] Rules engine (godip-bridge) is up to date.", Colors.GREEN)


def _frontend_needs_install(frontend_dir: Path) -> bool:
    """Return True when node_modules is missing or stale relative to package manifests."""
    node_modules = frontend_dir / "node_modules"
    installed_lock = node_modules / ".package-lock.json"
    if not node_modules.exists() or not installed_lock.exists():
        return True
    installed_mtime = installed_lock.stat().st_mtime
    for name in ("package.json", "package-lock.json"):
        manifest = frontend_dir / name
        if manifest.exists() and manifest.stat().st_mtime > installed_mtime:
            return True
    return False


def setup_frontend():
    print_colored("--> Setting up Frontend environment...", Colors.HEADER)
    if _frontend_needs_install(FRONTEND_DIR):
        print_colored("  Installing npm dependencies in frontend...", Colors.CYAN)
        subprocess.run([NPM_CMD, "install"], cwd=str(FRONTEND_DIR), check=True)
        print_colored("  [OK] Frontend dependencies installed.", Colors.GREEN)
    else:
        print_colored("  [OK] Frontend node_modules up to date.", Colors.GREEN)


def run_tests():
    print_colored("--> Running test suites...", Colors.HEADER)

    # Backend tests
    print_colored("  Running backend pytest...", Colors.CYAN)
    backend_res = subprocess.run([str(VENV_PYTHON), "-m", "pytest", "backend"], cwd=str(ROOT_DIR))
    if backend_res.returncode != 0:
        print_colored("Backend tests failed!", Colors.RED)
        return False

    # Frontend build test
    print_colored("  Testing frontend typecheck and build...", Colors.CYAN)
    frontend_res = subprocess.run([NPM_CMD, "run", "build"], cwd=str(FRONTEND_DIR))
    if frontend_res.returncode != 0:
        print_colored("Frontend build failed!", Colors.RED)
        return False

    print_colored("[OK] All tests and builds passed!", Colors.GREEN)
    return True


def backend_env(extra: dict[str, str] | None = None) -> dict:
    """Environment for the local backend.

    In Quick Local mode (default), enables ALLOW_INSECURE_DEV_AUTH=true so unsigned local demo
    tokens work without Supabase. In Full Local mode (`--full`), `extra` sets SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY, MAP_STORE_BACKEND=supabase, and ALLOW_INSECURE_DEV_AUTH=false.
    """
    env = os.environ.copy()
    if not env.get("ENVIRONMENT"):
        env["ENVIRONMENT"] = "development"
    env.setdefault("ALLOW_INSECURE_DEV_AUTH", "true")
    env.setdefault("ENABLE_MAP_STUDIO", "true")
    env.setdefault("ENABLE_AERO_THEME", "true")
    if extra:
        env.update(extra)
    return env


def frontend_env(dev_login: bool, extra: dict[str, str] | None = None) -> dict:
    """Environment for the Vite dev server.

    In Quick Local mode, signs in a throwaway local player unless `--no-dev-login` is passed.
    In Full Local mode (`--full`), `extra` injects VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY,
    and VITE_DEV_LOGIN=0 so Vite uses real local Supabase Auth.
    """
    env = os.environ.copy()
    if not dev_login:
        env["VITE_DEV_LOGIN"] = "0"
    if extra:
        env.update(extra)
    return env


def start_services(
    backend_only=False,
    frontend_only=False,
    no_open=False,
    dev_login=True,
    backend_overrides: dict[str, str] | None = None,
    frontend_overrides: dict[str, str] | None = None,
    supa_info: dict[str, str] | None = None,
):
    procs = []

    tier_label = (
        "Tier 2: Full Offline Local (Supabase Postgres + Auth + Storage)"
        if supa_info
        else "Tier 1: Quick Local (In-Memory State + Disk Maps)"
    )
    print_colored("\n=======================================================", Colors.BOLD)
    print_colored("   Starting Diplomacy 1901 Tactical Engine Dev Stack   ", Colors.BOLD + Colors.CYAN)
    print_colored(f"   {tier_label}", Colors.CYAN)
    print_colored("=======================================================\n", Colors.BOLD)

    resolved_backend_env = backend_env(backend_overrides)
    studio_enabled = resolved_backend_env.get("ENABLE_MAP_STUDIO", "").strip().lower() in {
        "1",
        "true",
        "yes",
        "on",
    }

    # Start Backend
    if not frontend_only:
        print_colored("Starting FastAPI backend on http://127.0.0.1:8000...", Colors.BLUE)
        backend_cmd = [
            str(VENV_PYTHON),
            "-m",
            "uvicorn",
            "main:app",
            "--reload",
            "--port",
            "8000",
        ]
        p_backend = subprocess.Popen(
            backend_cmd,
            cwd=str(BACKEND_DIR),
            env=resolved_backend_env,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            bufsize=1,
        )
        procs.append(("Backend", p_backend))

        t_out = threading.Thread(
            target=stream_logs,
            args=(p_backend.stdout, "BACKEND", Colors.BLUE),
            daemon=True,
        )
        t_err = threading.Thread(
            target=stream_logs,
            args=(p_backend.stderr, "BACKEND", Colors.RED),
            daemon=True,
        )
        t_out.start()
        t_err.start()

    # Start Frontend
    if not backend_only:
        print_colored("Starting Vite frontend on http://localhost:5173...", Colors.GREEN)
        frontend_cmd = [NPM_CMD, "run", "dev"]
        p_frontend = subprocess.Popen(
            frontend_cmd,
            cwd=str(FRONTEND_DIR),
            env=frontend_env(dev_login, frontend_overrides),
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            bufsize=1,
        )
        procs.append(("Frontend", p_frontend))

        t_out = threading.Thread(
            target=stream_logs,
            args=(p_frontend.stdout, "FRONTEND", Colors.GREEN),
            daemon=True,
        )
        t_err = threading.Thread(
            target=stream_logs,
            args=(p_frontend.stderr, "FRONTEND", Colors.RED),
            daemon=True,
        )
        t_out.start()
        t_err.start()

    if not backend_only and not no_open:
        def open_browser():
            time.sleep(2)
            try:
                webbrowser.open("http://localhost:5173")
            except Exception:
                pass

        threading.Thread(target=open_browser, daemon=True).start()

    print_colored("\nDev servers running!", Colors.BOLD + Colors.GREEN)
    print_colored("  - Frontend:        http://localhost:5173", Colors.CYAN)
    if studio_enabled:
        print_colored("  - Map Studio:      http://localhost:5173/studio", Colors.CYAN)
    print_colored("  - Backend:         http://127.0.0.1:8000 (Docs: http://127.0.0.1:8000/docs)", Colors.CYAN)
    if supa_info:
        print_colored(f"  - Supabase API:    {supa_info['api_url']}", Colors.CYAN)
        print_colored(f"  - Supabase Studio: {supa_info['studio_url']}", Colors.CYAN)
        print_colored(f"  - Mailpit Inbox:   {supa_info['mailpit_url']}", Colors.CYAN)
        print_colored(
            f"  - Dev Login:       {DEFAULT_DEV_EMAIL} / {DEFAULT_DEV_PASSWORD}",
            Colors.GREEN,
        )
        print_colored(
            "  (Local Supabase containers stay up on Ctrl+C; run `--stop-full` to stop them.)",
            Colors.YELLOW,
        )
    print_colored("Press Ctrl+C to terminate both servers.\n", Colors.YELLOW)

    try:
        while True:
            for name, p in procs:
                ret = p.poll()
                if ret is not None:
                    print_colored(f"{name} process exited with code {ret}", Colors.YELLOW)
                    return
            time.sleep(0.5)
    except KeyboardInterrupt:
        print_colored("\nShutting down dev servers...", Colors.YELLOW)
    finally:
        for name, p in procs:
            try:
                p.terminate()
                p.wait(timeout=3)
            except Exception:
                try:
                    p.kill()
                except Exception:
                    pass
        print_colored("All servers stopped. Goodbye!", Colors.GREEN)


def main():
    parser = argparse.ArgumentParser(description="Quickstart runner for Diplomacy 1901 Tactical Engine")
    parser.add_argument("--backend-only", action="store_true", help="Launch only the backend server")
    parser.add_argument("--frontend-only", action="store_true", help="Launch only the frontend server")
    parser.add_argument("--setup-only", action="store_true", help="Only verify and install dependencies")
    parser.add_argument("--test", action="store_true", help="Run backend tests and frontend build check")
    parser.add_argument("--no-open", action="store_true", help="Do not automatically open the browser")
    parser.add_argument(
        "--no-dev-login",
        action="store_true",
        help="Do not sign in a throwaway local player on load (to test the signed-out experience)",
    )
    parser.add_argument(
        "--full",
        action="store_true",
        help="Tier 2 Full Offline Local: boot local Supabase Docker stack (Postgres + Auth + Storage + Studio)",
    )
    parser.add_argument(
        "--reset-db",
        action="store_true",
        help="Reset local Supabase database and replay all migrations cleanly (implies --full)",
    )
    parser.add_argument(
        "--stop-full",
        action="store_true",
        help="Stop local Supabase Docker containers and exit",
    )

    args = parser.parse_args()

    if args.stop_full:
        stop_local_supabase(ROOT_DIR)
        print_colored("[OK] Local Supabase containers stopped.", Colors.GREEN)
        return

    use_full = args.full or args.reset_db

    check_prerequisites()
    link_skills()  # .claude/skills -> .agents/skills, so Claude Code finds the project skills

    if not args.frontend_only or use_full:
        setup_backend()

    if not args.backend_only:
        setup_frontend()

    if args.setup_only:
        print_colored("\n[OK] Setup completed successfully!", Colors.GREEN)
        return

    if args.test:
        success = run_tests()
        sys.exit(0 if success else 1)

    backend_overrides: dict[str, str] | None = None
    frontend_overrides: dict[str, str] | None = None
    supa_info: dict[str, str] | None = None
    if use_full:
        py_exe = str(VENV_PYTHON if VENV_PYTHON.is_file() else sys.executable)
        boot = bootstrap_full_local(ROOT_DIR, python_exe=py_exe, reset_db=args.reset_db)
        supa_info = boot["supabase"]  # type: ignore[assignment]
        backend_overrides = boot["backend_env"]  # type: ignore[assignment]
        frontend_overrides = boot["frontend_env"]  # type: ignore[assignment]

    start_services(
        backend_only=args.backend_only,
        frontend_only=args.frontend_only,
        no_open=args.no_open,
        dev_login=not args.no_dev_login,
        backend_overrides=backend_overrides,
        frontend_overrides=frontend_overrides,
        supa_info=supa_info,
    )


if __name__ == "__main__":
    main()
