# CLAUDE.md

Claude Code reads this file, not `AGENTS.md` or `.agents/`. `AGENTS.md` is the single source of truth for every agent; it is imported here so nothing is duplicated.

@AGENTS.md

## Project skills (`.agents/skills/<name>/SKILL.md`)

Claude Code does not auto-discover `.agents/skills/`. Before starting work that matches a row below, **read that skill's `SKILL.md` in full and follow it**.

| Skill | Read it before... |
| :--- | :--- |
| `codebase-modularity` | adding, refactoring or reviewing code (file size ceilings, extraction rules) |
| `db-persistence` | touching `backend/storage/`, `supabase/migrations/`, profile resolution, lobby/game serialization |
| `frontend-change` | editing the React UI: map, sidebars, top bar, modals, CSS, display settings, phone layout |
| `secrecy-review` | adding/changing any backend endpoint, WebSocket message, broadcast, save/export, sandbox or admin action |
| `supabase` | any Supabase task (auth, RLS, edge functions, CLI/MCP, logs) |
| `supabase-postgres-best-practices` | any schema, migration, RLS, index or SQL change |
| `verify-change` | declaring a change done or opening a PR |
| `open-pr` | committing, pushing, opening or updating a PR, or resolving PR conflicts |

When you add a skill under `.agents/skills/`, add a row here.
