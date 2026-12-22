"""The security review runs only for the paths its workflow lists.

A folder that is renamed or moved would drop out of the review without anyone
noticing, so every listed path must still match something in the repo.
"""

import re
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]
WORKFLOW = REPO_ROOT / ".github" / "workflows" / "security-review.yml"


def _listed_paths() -> list[str]:
    text = WORKFLOW.read_text(encoding="utf-8")
    block = text.split("    paths:\n", 1)[1].split("\n\n", 1)[0]
    return re.findall(r'^\s+- "([^"]+)"$', block, re.M)


def test_every_reviewed_path_still_exists() -> None:
    paths = _listed_paths()
    assert paths, "No paths found in security-review.yml"
    stale = [p for p in paths if not any(REPO_ROOT.glob(p))]
    assert not stale, f"security-review.yml lists paths that match nothing: {stale}"


def test_workflow_points_at_the_skill() -> None:
    skill = ".agents/skills/security-audit/SKILL.md"
    assert skill in WORKFLOW.read_text(encoding="utf-8")
    assert (REPO_ROOT / skill).is_file()
