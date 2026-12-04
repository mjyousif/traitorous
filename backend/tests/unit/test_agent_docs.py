"""Keep the shared agent docs consistent.

AGENTS.md is the source of truth and lists every project skill in its
"Project Skills" table. CLAUDE.md only imports AGENTS.md. These checks fail
when either drifts.
"""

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
