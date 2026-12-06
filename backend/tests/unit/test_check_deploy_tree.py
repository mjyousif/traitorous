"""Tests for scripts/check_deploy_tree.py, the deploy scripts' clean-and-pushed source check."""

import importlib.util
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[3]
SCRIPT = ROOT / "scripts" / "check_deploy_tree.py"
_spec = importlib.util.spec_from_file_location("check_deploy_tree", SCRIPT)
check_deploy_tree = importlib.util.module_from_spec(_spec)
sys.modules["check_deploy_tree"] = check_deploy_tree  # dataclasses look their module up here
_spec.loader.exec_module(check_deploy_tree)

pytestmark = pytest.mark.skipif(shutil.which("git") is None, reason="git is not installed")


def run_git(cwd: Path, *args: str) -> str:
    return subprocess.run(  # noqa: S603 - git from PATH on a temp repo
        ["git", *args],  # noqa: S607
        cwd=cwd,
        check=True,
        capture_output=True,
        text=True,
    ).stdout.strip()


@pytest.fixture
def repo(tmp_path: Path) -> Path:
    """A clone with one commit pushed to its bare 'origin'."""
    remote = tmp_path / "remote.git"
    run_git(tmp_path, "init", "--bare", "-b", "main", str(remote))
    work = tmp_path / "work"
    run_git(tmp_path, "clone", "-q", str(remote), str(work))
    for key, value in (
        ("user.name", "Test"),
        ("user.email", "test@example.invalid"),
        ("commit.gpgsign", "false"),
    ):
        run_git(work, "config", key, value)
    (work / ".gitignore").write_text("ignored.txt\n")
    (work / "app.py").write_text("print('hello')\n")
    run_git(work, "add", ".")
    run_git(work, "commit", "-q", "-m", "first")
    run_git(work, "push", "-q", "origin", "HEAD:main")
    return work


def sha(repo: Path) -> str:
    return run_git(repo, "rev-parse", "--short", "HEAD")


def run_main(repo: Path, capsys, *extra: str) -> tuple[int, str, str]:
    code = check_deploy_tree.main(["--repo", str(repo), *extra])
    out, err = capsys.readouterr()
    return code, out.strip(), err


def test_clean_pushed_tree_deploys_with_its_commit(repo, capsys):
    code, out, err = run_main(repo, capsys)
    assert code == 0
    assert out == sha(repo)
    assert "[OK]" in err


def test_ignored_files_do_not_count(repo, capsys):
    (repo / "ignored.txt").write_text("local only\n")
    code, out, _ = run_main(repo, capsys)
    assert code == 0
    assert out == sha(repo)


@pytest.mark.parametrize("change", ["modified", "staged", "untracked"])
def test_dirty_tree_is_refused(repo, capsys, change):
    if change == "modified":
        (repo / "app.py").write_text("print('changed')\n")
    elif change == "staged":
        (repo / "new.py").write_text("x = 1\n")
        run_git(repo, "add", "new.py")
    else:
        (repo / "scratch.py").write_text("x = 1\n")
    code, out, err = run_main(repo, capsys)
    assert code == 1
    assert out == ""
    assert "uncommitted changes" in err
    assert "Refusing to deploy" in err


def test_unpushed_commit_is_refused(repo, capsys):
    (repo / "app.py").write_text("print('local')\n")
    run_git(repo, "commit", "-q", "-am", "local only")
    code, out, err = run_main(repo, capsys)
    assert code == 1
    assert out == ""
    assert "not on any branch of 'origin'" in err


def test_commit_pushed_to_another_branch_is_accepted(repo, capsys):
    (repo / "app.py").write_text("print('feature')\n")
    run_git(repo, "commit", "-q", "-am", "feature")
    run_git(repo, "push", "-q", "origin", "HEAD:feature")
    code, out, _ = run_main(repo, capsys)
    assert code == 0
    assert out == sha(repo)


def test_stale_remote_ref_is_refreshed_before_checking(repo, capsys, tmp_path):
    """A branch force-pushed away on the remote no longer vouches for the commit."""
    (repo / "app.py").write_text("print('gone soon')\n")
    run_git(repo, "commit", "-q", "-am", "pushed then rewritten")
    run_git(repo, "push", "-q", "origin", "HEAD:feature")
    run_git(tmp_path / "remote.git", "branch", "-D", "feature")
    code, _, err = run_main(repo, capsys)
    assert code == 1
    assert "not on any branch" in err


def test_allow_dirty_deploys_with_a_dirty_stamp_and_a_warning(repo, capsys):
    (repo / "app.py").write_text("print('hotfix')\n")
    code, out, err = run_main(repo, capsys, "--allow-dirty")
    assert code == 0
    assert out == f"{sha(repo)}-dirty"
    assert "WARNING" in err
    assert "NOT public" in err


def test_allow_dirty_stamps_an_unpushed_commit_dirty(repo, capsys):
    (repo / "app.py").write_text("print('local')\n")
    run_git(repo, "commit", "-q", "-am", "local only")
    code, out, _ = run_main(repo, capsys, "--allow-dirty")
    assert code == 0
    assert out == f"{sha(repo)}-dirty"


def test_outside_a_git_repo_is_refused(tmp_path, capsys):
    plain = tmp_path / "plain"
    plain.mkdir()
    code, out, err = run_main(plain, capsys, "--no-fetch")
    assert code == 1
    assert out == ""
    assert "cannot check the git tree" in err


@pytest.mark.parametrize("script", ["deploy.sh", "deploy.ps1"])
def test_deploy_scripts_stamp_the_build_from_the_check(script):
    """The badge must name the commit the guard checked, never a bare `git rev-parse`."""
    text = (ROOT / "scripts" / script).read_text(encoding="utf-8")
    assert "check_deploy_tree.py" in text
    assert "rev-parse" not in text
    assert "_SHORT_SHA=" in text
