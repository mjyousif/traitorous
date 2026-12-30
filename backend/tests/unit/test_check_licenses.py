"""Tests for scripts/check_licenses.py, the CI check on shipped dependency licenses."""

import importlib.util
import json
import sys
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[3] / "scripts" / "check_licenses.py"
_spec = importlib.util.spec_from_file_location("check_licenses", SCRIPT)
check_licenses = importlib.util.module_from_spec(_spec)
sys.modules["check_licenses"] = check_licenses  # dataclasses look their module up here
_spec.loader.exec_module(check_licenses)

ALLOWED = set(check_licenses.load_policy()["allowed"])


@pytest.mark.parametrize(
    "expression",
    [
        "MIT",
        "Apache-2.0 OR BSD-3-Clause",
        "BSD-3-Clause AND TCL",
        "MPL-2.0 AND MIT",
        "(MIT OR SSPL-1.0) AND ISC",
        "GPL-3.0+",
        "GPL-3.0-only",
        "LGPL-2.1-or-later",
        "Apache-2.0 WITH LLVM-exception",
        "MIT OR Apache-2.0",
    ],
)
def test_allowed_expressions(expression):
    assert check_licenses.license_allowed(expression, ALLOWED)


@pytest.mark.parametrize(
    "expression",
    [
        None,
        "",
        "UNLICENSED",
        "SSPL-1.0",
        "BUSL-1.1",
        "CC-BY-NC-4.0",
        "Commons-Clause",
        "GPL-2.0-only",
        "AGPL-3.0",
        "AGPL-3.0-only",
        "AGPL-3.0-or-later",
        "GPL-3.0-only AND AGPL-3.0-or-later",
        "MIT AND SSPL-1.0",
        "SEE LICENSE IN LICENSE.txt",
        "BSD",
        "MIT AND",
        "(MIT",
        "Permission is hereby granted, free of charge, to any person obtaining a copy",
    ],
)
def test_disallowed_or_unknown_expressions(expression):
    assert not check_licenses.license_allowed(expression, ALLOWED)


def _lockfile(tmp_path, packages):
    lock = tmp_path / "package-lock.json"
    lock.write_text(json.dumps({"lockfileVersion": 3, "packages": {"": {}, **packages}}))
    return lock


def test_npm_check_skips_dev_packages_and_fails_on_a_bad_runtime_one(tmp_path, monkeypatch, capsys):
    lock = _lockfile(
        tmp_path,
        {
            "node_modules/react": {"version": "19.0.0", "license": "MIT"},
            "node_modules/dev-tool": {"version": "1.0.0", "license": "SSPL-1.0", "dev": True},
            "node_modules/opt-dev": {
                "version": "1.0.0",
                "license": "BUSL-1.1",
                "devOptional": True,
            },
            "node_modules/closed": {"version": "2.0.0", "license": "UNLICENSED"},
            "node_modules/old-style": {"version": "0.1.0", "license": {"type": "MIT"}},
        },
    )
    monkeypatch.setattr(check_licenses, "NPM_LOCK_PATH", lock)

    assert check_licenses.run_check(skip_python=True, skip_npm=False) == 1
    err = capsys.readouterr().err
    assert "closed 2.0.0: UNLICENSED" in err
    assert "old-style 0.1.0: UNKNOWN" in err
    assert "dev-tool" not in err
    assert "opt-dev" not in err


def test_npm_override_replaces_the_lockfile_license(tmp_path):
    lock = _lockfile(
        tmp_path, {"node_modules/old-style": {"version": "0.1.0", "license": {"type": "MIT"}}}
    )
    overrides = {"old-style": {"license": "MIT", "reason": "test"}}

    [package] = check_licenses.npm_packages(lock, overrides)

    assert (package.license, package.source) == ("MIT", "override")


def test_current_frontend_lockfile_passes():
    packages = check_licenses.npm_packages(check_licenses.NPM_LOCK_PATH, {})
    assert packages
    assert [
        p.name for p in packages if not check_licenses.license_allowed(p.license, ALLOWED)
    ] == []


def test_go_check_covers_every_module_and_fails_on_one_nobody_looked_up(tmp_path):
    go_mod = tmp_path / "go.mod"
    go_mod.write_text(
        "module example.com/app\n\ngo 1.25\n\n"
        "require example.com/one v1.0.0 // a note\n\n"
        "require (\n\texample.com/two v2.0.0\n\texample.com/three v0.3.0 // indirect\n)\n\n"
        "replace example.com/one => ../one\n"
    )
    overrides = {"example.com/two": {"license": "MIT", "reason": "test"}}

    packages = check_licenses.go_packages(go_mod, overrides)

    assert [(p.name, p.version, p.license) for p in packages] == [
        ("example.com/one", "v1.0.0", None),
        ("example.com/three", "v0.3.0", None),
        ("example.com/two", "v2.0.0", "MIT"),
    ]


def test_current_go_modules_pass():
    overrides = check_licenses.load_policy()["overrides"]["go"]
    packages = check_licenses.go_packages(check_licenses.GO_MOD_PATH, overrides)
    assert "github.com/zond/godip" in {p.name for p in packages}
    assert {p.name for p in packages} == set(overrides)
    assert all(check_licenses.license_allowed(p.license, ALLOWED) for p in packages)


class _FakeDist:
    def __init__(self, **fields):
        self.metadata = _FakeMeta(fields)


class _FakeMeta:
    def __init__(self, fields):
        self._fields = fields

    def get(self, key, default=None):
        return self._fields.get(key, default)

    def get_all(self, key):
        return self._fields.get(key)


def test_python_license_prefers_expression_then_short_field_then_classifiers():
    assert check_licenses.python_license(_FakeDist(**{"License-Expression": "MIT"})) == (
        "MIT",
        "License-Expression",
    )
    assert check_licenses.python_license(_FakeDist(License="Apache-2.0")) == (
        "Apache-2.0",
        "License",
    )
    agpl = "License :: OSI Approved :: GNU Affero General Public License v3 or later (AGPLv3+)"
    assert check_licenses.python_license(_FakeDist(Classifier=[agpl])) == (
        "AGPL-3.0-or-later",
        "classifiers",
    )


def test_python_license_is_unknown_for_free_text_or_an_unversioned_classifier():
    long_text = "Copyright (c) someone\n\nPermission is hereby granted..."
    bsd = "License :: OSI Approved :: BSD License"
    assert check_licenses.python_license(_FakeDist(License=long_text)) == (None, "unknown")
    assert check_licenses.python_license(_FakeDist(Classifier=[bsd])) == (None, "unknown")


def test_every_override_names_an_allowed_license_and_a_reason():
    for stack in check_licenses.load_policy()["overrides"].values():
        for name, entry in stack.items():
            assert entry.get("reason"), name
            assert check_licenses.license_allowed(entry["license"], ALLOWED), name
