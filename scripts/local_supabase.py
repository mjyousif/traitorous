#!/usr/bin/env python3
"""Local Supabase Docker stack helper for Full Offline Local development.

Supports starting/stopping local Supabase containers via the Supabase CLI,
verifying Docker availability, applying migrations cleanly, seeding bundled Map Packs,
and ensuring a ready-to-sign-in local developer account.
"""

from __future__ import annotations

import argparse
import json
import os
import platform
import shutil
import subprocess
import sys
from pathlib import Path

import httpx

ROOT_DIR = Path(__file__).resolve().parent.parent
IS_WINDOWS = platform.system() == "Windows"
VENV_PYTHON = (
    ROOT_DIR
    / ".venv"
    / ("Scripts" if IS_WINDOWS else "bin")
    / ("python.exe" if IS_WINDOWS else "python")
)

DEFAULT_DEV_EMAIL = "dev@traitorous.local"
DEFAULT_DEV_PASSWORD = os.environ.get("LOCAL_DEV_USER_PASSWORD") or "traitorous1901"  # noqa: S105
DEFAULT_DEV_DISPLAY_NAME = "Archduke Dev"
_EXCLUDED_CONTAINERS = "edge-runtime,logflare,vector,imgproxy,supavisor"


def resolve_supabase_cmd() -> list[str]:
    """Return the Supabase CLI command (`supabase` or `npx --yes supabase`)."""
    direct = shutil.which("supabase")
    if direct:
        return [direct]
    npx_name = "npx.cmd" if IS_WINDOWS else "npx"
    npx_path = shutil.which(npx_name) or shutil.which("npx")
    if npx_path:
        return [npx_path, "--yes", "supabase"]
    raise RuntimeError(
        "Neither `supabase` nor `npx` was found on PATH. Install Node.js (>=18) or the Supabase CLI."
    )


def resolve_python_exe(root_dir: Path = ROOT_DIR) -> str:
    """Return the project venv Python executable if present, else sys.executable."""
    candidate = (
        root_dir
        / ".venv"
        / ("Scripts" if IS_WINDOWS else "bin")
        / ("python.exe" if IS_WINDOWS else "python")
    )
    if candidate.is_file():
        return str(candidate)
    return sys.executable


def check_docker_available() -> None:
    """Fail fast with a clear message if Docker is not installed or daemon is stopped."""
    docker = shutil.which("docker")
    if not docker:
        raise RuntimeError(
            "Docker was not found on PATH. Install Docker Desktop (or Docker Engine) "
            "to use Full Local mode (--full), or run Quick Local without --full."
        )
    res = subprocess.run(  # noqa: S603
        [docker, "info", "--format", "{{.ServerVersion}}"],
        capture_output=True,
        text=True,
        timeout=15,
    )
    if res.returncode != 0:
        detail = (res.stderr or res.stdout or "").strip()
        raise RuntimeError(
            "Docker daemon is not reachable. Start Docker Desktop before running Full Local mode "
            f"(--full){f': {detail}' if detail else '.'}"
        )


def _run_cli(cmd: list[str], *, cwd: Path, stream_to_stderr: bool = False) -> str:
    if stream_to_stderr:
        proc = subprocess.run(cmd, cwd=str(cwd), stdout=sys.stderr, stderr=sys.stderr, text=True)  # noqa: S603
        if proc.returncode != 0:
            raise RuntimeError(f"Command failed ({proc.returncode}): {' '.join(cmd)}")
        return ""
    proc = subprocess.run(cmd, cwd=str(cwd), capture_output=True, text=True)  # noqa: S603
    if proc.returncode != 0:
        detail = (proc.stderr or proc.stdout or "").strip()
        raise RuntimeError(
            f"Command failed ({proc.returncode}): {' '.join(cmd)}"
            + (f"\n{detail}" if detail else "")
        )
    return proc.stdout


def parse_status_json(raw: str) -> dict[str, str]:
    """Parse `supabase status -o json` output into canonical lowercase keys."""
    start = raw.find("{")
    end = raw.rfind("}")
    if start == -1 or end == -1 or end <= start:
        raise RuntimeError(f"Unexpected output from `supabase status -o json`: {raw.strip()}")
    payload = json.loads(raw[start : end + 1])

    def pick(*names: str, default: str = "") -> str:
        for name in names:
            val = payload.get(name)
            if isinstance(val, str) and val.strip():
                return val.strip()
        return default

    api_url = pick("API_URL", "api_url")
    service_role_key = pick("SERVICE_ROLE_KEY", "SECRET_KEY", "service_role_key", "secret_key")
    anon_key = pick("ANON_KEY", "PUBLISHABLE_KEY", "anon_key", "publishable_key")
    if not api_url or not service_role_key or not anon_key:
        raise RuntimeError(
            "Local Supabase status is missing required API_URL / keys. "
            f"Keys seen: {sorted(payload.keys())}"
        )
    return {
        "api_url": api_url.rstrip("/"),
        "service_role_key": service_role_key,
        "anon_key": anon_key,
        "jwt_secret": pick("JWT_SECRET", "jwt_secret"),
        "studio_url": pick("STUDIO_URL", "studio_url", default="http://127.0.0.1:54323"),
        "mailpit_url": pick(
            "MAILPIT_URL",
            "INBUCKET_URL",
            "mailpit_url",
            "inbucket_url",
            default="http://127.0.0.1:54324",
        ),
        "db_url": pick("DB_URL", "db_url"),
    }


def get_supabase_status(root_dir: Path = ROOT_DIR) -> dict[str, str]:
    """Return running local Supabase service URLs and keys."""
    supa_cmd = resolve_supabase_cmd()
    out = _run_cli([*supa_cmd, "status", "-o", "json"], cwd=root_dir)
    return parse_status_json(out)


def start_local_supabase(
    root_dir: Path = ROOT_DIR,
    *,
    reset_db: bool = False,
    json_stdout: bool = False,
) -> dict[str, str]:
    """Ensure local Supabase containers are running, optionally reset DB, and return status."""
    check_docker_available()
    supa_cmd = resolve_supabase_cmd()
    log_stream = sys.stderr if json_stdout else sys.stdout

    print(
        "--> Starting local Supabase stack (Postgres 15, PostgREST, Auth, Storage, Studio)...",
        file=log_stream,
    )
    _run_cli(
        [*supa_cmd, "start", "--exclude", _EXCLUDED_CONTAINERS],
        cwd=root_dir,
        stream_to_stderr=json_stdout,
    )
    if reset_db:
        print("--> Resetting local Supabase DB and replaying all migrations...", file=log_stream)
        _run_cli(
            [*supa_cmd, "db", "reset", "--yes"],
            cwd=root_dir,
            stream_to_stderr=json_stdout,
        )
    return get_supabase_status(root_dir)


def stop_local_supabase(root_dir: Path = ROOT_DIR) -> None:
    """Stop local Supabase containers cleanly."""
    check_docker_available()
    supa_cmd = resolve_supabase_cmd()
    print("--> Stopping local Supabase containers...")
    _run_cli([*supa_cmd, "stop"], cwd=root_dir)


def seed_bundled_maps(
    root_dir: Path,
    python_exe: str,
    supa_info: dict[str, str],
    *,
    json_stdout: bool = False,
) -> None:
    """Idempotently seed bundled map packs (`maps/`) into local Supabase DB + Storage."""
    env = os.environ.copy()
    env["SUPABASE_URL"] = supa_info["api_url"]
    env["SUPABASE_SERVICE_ROLE_KEY"] = supa_info["service_role_key"]
    cmd = [python_exe, str(root_dir / "scripts" / "seed_maps.py")]
    if json_stdout:
        proc = subprocess.run(  # noqa: S603
            cmd, cwd=str(root_dir), env=env, stdout=sys.stderr, stderr=sys.stderr, text=True
        )
        if proc.returncode != 0:
            raise RuntimeError(f"seed_maps.py failed with exit code {proc.returncode}")
    else:
        proc = subprocess.run(cmd, cwd=str(root_dir), env=env, text=True)  # noqa: S603
        if proc.returncode != 0:
            raise RuntimeError(f"seed_maps.py failed with exit code {proc.returncode}")


def ensure_dev_user(
    supa_info: dict[str, str],
    *,
    email: str = DEFAULT_DEV_EMAIL,
    password: str = DEFAULT_DEV_PASSWORD,
    display_name: str = DEFAULT_DEV_DISPLAY_NAME,
) -> bool:
    """Ensure the default local GoTrue Auth account exists; returns True if newly created."""
    url = f"{supa_info['api_url']}/auth/v1/admin/users"
    key = supa_info["service_role_key"]
    resp = httpx.post(
        url,
        headers={
            "apikey": key,
            "Authorization": f"Bearer {key}",
            "Content-Type": "application/json",
        },
        json={
            "email": email,
            "password": password,
            "email_confirm": True,
            "user_metadata": {"display_name": display_name},
        },
        timeout=15.0,
    )
    if resp.status_code in (200, 201):
        return True
    if resp.status_code == 422:
        return False
    raise RuntimeError(
        f"Failed to provision local Supabase user '{email}': HTTP {resp.status_code} {resp.text}"
    )


def build_full_local_envs(supa_info: dict[str, str]) -> tuple[dict[str, str], dict[str, str]]:
    """Build (backend_env_overrides, frontend_env_overrides) for Full Offline Local mode."""
    backend_overrides: dict[str, str] = {
        "SUPABASE_URL": supa_info["api_url"],
        "SUPABASE_SERVICE_ROLE_KEY": supa_info["service_role_key"],
        "MAP_STORE_BACKEND": "supabase",
        "ALLOW_INSECURE_DEV_AUTH": "false",
        "ENVIRONMENT": "development",
    }
    if supa_info.get("jwt_secret"):
        backend_overrides["SUPABASE_JWT_SECRET"] = supa_info["jwt_secret"]

    frontend_overrides: dict[str, str] = {
        "VITE_SUPABASE_URL": supa_info["api_url"],
        "VITE_SUPABASE_ANON_KEY": supa_info["anon_key"],
        "VITE_DEV_LOGIN": "0",
    }
    return backend_overrides, frontend_overrides


def bootstrap_full_local(
    root_dir: Path = ROOT_DIR,
    *,
    python_exe: str | None = None,
    reset_db: bool = False,
    json_stdout: bool = False,
) -> dict[str, object]:
    """Start local Supabase, optionally reset DB, seed bundled maps, and ensure dev user."""
    py_exe = python_exe or resolve_python_exe(root_dir)
    supa_info = start_local_supabase(root_dir, reset_db=reset_db, json_stdout=json_stdout)
    log_stream = sys.stderr if json_stdout else sys.stdout
    print("--> Seeding bundled Map Packs into local Supabase + Storage...", file=log_stream)
    seed_bundled_maps(root_dir, py_exe, supa_info, json_stdout=json_stdout)
    created = ensure_dev_user(supa_info)
    status_label = "created" if created else "already present"
    print(f"  [OK] Local Auth user '{DEFAULT_DEV_EMAIL}' ({status_label}).", file=log_stream)
    backend_env, frontend_env = build_full_local_envs(supa_info)
    return {
        "supabase": supa_info,
        "backend_env": backend_env,
        "frontend_env": frontend_env,
        "dev_user": {"email": DEFAULT_DEV_EMAIL, "password": DEFAULT_DEV_PASSWORD},
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Manage the offline local Supabase stack.")
    parser.add_argument("action", choices=["start", "reset", "status", "stop"])
    parser.add_argument("--json", action="store_true", help="Emit machine-readable JSON on stdout.")
    args = parser.parse_args(argv)

    try:
        if args.action == "stop":
            stop_local_supabase(ROOT_DIR)
            if args.json:
                print(json.dumps({"stopped": True}))
            return 0
        if args.action == "status":
            supa_info = get_supabase_status(ROOT_DIR)
            backend_env, frontend_env = build_full_local_envs(supa_info)
            out = {"supabase": supa_info, "backend_env": backend_env, "frontend_env": frontend_env}
            print(json.dumps(out, indent=2) if args.json else json.dumps(supa_info, indent=2))
            return 0
        payload = bootstrap_full_local(
            ROOT_DIR,
            reset_db=(args.action == "reset"),
            json_stdout=args.json,
        )
        if args.json:
            print(json.dumps(payload))
        else:
            info = payload["supabase"]
            if isinstance(info, dict):
                print(f"\nLocal Supabase API:    {info['api_url']}")
                print(f"Local Supabase Studio: {info['studio_url']}")
                print(f"Local Mailpit Inbox:   {info['mailpit_url']}")
        return 0
    except Exception as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
