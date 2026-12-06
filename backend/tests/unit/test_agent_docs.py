"""Keep the shared agent docs consistent.

AGENTS.md is the source of truth and lists every project skill in its
"Project Skills" table. CLAUDE.md only imports AGENTS.md. Claude Code reads
the skills through a git-ignored `.claude/skills` link that
scripts/link_skills.py makes. These checks fail when any of that drifts.
"""

import importlib.util
import json
import re
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]
SKILLS_DIR = REPO_ROOT / ".agents" / "skills"
AGENTS_MD = REPO_ROOT / "AGENTS.md"
CLAUDE_MD = REPO_ROOT / "CLAUDE.md"


def _skill_names() -> set[str]:
    return {p.parent.name for p in SKILLS_DIR.glob("*/SKILL.md")}


def _listed_skills() -> set[str]:
    """Every backticked name in the first cell of the skills table rows."""
    text = AGENTS_MD.read_text(encoding="utf-8")
    section = text.split("Project Skills", 1)[1]
    names: set[str] = set()
    for line in section.splitlines():
        if line.startswith("|") and not line.startswith("| :") and "Skill" not in line:
            first_cell = line.split("|")[1]
            names.update(re.findall(r"`([^`]+)`", first_cell))
        elif names and not line.startswith("|"):
            break
    return names


def test_claude_md_imports_agents_md() -> None:
    text = CLAUDE_MD.read_text(encoding="utf-8")
    found = re.search(r"^@AGENTS\.md\s*$", text, re.MULTILINE)
    msg = "CLAUDE.md must contain a line `@AGENTS.md` so Claude Code loads the rules."
    assert found, msg


def test_agents_md_lists_every_skill() -> None:
    listed = _listed_skills()
    skills = _skill_names()
    missing = sorted(skills - listed)
    stale = sorted(listed - skills)
    missing_msg = f"Add a row to the skills table in AGENTS.md for: {', '.join(missing)}"
    stale_msg = f"AGENTS.md lists skills missing from .agents/skills/: {', '.join(stale)}"
    assert not missing, missing_msg
    assert not stale, stale_msg


# --- .claude/skills link (scripts/link_skills.py) -----------------------------

LINK_SCRIPT = REPO_ROOT / "scripts" / "link_skills.py"


def _load_link_skills():
    spec = importlib.util.spec_from_file_location("link_skills", LINK_SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _fake_repo(root: Path) -> Path:
    skill = root / ".agents" / "skills" / "demo"
    skill.mkdir(parents=True)
    (skill / "SKILL.md").write_text("---\nname: demo\n---\n", encoding="utf-8")
    return root


def test_link_skills_links_claude_skills_to_agents_skills(tmp_path: Path) -> None:
    link_skills = _load_link_skills().link_skills
    root = _fake_repo(tmp_path)

    assert link_skills(root) == "linked"
    assert (root / ".claude" / "skills" / "demo" / "SKILL.md").is_file()
    assert link_skills(root) == "ok"


def test_link_skills_repoints_a_link_to_another_folder(tmp_path: Path) -> None:
    module = _load_link_skills()
    root = _fake_repo(tmp_path / "repo")
    elsewhere = tmp_path / "elsewhere"
    elsewhere.mkdir()
    module._make_link(root / ".claude" / "skills", elsewhere)

    assert module.link_skills(root) == "relinked"
    assert (root / ".claude" / "skills" / "demo" / "SKILL.md").is_file()
    assert elsewhere.is_dir()


def test_link_skills_leaves_a_real_folder_alone(tmp_path: Path) -> None:
    link_skills = _load_link_skills().link_skills
    root = _fake_repo(tmp_path)
    own = root / ".claude" / "skills" / "mine"
    own.mkdir(parents=True)

    assert link_skills(root) == "kept-folder"
    assert own.is_dir()
    assert not (root / ".claude" / "skills" / "demo").exists()


def test_session_start_hook_runs_link_skills() -> None:
    settings = json.loads((REPO_ROOT / ".claude" / "settings.json").read_text(encoding="utf-8"))
    commands = [
        hook["command"] for entry in settings["hooks"]["SessionStart"] for hook in entry["hooks"]
    ]
    assert any("scripts/link_skills.py" in command for command in commands)


def test_claude_skills_link_is_gitignored() -> None:
    lines = (REPO_ROOT / ".gitignore").read_text(encoding="utf-8").splitlines()
    # A directory-only pattern (trailing slash) never matches a symlink.
    assert ".claude/skills" in lines
