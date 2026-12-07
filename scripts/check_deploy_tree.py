#!/usr/bin/env python3
"""Refuse to deploy a tree whose source is not public, and print the build's version stamp.

AGPL-3.0 section 13 asks that people using the hosted site can get the source of the exact
version running. The lobby's version badge links to
``github.com/mjyousif/traitorous/commit/<stamp>``, so a deploy must come from a commit that is
on GitHub and from a working tree with nothing on top of it. ``scripts/deploy.sh`` and
``scripts/deploy.ps1`` run this before they build and pass what it prints to Cloud Build as
``_SHORT_SHA`` (the image's ``VITE_GIT_COMMIT``), so the badge names the commit checked here.

It refuses (exit 1) when:

* the working tree has staged, unstaged or untracked (not ignored) changes, since
  ``gcloud builds submit`` uploads those but they are not in the commit; or
* ``HEAD`` is not contained in any branch on the remote (after a fetch), so the link would 404.

``--allow-dirty`` deploys anyway, for emergencies only. It logs a loud warning and stamps the
build ``<sha>-dirty`` so the badge never claims a clean public commit.

Usage: ``python scripts/check_deploy_tree.py [--allow-dirty] [--remote origin] [--no-fetch]``.
The stamp goes to stdout; every message goes to stderr.
"""

from __future__ import annotations

import argparse
import subprocess
import sys
from dataclasses import dataclass, field
from pathlib import Path

DIRTY_SUFFIX = "-dirty"


class GitError(RuntimeError):
    """A git command failed, so the tree's state cannot be checked."""


def git(repo: Path, *args: str) -> str:
    result = subprocess.run(  # noqa: S603 - git from PATH, arguments fixed by this script
        ["git", *args],  # noqa: S607
        cwd=repo,
        capture_output=True,
        text=True,
        check=False,
    )
    if result.returncode != 0:
        raise GitError(f"git {' '.join(args)} failed: {result.stderr.strip()}")
    return result.stdout


@dataclass
class TreeCheck:
    """What the guard found: the commit, and every reason the tree cannot be deployed as is."""

    short_sha: str
    problems: list[str] = field(default_factory=list)

    @property
    def clean(self) -> bool:
        return not self.problems


def check_tree(repo: Path, remote: str = "origin", fetch: bool = True) -> TreeCheck:
    """Check that ``repo``'s working tree is clean and its ``HEAD`` is on ``remote``."""
    short_sha = git(repo, "rev-parse", "--short", "HEAD").strip()
    check = TreeCheck(short_sha=short_sha)

    status = git(repo, "status", "--porcelain").splitlines()
    if status:
        shown = "\n".join(f"      {line}" for line in status[:20])
        more = f"\n      ... and {len(status) - 20} more" if len(status) > 20 else ""
        check.problems.append(
            "The working tree has uncommitted changes. They would be deployed but are not in "
            f"commit {short_sha}, so the source link would not show the code running:\n"
            f"{shown}{more}"
        )

    if fetch:
        # Remote-tracking refs can be stale, or name a branch that was force-pushed away.
        git(repo, "fetch", "--quiet", "--prune", remote)
    branches = [
        line.strip()
        for line in git(repo, "branch", "-r", "--contains", "HEAD").splitlines()
        if line.strip().startswith(f"{remote}/")
    ]
    if not branches:
        check.problems.append(
            f"Commit {short_sha} is not on any branch of '{remote}'. Push it first "
            f"(git push {remote} HEAD), or the source link would 404."
        )
    return check


def version_stamp(check: TreeCheck) -> str:
    return check.short_sha if check.clean else f"{check.short_sha}{DIRTY_SUFFIX}"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "--allow-dirty",
        action="store_true",
        help="Emergency override: deploy anyway and stamp the build '<sha>-dirty'.",
    )
    parser.add_argument("--remote", default="origin", help="Remote the commit must be on.")
    parser.add_argument(
        "--no-fetch", action="store_true", help="Do not fetch the remote before checking."
    )
    parser.add_argument("--repo", type=Path, default=Path(__file__).resolve().parents[1])
    args = parser.parse_args(argv)

    try:
        check = check_tree(args.repo, remote=args.remote, fetch=not args.no_fetch)
    except GitError as exc:
        if not args.allow_dirty:
            print(f"[!] Refusing to deploy: cannot check the git tree. {exc}", file=sys.stderr)
            return 1
        print(f"[!] WARNING: cannot check the git tree ({exc}).", file=sys.stderr)
        print(f"dev{DIRTY_SUFFIX}")
        return 0

    if check.clean:
        print(
            f"[OK] Deploying commit {check.short_sha}: clean tree, on '{args.remote}'.",
            file=sys.stderr,
        )
        print(version_stamp(check))
        return 0

    for problem in check.problems:
        print(f"[!] {problem}", file=sys.stderr)
    if not args.allow_dirty:
        print(
            "[!] Refusing to deploy. Commit and push, then run the deploy again. In an emergency "
            "only, pass --allow-dirty (deploy.ps1: -AllowDirty).",
            file=sys.stderr,
        )
        return 1

    stamp = version_stamp(check)
    banner = "!" * 72
    print(
        f"{banner}\n"
        f"  WARNING: --allow-dirty given. Deploying a build whose source is NOT public.\n"
        f"  It is stamped '{stamp}'. Push the changes and redeploy from a clean tree\n"
        f"  as soon as possible: AGPL-3.0 section 13 requires the running source to be\n"
        f"  available to users.\n"
        f"{banner}",
        file=sys.stderr,
    )
    print(stamp)
    return 0


if __name__ == "__main__":
    sys.exit(main())
