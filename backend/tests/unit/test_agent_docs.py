"""Keep the shared agent docs consistent.

AGENTS.md is the source of truth and lists every project skill in its
"Project Skills" table. Claude Code reads the skills through a git-ignored
`.claude/skills` link that scripts/link_skills.py makes. These checks fail
when any of that drifts.
"""

import importlib.util
import json
import re
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]
SKILLS_DIR = REPO_ROOT / ".agents" / "skills"
AGENTS_MD = REPO_ROOT / "AGENTS.md"

# Keep root AGENTS.md comfortably inside every agent harness's prompt cap
# (Antigravity truncates rule files at 24 KB; Codex caps project docs at 32 KiB;
# Claude Code recommends <= 200 lines).
MAX_AGENTS_MD_BYTES = 12_000
MAX_AGENTS_MD_LINES = 180
MAX_AGENTS_MD_LINE_BYTES = 600

# Protective bounds for on-demand skills; bulky reference tables belong in
# .agents/skills/<name>/references/ or docs/.
MAX_SKILL_MD_BYTES = 20_000
MAX_SKILL_MD_LINES = 250
MAX_SKILL_DESC_CHARS = 1_024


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


def test_agents_md_lists_every_skill() -> None:
    listed = _listed_skills()
    skills = _skill_names()
    missing = sorted(skills - listed)
    stale = sorted(listed - skills)
    missing_msg = f"Add a row to the skills table in AGENTS.md for: {', '.join(missing)}"
    stale_msg = f"AGENTS.md lists skills missing from .agents/skills/: {', '.join(stale)}"
    assert not missing, missing_msg
    assert not stale, stale_msg


def test_agents_md_stays_within_size_budget() -> None:
    raw = AGENTS_MD.read_bytes()
    lines = raw.decode("utf-8").splitlines()
    assert len(raw) <= MAX_AGENTS_MD_BYTES, (
        f"AGENTS.md is {len(raw):,} bytes (limit {MAX_AGENTS_MD_BYTES:,}). "
        "Put subsystem invariants in docs/ and task checklists in .agents/skills/."
    )
    assert len(lines) <= MAX_AGENTS_MD_LINES, (
        f"AGENTS.md is {len(lines)} lines (limit {MAX_AGENTS_MD_LINES})."
    )
    long_lines = [
        (idx + 1, len(line.encode("utf-8")))
        for idx, line in enumerate(lines)
        if len(line.encode("utf-8")) > MAX_AGENTS_MD_LINE_BYTES
    ]
    assert not long_lines, (
        f"AGENTS.md has lines exceeding {MAX_AGENTS_MD_LINE_BYTES} bytes: {long_lines}"
    )


def test_agents_md_local_links_resolve() -> None:
    text = AGENTS_MD.read_text(encoding="utf-8")
    broken: list[str] = []
    for target in re.findall(r"\[[^\]]+\]\(([^)]+)\)", text):
        if target.startswith(("http://", "https://", "mailto:", "#")):
            continue
        rel_path = target.split("#", 1)[0]
        if rel_path and not (REPO_ROOT / rel_path).exists():
            broken.append(target)
    assert not broken, f"Broken relative links in AGENTS.md: {broken}"


def _extract_skill_frontmatter(skill_md: Path) -> tuple[str, str]:
    text = skill_md.read_text(encoding="utf-8")
    parts = text.split("---", 2)
    assert text.startswith("---") and len(parts) >= 3, f"{skill_md} missing YAML frontmatter"
    fm = parts[1]
    name_match = re.search(r"^name:\s*(.+)$", fm, re.M)
    assert name_match, f"{skill_md} frontmatter missing name"
    name = name_match.group(1).strip().strip("'\"")

    desc_lines: list[str] = []
    in_desc = False
    for line in fm.splitlines():
        if re.match(r"^description:\s*", line):
            in_desc = True
            rest = line.split(":", 1)[1].strip()
            if rest in {">", ">-", "|", "|-"}:
                continue
            if rest:
                assert " #" not in rest or rest.startswith(('"', "'")), (
                    f"{skill_md}: unquoted '#' in YAML description truncates it as a comment"
                )
                desc_lines.append(rest.strip("'\""))
        elif in_desc:
            if line.startswith((" ", "\t")) or not line.strip():
                if line.strip():
                    desc_lines.append(line.strip())
            else:
                break
    desc = " ".join(desc_lines).strip()
    assert desc, f"{skill_md} frontmatter missing description"
    return name, desc


def test_project_skills_stay_within_hygiene_budget() -> None:
    for skill_md in sorted(SKILLS_DIR.glob("*/SKILL.md")):
        raw = skill_md.read_bytes()
        lines = raw.decode("utf-8").splitlines()
        skill_name = skill_md.parent.name
        assert len(raw) <= MAX_SKILL_MD_BYTES, (
            f"{skill_name}/SKILL.md is {len(raw):,} bytes (limit {MAX_SKILL_MD_BYTES:,}). "
            "Move bulky reference tables to references/ or docs/."
        )
        assert len(lines) <= MAX_SKILL_MD_LINES, (
            f"{skill_name}/SKILL.md is {len(lines)} lines (limit {MAX_SKILL_MD_LINES})."
        )
        fm_name, desc = _extract_skill_frontmatter(skill_md)
        assert fm_name == skill_name, (
            f"{skill_md}: frontmatter name {fm_name!r} != directory {skill_name!r}"
        )
        assert len(desc) <= MAX_SKILL_DESC_CHARS, (
            f"{skill_name}/SKILL.md description is {len(desc)} chars (limit {MAX_SKILL_DESC_CHARS})."
        )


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
