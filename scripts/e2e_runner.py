#!/usr/bin/env python3
"""
Traitorous - LLM-Driven E2E Interactive & Visual Test Runner.

Orchestrates headless/headed Playwright test scenarios, captures visual screenshots
at each game step, collects runtime telemetry, and provides clean inspection artifacts
for LLM coding agents and human developers.
"""

import argparse
import json
import os
import platform
import signal
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

from build_bridge import build_bridge

ROOT_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIR = ROOT_DIR / "frontend"
BACKEND_DIR = ROOT_DIR / "backend"
ARTIFACTS_DIR = ROOT_DIR / "artifacts" / "e2e"

IS_WINDOWS = platform.system() == "Windows"
NPM_CMD = "npm.cmd" if IS_WINDOWS else "npm"
NPX_CMD = "npx.cmd" if IS_WINDOWS else "npx"

E2E_DIR = FRONTEND_DIR / "e2e"


def discover_scenarios():
    """Find scenarios from the specs in frontend/e2e/.

    Each `*.spec.ts` starts with two header comments:
        // @scenario <short name>
        // @description <one line>
    Optional headers:
        // @alias <extra name>   (repeatable, extra names accepted by `run`)
        // @order <number>       (position in `list` and `run --all`, lowest first)
    Adding a spec file with that header is all it takes to register a scenario.
    The file name (without `.spec.ts`) also works as a long alias. Names are
    case-insensitive. Scenarios without `@order` come last, by file name.
    Returns (scenarios, aliases), where scenarios is a list of dicts in run order
    and aliases maps every accepted name to its scenario.
    """
    scenarios = []
    aliases = {}
    for spec in sorted(E2E_DIR.glob("*.spec.ts")):
        stem = spec.name[: -len(".spec.ts")]
        name, desc, extra, order = stem, "", [], float("inf")
        with open(spec, "r", encoding="utf-8") as f:
            for line in f.read().splitlines()[:10]:
                if line.startswith("// @scenario "):
                    name = line[len("// @scenario "):].strip()
                elif line.startswith("// @description "):
                    desc = line[len("// @description "):].strip()
                elif line.startswith("// @alias "):
                    extra.append(line[len("// @alias "):].strip())
                elif line.startswith("// @order "):
                    try:
                        order = float(line[len("// @order "):].strip())
                    except ValueError:
                        raise SystemExit(f"Invalid @order in frontend/e2e/{spec.name}")
        name = name.lower()
        sc = {"name": name, "stem": stem, "spec": f"e2e/{spec.name}", "description": desc, "order": order}
        scenarios.append(sc)
        for alias in (name, stem.lower(), *(a.lower() for a in extra)):
            if alias in aliases and aliases[alias] is not sc:
                raise SystemExit(f"Duplicate E2E scenario name '{alias}' in frontend/e2e/")
            aliases[alias] = sc
    scenarios.sort(key=lambda sc: (sc["order"], sc["stem"]))
    return scenarios, aliases


SCENARIOS, SCENARIO_ALIASES = discover_scenarios()

class Colors:
    CYAN = "\033[96m"
    GREEN = "\033[92m"
    YELLOW = "\033[93m"
    RED = "\033[91m"
    BOLD = "\033[1m"
    RESET = "\033[0m"


def print_colored(text: str, color: str = ""):
    if sys.stdout.isatty():
        print(f"{color}{text}{Colors.RESET}")
    else:
        print(text)


def is_service_ready(url: str, timeout: float = 2.0) -> bool:
    try:
        with urllib.request.urlopen(url, timeout=timeout) as response:
            return response.status in (200, 304, 404)
    except Exception:
        return False


def wait_for_service(url: str, name: str, max_wait: float = 25.0) -> bool:
    start_time = time.time()
    while time.time() - start_time < max_wait:
        if is_service_ready(url):
            return True
        time.sleep(0.5)
    return False


def list_scenarios():
    print_colored("\n=== Traitorous E2E Interactive Test Scenarios ===", Colors.CYAN + Colors.BOLD)
    print("Available scenarios for LLM agents & developers:\n")
    for sc in SCENARIOS:
        print_colored(f"  * {sc['name'].ljust(12)} -> {sc['description']}", Colors.GREEN)
        print(f"    Spec: frontend/{sc['spec']}\n")
    print("Usage:")
    print("  python scripts/e2e_runner.py run <scenario_name> [--headed]")
    print("  python scripts/e2e_runner.py run --all\n")


def dump_backend_state(backend_url: str, proxied_url: str, backend_proc) -> None:
    """After a failed run: does the backend still answer, directly and through the frontend's
    proxy, and what is each of its threads doing?"""
    for label, url in (("Backend", backend_url), ("Backend via the frontend proxy", proxied_url)):
        started = time.time()
        answered = is_service_ready(url, timeout=5.0)
        print_colored(
            f"--> {label} {'answered' if answered else 'did NOT answer'} {url} "
            f"({time.time() - started:.1f}s)",
            Colors.CYAN if answered else Colors.RED,
        )
    if backend_proc and backend_proc.poll() is None and not IS_WINDOWS:
        os.kill(backend_proc.pid, signal.SIGUSR1)
        time.sleep(1)
        print_colored("--> Backend thread stacks written to artifacts/e2e/backend.log", Colors.CYAN)


def server_log(name: str):
    """A file for a server's output, kept with the run's artifacts (CI uploads them on failure)."""
    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
    return open(ARTIFACTS_DIR / f"{name}.log", "w", encoding="utf-8")  # noqa: SIM115


def print_scenario_artifacts(scenario_name: str):
    target_dir = ARTIFACTS_DIR / scenario_name
    summary_file = target_dir / "summary.json"

    if not target_dir.exists():
        return

    print_colored(f"\n--- Artifacts for [{scenario_name}] ---", Colors.CYAN + Colors.BOLD)

    if summary_file.exists():
        try:
            with open(summary_file, "r", encoding="utf-8") as f:
                data = json.load(f)
            status = data.get("status", "UNKNOWN")
            status_color = Colors.GREEN if status == "PASSED" else Colors.RED
            print_colored(f"Status: {status}", status_color + Colors.BOLD)

            steps = data.get("steps", [])
            print(f"Captured {len(steps)} step screenshots:")
            for s in steps:
                s_name = s.get("name", "")
                s_path = s.get("screenshot", "")
                uri = Path(s_path).as_uri() if s_path else ""
                print(f"  Step {s.get('step')}: {s_name}")
                print(f"    -> {uri}")

            errs = data.get("consoleErrors", [])
            if errs:
                print_colored(f"\nBrowser Console Errors ({len(errs)}):", Colors.YELLOW)
                for err in errs:
                    print(f"  [ERROR] {err}")

            page_errs = data.get("pageErrors", [])
            if page_errs:
                print_colored(f"\nUncaught Page Runtime Errors ({len(page_errs)}):", Colors.RED)
                for perr in page_errs:
                    print(f"  [PAGEERROR] {perr}")
        except Exception as ex:
            print(f"Could not parse summary: {ex}")
    else:
        # List raw images
        pngs = sorted(target_dir.glob("*.png"))
        for png in pngs:
            print(f"  -> {png.as_uri()}")


def run_scenario(
    scenario_arg: str,
    headed: bool = False,
    base_url: str = "http://localhost:5173",
    api_url: str = "http://localhost:8000",
    built: bool = False,
    workers: str | None = None,
    shard: str | None = None,
    screenshots: bool = True,
) -> int:
    from urllib.parse import urlparse

    backend_proc = None
    frontend_proc = None
    parsed_api = urlparse(api_url)
    api_host = parsed_api.hostname or "127.0.0.1"
    api_port = str(parsed_api.port or 8000)
    parsed_base = urlparse(base_url)
    fe_host = parsed_base.hostname or "127.0.0.1"
    fe_port = str(parsed_base.port or 5173)

    try:
        # Check backend
        backend_url = f"{api_url.rstrip('/')}/api/features"
        if not is_service_ready(backend_url):
            build_bridge()
            print_colored(f"--> Starting FastAPI backend on {api_host}:{api_port}...", Colors.CYAN)
            uvicorn_args = ["main:app", "--host", api_host, "--port", api_port]
            if IS_WINDOWS:
                backend_cmd = [sys.executable, "-m", "uvicorn", *uvicorn_args]
            else:
                # SIGUSR1 makes the backend print every thread's stack into its log, so a hung run
                # shows where it is stuck (see dump_backend_state).
                backend_cmd = [
                    sys.executable,
                    "-c",
                    "import faulthandler, signal, sys; "
                    "faulthandler.register(signal.SIGUSR1, all_threads=True); "
                    "sys.argv = ['uvicorn', *sys.argv[1:]]; "
                    "import uvicorn.main; uvicorn.main.main()",
                    *uvicorn_args,
                ]
            backend_env = os.environ.copy()
            if not backend_env.get("ENVIRONMENT"):
                backend_env["ENVIRONMENT"] = "development"
            backend_env.setdefault("ALLOW_INSECURE_DEV_AUTH", "true")
            backend_env.setdefault("SEED_DEV_GAMES", "0")
            backend_env.setdefault("ENABLE_MAP_STUDIO", "true")
            backend_env.setdefault("ENABLE_AERO_THEME", "true")
            # Unbuffered, so the log still holds the last requests when the process is killed.
            backend_env["PYTHONUNBUFFERED"] = "1"
            backend_proc = subprocess.Popen(
                backend_cmd,
                cwd=str(BACKEND_DIR),
                env=backend_env,
                stdout=server_log("backend"),
                stderr=subprocess.STDOUT,
            )
            if not wait_for_service(backend_url, "FastAPI Backend"):
                print_colored(f"[FAIL] FastAPI backend failed to start on :{api_port}", Colors.RED)
                return 1
            print_colored("--> FastAPI backend is active.", Colors.GREEN)

        # Check frontend
        frontend_url = base_url
        if not is_service_ready(frontend_url):
            fe_env = os.environ.copy()
            fe_env["VITE_PORT"] = fe_port
            fe_env["VITE_API_TARGET"] = api_url
            # The specs start signed out (or seed their own user), so skip the dev auto sign-in.
            fe_env["VITE_DEV_LOGIN"] = "0"
            if built:
                # A production bundle loads in one round trip instead of Vite compiling each
                # module on first request, which is most of a cold page load on CI.
                print_colored("--> Building the frontend bundle...", Colors.CYAN)
                build = subprocess.run([NPM_CMD, "run", "build"], cwd=str(FRONTEND_DIR), env=fe_env)
                if build.returncode != 0:
                    print_colored("[FAIL] Frontend build failed", Colors.RED)
                    return build.returncode
                fe_cmd = [NPM_CMD, "run", "preview", "--", "--host", fe_host, "--port", fe_port, "--strictPort"]
            else:
                fe_cmd = [NPM_CMD, "run", "dev", "--", "--host", fe_host, "--port", fe_port, "--strictPort"]
            print_colored(f"--> Starting Vite {'preview' if built else 'frontend'} on {base_url}...", Colors.CYAN)
            frontend_proc = subprocess.Popen(
                fe_cmd,
                cwd=str(FRONTEND_DIR),
                env=fe_env,
                stdout=server_log("frontend"),
                stderr=subprocess.STDOUT,
            )
            if not wait_for_service(frontend_url, "Vite Frontend"):
                print_colored(f"[FAIL] Vite frontend failed to start on {frontend_url}", Colors.RED)
                return 1
            print_colored("--> Vite frontend is active.", Colors.GREEN)

        # Determine specs to run
        if scenario_arg == "--all" or scenario_arg == "all":
            spec_args = [sc["spec"] for sc in SCENARIOS]
            target_scenarios = [sc["stem"] for sc in SCENARIOS]
        else:
            clean_name = scenario_arg.lower().strip()
            if clean_name not in SCENARIO_ALIASES:
                print_colored(f"[ERROR] Unknown scenario '{scenario_arg}'.", Colors.RED)
                list_scenarios()
                return 1
            sc = SCENARIO_ALIASES[clean_name]
            spec_args = [sc["spec"]]
            target_scenarios = [sc["stem"]]

        print_colored(f"\n=======================================================", Colors.CYAN)
        print_colored(f"  Executing Playwright E2E Scenario: {scenario_arg}", Colors.CYAN + Colors.BOLD)
        print_colored(f"=======================================================\n", Colors.CYAN)

        cmd = [NPX_CMD, "playwright", "test"] + spec_args
        if headed:
            cmd.append("--headed")
        if workers:
            cmd.append(f"--workers={workers}")
        if shard:
            cmd.append(f"--shard={shard}")

        env = os.environ.copy()
        env["E2E_BASE_URL"] = base_url
        env["E2E_API_URL"] = api_url
        if not screenshots:
            env["E2E_SCREENSHOTS"] = "0"

        ret = subprocess.run(cmd, cwd=str(FRONTEND_DIR), env=env)
        if ret.returncode != 0:
            dump_backend_state(backend_url, f"{base_url.rstrip('/')}/api/features", backend_proc)

        for sc in target_scenarios:
            print_scenario_artifacts(sc)

        if ret.returncode == 0:
            print_colored("\n[PASS] E2E scenario executed successfully!\n", Colors.GREEN + Colors.BOLD)
        else:
            print_colored(f"\n[FAIL] E2E scenario exited with code {ret.returncode}\n", Colors.RED + Colors.BOLD)

        return ret.returncode

    finally:
        for proc, label in ((frontend_proc, "Vite"), (backend_proc, "FastAPI")):
            if proc and proc.poll() is None:
                print(f"Stopping background {label} server...")
                if IS_WINDOWS:
                    subprocess.run(
                        ["taskkill", "/F", "/T", "/PID", str(proc.pid)],
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                    )
                else:
                    proc.terminate()
                    try:
                        proc.wait(timeout=5)
                    except subprocess.TimeoutExpired:
                        proc.kill()


def main():
    # Windows consoles and pipes default to cp1252, which cannot encode some
    # characters in scenario descriptions; replace them instead of crashing.
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(errors="replace")

    parser = argparse.ArgumentParser(description="Traitorous LLM-Driven E2E Interactive Test Runner")
    subparsers = parser.add_subparsers(dest="command")

    # List command
    subparsers.add_parser("list", help="List all available interactive test scenarios")

    # Run command
    run_parser = subparsers.add_parser("run", help="Run an interactive E2E scenario")
    run_parser.add_argument("scenario", nargs="?", default="movement", help="Scenario name (or 'all' / '--all')")
    run_parser.add_argument("--headed", action="store_true", help="Launch real visible browser")
    run_parser.add_argument("--all", action="store_true", help="Run all available scenarios")
    run_parser.add_argument("--base-url", default=None, help="Base URL of the frontend")
    run_parser.add_argument("--api-url", default="http://localhost:8000", help="Base URL of the FastAPI backend")
    run_parser.add_argument(
        "--built",
        action="store_true",
        help="Test a production build served by `vite preview` (default port 4173) instead of the dev server",
    )
    run_parser.add_argument("--workers", help="Playwright workers (spec files run in parallel; default from config)")
    run_parser.add_argument("--shard", help="Run one shard of the suite, e.g. 1/3")
    run_parser.add_argument(
        "--no-screenshots",
        action="store_true",
        help="Skip the step screenshots (Playwright still captures a screenshot and trace on failure)",
    )

    args = parser.parse_args()

    if args.command == "list" or not args.command:
        list_scenarios()
        return 0

    if args.command == "run":
        target = "all" if args.all else args.scenario
        base_url = args.base_url or ("http://localhost:4173" if args.built else "http://localhost:5173")
        return run_scenario(
            target,
            headed=args.headed,
            base_url=base_url,
            api_url=args.api_url,
            built=args.built,
            workers=args.workers,
            shard=args.shard,
            screenshots=not args.no_screenshots,
        )

    return 0


if __name__ == "__main__":
    sys.exit(main())
