"""Keep CLAUDE.md in step with the shared agent docs.

Claude Code reads CLAUDE.md, not AGENTS.md or .agents/skills/, so CLAUDE.md
imports AGENTS.md and lists every project skill. These checks fail when it drifts.
"""

import re
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]
SKILLS_DIR = REPO_ROOT / ".agents" / "skills"
CLAUDE_MD = REPO_ROOT / "CLAUDE.md"


def _skill_names() -> set[str]:
    return {p.parent.name for p in SKILLS_DIR.glob("*/SKILL.md")}


def test_claude_md_imports_agents_md() -> None:
    text = CLAUDE_MD.read_text(encoding="utf-8")
    found = re.search(r"^@AGENTS\.md\s*$", text, re.MULTILINE)
    msg = "CLAUDE.md must contain a line `@AGENTS.md` so Claude Code loads the rules."
    assert found, msg


def test_claude_md_lists_every_skill() -> None:
    text = CLAUDE_MD.read_text(encoding="utf-8")
    listed = set(re.findall(r"^\| `([^`]+)` \|", text, re.MULTILINE))
    skills = _skill_names()
    missing = sorted(skills - listed)
    stale = sorted(listed - skills)
    missing_msg = f"Add a row to the skills table in CLAUDE.md for: {', '.join(missing)}"
    stale_msg = f"CLAUDE.md lists skills missing from .agents/skills/: {', '.join(stale)}"
    assert not missing, missing_msg
    assert not stale, stale_msg
