#!/usr/bin/env python3
"""Check that every shipped dependency carries a license we may ship, and write its notices.

A runtime dependency must be under a license in the allowlist in `scripts/license_policy.json`.
Anything else, and anything whose license cannot be read, fails. AGPL-3.0 is not on it: a hosted
site has to offer its source while any part of it is under that license. Three stacks are checked:

- Python: the runtime packages `uv export --no-dev` lists for `uv.lock`, read from the
  installed environment's metadata (`License-Expression`, then `License`, then classifiers).
  A package for another platform (for example `colorama` on Linux) is not installed and is
  reported as skipped.
- npm: the production packages in `frontend/package-lock.json` (those not marked `dev`), read
  from the lockfile's `license` field. Dev tools are never bundled, so they are not checked.
- Go: the modules in `godip-bridge/go.mod`. A Go module declares no license, so the policy file
  has an override for each, naming the one in its LICENSE file.

Usage:
    python scripts/check_licenses.py check [--skip-python] [--skip-npm]
    python scripts/check_licenses.py notices --out static/third-party-notices/backend.txt

`notices` writes the name, version, license and license files of every installed Python
distribution, so run it in the runtime (`--no-dev`) environment, as the Dockerfile does.
The frontend's notices are written by `frontend/scripts/third-party-notices.mjs` during
`npm run build`, and the bridge's by `go run ./internal/notices` in `godip-bridge/`.
"""

from __future__ import annotations

import argparse
import importlib.metadata as metadata
import json
import re
import shutil
import subprocess
import sys
from dataclasses import dataclass, field
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
POLICY_PATH = Path(__file__).resolve().parent / "license_policy.json"
NPM_LOCK_PATH = REPO_ROOT / "frontend" / "package-lock.json"
GO_MOD_PATH = REPO_ROOT / "godip-bridge" / "go.mod"

# Trove classifiers that name exactly one SPDX license. A classifier missing here (such as
# the unversioned "BSD License") is unknown and needs an override in the policy file.
CLASSIFIER_SPDX = {
    "License :: OSI Approved :: MIT License": "MIT",
    "License :: OSI Approved :: MIT No Attribution License (MIT-0)": "MIT-0",
    "License :: OSI Approved :: Apache Software License": "Apache-2.0",
    "License :: OSI Approved :: ISC License (ISCL)": "ISC",
    "License :: OSI Approved :: Mozilla Public License 2.0 (MPL 2.0)": "MPL-2.0",
    "License :: OSI Approved :: Python Software Foundation License": "PSF-2.0",
    "License :: OSI Approved :: The Unlicense (Unlicense)": "Unlicense",
    "License :: CC0 1.0 Universal (CC0 1.0) Public Domain Dedication": "CC0-1.0",
    "License :: OSI Approved :: GNU Affero General Public License v3": "AGPL-3.0-only",
    "License :: OSI Approved :: GNU Affero General Public License v3 or later (AGPLv3+)": "AGPL-3.0-or-later",
    "License :: OSI Approved :: GNU General Public License v3 (GPLv3)": "GPL-3.0-only",
    "License :: OSI Approved :: GNU General Public License v3 or later (GPLv3+)": "GPL-3.0-or-later",
    "License :: OSI Approved :: GNU Lesser General Public License v3 (LGPLv3)": "LGPL-3.0-only",
    "License :: OSI Approved :: GNU Lesser General Public License v3 or later (LGPLv3+)": "LGPL-3.0-or-later",
}

LICENSE_FILE_RE = re.compile(r"^(licen[cs]e|copying|notice|copyrightnotice)", re.IGNORECASE)
SPDX_TOKEN_RE = re.compile(r"\(|\)|[A-Za-z0-9.+-]+")
# `require (...)` with a module on each line, or `require` and one module.
GO_REQUIRE_RE = re.compile(r"^require\s*(?:\(([^)]*)\)|([^(\n]+))", re.MULTILINE)


@dataclass
class Package:
    stack: str
    name: str
    version: str
    license: str | None
    source: str
    notices: list[tuple[str, str]] = field(default_factory=list)


def load_policy(path: Path = POLICY_PATH) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def normalize_name(name: str) -> str:
    """PEP 503 name, so `PyYAML`, `pyyaml` and `py_yaml` compare equal."""
    return re.sub(r"[-_.]+", "-", name).lower()


# --- SPDX expressions -------------------------------------------------------------------


def _tokens(expression: str) -> list[str] | None:
    tokens = SPDX_TOKEN_RE.findall(expression)
    if "".join(tokens) != re.sub(r"\s+", "", expression):
        return None  # characters an SPDX expression never holds (free text, a URL, ...)
    return tokens


def license_allowed(expression: str | None, allowed: set[str]) -> bool:
    """Whether an SPDX expression is satisfied by the allowlist.

    `A OR B` needs one side allowed, `A AND B` both. `X WITH exception` is judged on `X`,
    since an exception only adds permissions. A trailing `+` reads as `-or-later`. Anything
    that does not parse is not allowed.
    """
    tokens = _tokens(expression or "")
    if not tokens:
        return False
    pos = 0

    def peek() -> str | None:
        return tokens[pos] if pos < len(tokens) else None

    def take() -> str:
        nonlocal pos
        pos += 1
        return tokens[pos - 1]

    def factor() -> bool:
        item = peek()
        if item is None or item.upper() in ("AND", "OR", "WITH", ")"):
            raise ValueError("expected a license")
        take()
        if item == "(":
            value = either()
            if peek() != ")":
                raise ValueError("unclosed parenthesis")
            take()
            return value
        if peek() is not None and peek().upper() == "WITH":
            take()
            take()
        if item.endswith("+"):
            item = item[:-1] + "-or-later"
        return item in allowed

    def both() -> bool:
        value = factor()
        while peek() is not None and peek().upper() == "AND":
            take()
            value = factor() and value
        return value

    def either() -> bool:
        value = both()
        while peek() is not None and peek().upper() == "OR":
            take()
            value = both() or value
        return value

    try:
        value = either()
    except (ValueError, IndexError):
        return False
    return value and pos == len(tokens)


def looks_like_spdx(text: str) -> bool:
    """A short one-line `License` field may be an SPDX expression; a pasted license text is not."""
    return "\n" not in text and len(text) <= 100 and _tokens(text) is not None


# --- Python -----------------------------------------------------------------------------


def runtime_python_names() -> set[str]:
    """Names of the packages `uv.lock` installs without the dev group, on any platform."""
    uv = shutil.which("uv")
    if uv is None:
        sys.exit("uv is not on PATH; it is needed to list the runtime packages in uv.lock.")
    out = subprocess.run(  # noqa: S603 - fixed arguments, uv from PATH
        [uv, "export", "--no-dev", "--frozen", "--no-hashes", "--no-header", "--no-annotate"],
        cwd=REPO_ROOT,
        check=True,
        capture_output=True,
        text=True,
    ).stdout
    names = set()
    for line in out.splitlines():
        line = line.strip()
        if line and not line.startswith(("#", "-")):
            names.add(normalize_name(re.split(r"[=<>!~; \[]", line, maxsplit=1)[0]))
    return names


def python_license(dist: metadata.Distribution) -> tuple[str | None, str]:
    meta = dist.metadata
    expression = meta.get("License-Expression")
    if expression:
        return expression.strip(), "License-Expression"
    text = (meta.get("License") or "").strip()
    if text and looks_like_spdx(text):
        return text, "License"
    mapped = [
        CLASSIFIER_SPDX.get(c)
        for c in meta.get_all("Classifier") or []
        if c.startswith("License ::")
    ]
    if mapped and all(mapped):
        # Several classifiers do not say whether they mean "either" or "all"; require all.
        return " AND ".join(sorted(set(mapped))), "classifiers"
    return None, "unknown"


def python_notice_files(dist: metadata.Distribution) -> list[tuple[str, str]]:
    found = []
    for file in dist.files or []:
        parts = file.parts
        if len(parts) < 2 or not parts[0].endswith(".dist-info"):
            continue
        if LICENSE_FILE_RE.match(parts[-1]) or parts[1] == "licenses":
            try:
                found.append(("/".join(parts[1:]), file.read_text(encoding="utf-8")))
            except (OSError, UnicodeDecodeError):
                continue
    return sorted(found)


def python_packages(names: set[str] | None, overrides: dict, with_notices: bool) -> list[Package]:
    packages: dict[str, Package] = {}
    for dist in metadata.distributions():
        name = dist.metadata["Name"]
        key = normalize_name(name)
        if (names is not None and key not in names) or key in packages:
            continue
        if key in overrides:
            license_id, source = overrides[key]["license"], "override"
        else:
            license_id, source = python_license(dist)
        notices = python_notice_files(dist) if with_notices else []
        packages[key] = Package("python", name, dist.version, license_id, source, notices)
    return sorted(packages.values(), key=lambda p: p.name.lower())


# --- npm --------------------------------------------------------------------------------


def npm_packages(lock_path: Path, overrides: dict) -> list[Package]:
    """Production packages in an npm v2/v3 lockfile, with the license the lockfile records."""
    lock = json.loads(lock_path.read_text(encoding="utf-8"))
    packages = []
    for path, entry in lock.get("packages", {}).items():
        if not path or entry.get("dev") or entry.get("devOptional") or entry.get("link"):
            continue
        name = entry.get("name") or path.rsplit("node_modules/", 1)[-1]
        if name in overrides:
            license_id, source = overrides[name]["license"], "override"
        else:
            raw = entry.get("license")
            license_id = raw if isinstance(raw, str) else None
            source = "package-lock.json" if license_id else "unknown"
        packages.append(Package("npm", name, entry.get("version", "?"), license_id, source))
    return sorted(packages, key=lambda p: p.name)


# --- Go ---------------------------------------------------------------------------------


def go_packages(go_mod: Path, overrides: dict) -> list[Package]:
    """Every module `go.mod` requires, directly or not, with the license the policy file names."""
    text = re.sub(r"//.*", "", go_mod.read_text(encoding="utf-8"))
    required = "\n".join(block or line for block, line in GO_REQUIRE_RE.findall(text))
    packages = []
    for line in filter(str.strip, required.splitlines()):
        name, version = line.split()
        license_id = overrides.get(name, {}).get("license")
        packages.append(
            Package("go", name, version, license_id, "override" if license_id else "unknown")
        )
    return sorted(packages, key=lambda p: p.name)


# --- Commands ---------------------------------------------------------------------------


def run_check(skip_python: bool, skip_npm: bool) -> int:
    policy = load_policy()
    allowed = set(policy["allowed"])
    overrides = policy.get("overrides", {})
    checked: list[Package] = []

    if not skip_python:
        names = runtime_python_names()
        found = python_packages(names, overrides.get("python", {}), with_notices=False)
        if not found:
            sys.exit("No runtime Python packages are installed. Run `uv sync --locked` first.")
        missing = sorted(names - {normalize_name(p.name) for p in found})
        if missing:
            print(f"python: skipped (not installed on this platform): {', '.join(missing)}")
        checked += found
    if not skip_npm:
        checked += npm_packages(NPM_LOCK_PATH, overrides.get("npm", {}))
    checked += go_packages(GO_MOD_PATH, overrides.get("go", {}))

    failures = [p for p in checked if not license_allowed(p.license, allowed)]
    for stack in ("python", "npm", "go"):
        count = sum(1 for p in checked if p.stack == stack)
        if count:
            print(f"{stack}: {count} runtime packages checked")
    if not failures:
        print("All runtime dependency licenses are allowed.")
        return 0
    print("\nDisallowed or unknown licenses:", file=sys.stderr)
    for p in failures:
        print(
            f"  [{p.stack}] {p.name} {p.version}: {p.license or 'UNKNOWN'} (from {p.source})",
            file=sys.stderr,
        )
    print(
        "\nIf the license is fine to ship, add it to `allowed` in scripts/license_policy.json; "
        "if it is unknown or the metadata is wrong, add an override with a reason.",
        file=sys.stderr,
    )
    return 1


def write_notices(out: Path) -> int:
    overrides = load_policy().get("overrides", {}).get("python", {})
    packages = python_packages(None, overrides, with_notices=True)
    lines = [
        "Third-party notices: Python packages in the Traitorous server image",
        "",
        "Traitorous is licensed under the GNU Affero General Public License v3.0; its source",
        "and ATTRIBUTION.md are at https://github.com/mjyousif/traitorous. The packages below",
        "are distributed with it under their own licenses, reproduced here as they require.",
        "",
    ]
    for p in packages:
        lines += ["=" * 78, f"{p.name} {p.version}", f"License: {p.license or 'UNKNOWN'}", "=" * 78]
        for file_name, text in p.notices:
            lines += ["", f"--- {file_name} ---", text.rstrip(), ""]
        if not p.notices:
            lines += ["", "(This package ships no license file.)", ""]
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"Wrote notices for {len(packages)} Python packages to {out}")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    sub = parser.add_subparsers(dest="command")
    check = sub.add_parser("check", help="fail on a runtime dependency with a disallowed license")
    check.add_argument("--skip-python", action="store_true")
    check.add_argument("--skip-npm", action="store_true")
    notices = sub.add_parser("notices", help="write the installed Python packages' notices")
    notices.add_argument("--out", type=Path, required=True)
    args = parser.parse_args(argv)
    if args.command == "notices":
        return write_notices(args.out)
    return run_check(getattr(args, "skip_python", False), getattr(args, "skip_npm", False))


if __name__ == "__main__":
    sys.exit(main())
