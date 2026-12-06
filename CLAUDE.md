# CLAUDE.md

`AGENTS.md` is the single source of truth for every agent. This file only imports it, so Claude Code versions without `AGENTS.md` support still load the rules. Don't add rules here.

@AGENTS.md

Project skills live in `.agents/skills/`. The `SessionStart` hook in `.claude/settings.json` runs `scripts/link_skills.py`, which links `.claude/skills` to that folder so Claude Code loads them. If a skill from the table in `AGENTS.md` section 5.7 is missing from your skill list (the first session in a fresh checkout can start before the link exists), read its `SKILL.md` yourself.
