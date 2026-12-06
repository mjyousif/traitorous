#!/usr/bin/env python3
"""Expose the project skills in `.agents/skills/` to Claude Code.

`.agents/skills/` is the only copy of the project skills. Claude Code looks for
project skills in `.claude/skills/`, so this script makes that path a link to
`.agents/skills/`:

- Windows: a directory junction (`mklink /J`), which needs no admin rights or
  Developer Mode, unlike a symlink.
- macOS / Linux: a relative symlink (`../.agents/skills`).

The link is ignored by git, so nothing about it is committed and Windows
checkouts never meet a git symlink. It is safe to run any number of times. The
`SessionStart` hook in `.claude/settings.json` and the dev launchers run it.

If `.claude/skills/` is already a real folder, it is left alone with a warning,
since it may hold someone's own skills.
"""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent


def _is_link(path: Path) -> bool:
    """True for a symlink or a Windows junction."""
    try:
        os.readlink(path)
    except (OSError, ValueError):
        return False
    return True


def _same_place(a: Path, b: Path) -> bool:
    return os.path.normcase(os.path.realpath(a)) == os.path.normcase(os.path.realpath(b))


def _remove_link(path: Path) -> None:
    # A junction is removed like an empty folder; this never touches its target.
    if os.name == "nt":
        os.rmdir(path)
    else:
        os.unlink(path)


def _make_link(link: Path, target: Path) -> None:
    link.parent.mkdir(parents=True, exist_ok=True)
    if os.name == "nt":
        subprocess.run(
            ["cmd", "/c", "mklink", "/J", str(link), str(target)],
            check=True,
            capture_output=True,
        )
    else:
        os.symlink(os.path.relpath(target, link.parent), link, target_is_directory=True)


def link_skills(root: Path = ROOT_DIR) -> str:
    """Point `<root>/.claude/skills` at `<root>/.agents/skills`.

    Returns "linked", "relinked", "ok", "kept-folder" or "no-skills".
    """
    target = root / ".agents" / "skills"
    link = root / ".claude" / "skills"
    if not target.is_dir():
        return "no-skills"
    if _is_link(link):
        if _same_place(link, target):
            return "ok"
        _remove_link(link)
        _make_link(link, target)
        return "relinked"
    if link.exists():
        return "kept-folder"
    _make_link(link, target)
    return "linked"


def main() -> int:
    try:
        result = link_skills()
    except (OSError, subprocess.CalledProcessError) as exc:
        print(
            f"link_skills: could not link .claude/skills to .agents/skills: {exc}", file=sys.stderr
        )
        return 0  # Never block a session or a launcher over this.
    if result in ("linked", "relinked"):
        print(
            "Linked .claude/skills to .agents/skills. Sessions started from now on load the project skills."
        )
    elif result == "kept-folder":
        print(
            "link_skills: .claude/skills is a real folder, so it was left alone. "
            "Move anything you need out of it and delete it to load the skills in .agents/skills.",
            file=sys.stderr,
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
