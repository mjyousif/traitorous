---
name: open-pr
description: Use when committing, pushing, opening or updating a pull request for this project, or when a PR has merge conflicts. Covers branch naming, PR description format, the PowerShell --body-file rule, stacked-PR conflicts after squash merges, and cleanup.
---

# Open a PR

`main` is protected: PRs only, 1 approval (dismissed by every new push), CI `Backend Tests (Pytest)`, `Frontend Tests & Build Check` and `Dependency Licences`, squash merge. The PR title and body become the commit on `main`, so write them well.

## Before pushing

1. Run the `verify-change` skill.
2. `git fetch origin; git merge origin/main` (or rebase) so you test against current `main`. Other PRs land quickly.
3. Branch names: `feat/<topic>`, `fix/<topic>`, `docs/<topic>`. Titles use Conventional Commits, like `fix(security): show hidden orders only to the seat that holds them`.
4. Before pushing new work to an existing branch or running `gh pr edit`, check `gh pr list --head <branch> --state all --json number,state` (or `gh pr view <n> --json state`). If the PR is already `MERGED` or `CLOSED`, branch fresh from `origin/main` and open a new PR instead.

## Description (write to a file, never inline)

PowerShell turns backticks and `$vars` in an inline `--body` into garbage. Always:

```powershell
# write the body to a scratch file first
gh pr create --title "<title>" --body-file .pr_body.md
Remove-Item .pr_body.md
```

Use `gh pr edit <n> --body-file ...` to update. Never commit the body file.

Body format that has worked well here:

- **Summary**: one or two sentences on the problem and the user-visible effect.
- **What changed**: a table or short list. For security or behavior fixes use a Before / Now table, one row per path.
- **Why this approach**: the invariant it protects, referencing the matching `docs/architecture/`, `docs/features/`, or `AGENTS.md` §3 rule if one applies.
- **Verification**: counts and commands actually run (pytest, `tsc`, vitest, build, E2E scenario and screenshots checked). If E2E or screenshots were skipped, state why (e.g., "No screenshots: internal persistence refactor with no response or UI change").
- **Screenshots inspected (Mandatory for any user-visible change)**: name the scenario, the steps you opened, and what each showed (for example, "step 2: modal lists the Burgundy self-bounce"). Opening and referencing the images is mandatory whenever anything a user can see, read, or trigger changes—including backend changes to API responses, adjudication, validator warnings, phase/timer flow, secrecy, or emails.
- **After Screenshots**: include or embed visual evidence of the new behavior in the PR description or task summary.
- **Deploy notes**: new secrets, env vars, migrations, or "nothing needed". Reviewers act on this.
  - If adding files under `supabase/migrations/`, note that CI (`Deploy to Google Cloud Run` -> `Apply Supabase Migrations`) automatically runs all `supabase/migrations/*.sql` in a single transaction on merge to `main` when `DATABASE_URL` / `SUPABASE_DB_URL` is set, and include a backup/rollback note for destructive data migrations.
- `Closes #<issue>` when there is one.

## Attaching screenshots (mandatory for any user-visible change)

For any change—frontend **or** backend—that affects what a user can see, read, or trigger (UI/layout, map, modals, API responses or errors shown in the UI, adjudication/retreats/builds/convoy outcomes, validator warnings, phase/timer flow, secrecy/visibility, lobby/stats/profiles, moderation/surrender), you **must** attach screenshots as a PR comment immediately when opening or updating the PR—never wait for a reviewer to ask. Skip images only when nothing user-visible can change (pure internal refactors, telemetry, security headers, CI/infra scripts, or DB/caching internals with no response or UI change), and state why in Verification.

- **When to include *Before* screenshots**: Visual changes to **existing** UI (themes, styling, layout, polish, map markers, emails) **and** any request asking for "before and after" get **both before (`origin/main`) and after screenshots** in a side-by-side `| Issue | Before | After |` table—never substitute a text-only table. Brand-new screens or controls get after-screenshots only.

- **Always desktop (`1440×900`) and phone (`390×844`)** for every state shown, whatever the change touches.
- **The issue's own scenario**, each new action **and its undo** (View and Hide, open and close). Planned before running E2E (`verify-change` section 2, step 7).
- **From E2E steps.** If no step screenshots a state the change introduces, extend the spec so one does (`verify-change` section 6) rather than capturing it by hand.
- **One comment, ordered like the story, each image captioned and annotated** with what to look at—never just a bare image or filename. Below or above each image, write a brief **"Look at ..."** callout naming the exact element(s) and expected state a reviewer should check (e.g., `Look at the St. Petersburg popup: 2×2 grid, neutral Waive button, and coast legend in the hint`). Do the same when summarizing screenshots in chat. Put the images inline using the **exact path relative to `--body-file`'s directory** (never basename-only `./step_...png`). When the set changes, replace the old screenshot comment instead of adding another.

Needs `gh` 2.99+ and write access:

```powershell
# In .pr_comment.md (at repo root), reference the same path passed to --attach:
#   **Desktop — <step>**: Look at <exact UI element and expected change>.
#   ![Desktop: what it shows](./artifacts/e2e/<desktop_scenario>/step_02_<name>.png)
#   **Mobile — <step>**: Look at <exact UI element and expected change>.
#   ![Mobile: what it shows](./artifacts/e2e/<phone_scenario>/step_07_<name>.png)
gh pr comment <n> --body-file .pr_comment.md --attach "artifacts/e2e/<desktop_scenario>/step_02_<name>.png#Desktop: what it shows" --attach "artifacts/e2e/<phone_scenario>/step_07_<name>.png#Mobile: what it shows"
Remove-Item .pr_comment.md
```
Alt text goes after `#`. `gh` resolves inline image paths relative to `--body-file`'s directory: if the path matches `--attach` (e.g. `./artifacts/e2e/.../step_02_<name>.png` from repo root), `gh` rewrites it to `https://github.com/user-attachments/assets/...`; if it does not match (such as basename-only `./step_02_<name>.png`), the inline link stays broken and `gh` appends uncaptioned duplicates at the bottom.

**Verify the posted comment immediately**: run `gh pr view <n> --json comments --jq '.comments[-1].body'` and confirm every image URL is `https://github.com/user-attachments/assets/...` with no leftover `./` paths and no duplicate images appended at the bottom. Never commit `artifacts/`.

## Stacked PRs and conflicts

Squash merging rewrites history, so a branch that was cut from another open PR conflicts as soon as the parent merges (this happened with #100 under #101 and #103).

- Prefer branching from `main`. Only stack when truly dependent, and say "merge after #N" at the top of the body.
- After the parent is squash-merged: `git fetch origin; git merge origin/main`. Where both sides carry the same parent change, keep your version of the identical hunks. Don't re-apply the parent.
- Re-run all checks after resolving. The push dismisses the approval, so tell the reviewer to re-approve.

## Don't

- Push to `main`, force-push over a reviewed branch without saying so, or disable checks.
- Push new work onto a branch whose PR is already `MERGED` or `CLOSED`.
- Open or push a PR with any user-visible change (frontend or backend) without attaching after-screenshots, desktop and phone, via `gh pr comment --attach`.
- Leave docs out of the PR. The docs & legal checklist in `.agents/skills/verify-change/SKILL.md` §3 is part of the change—confirm `docs/features/` and `docs/architecture/` reflect any new feature or invariant, and every touched doc has an up-to-date `## Contents` TOC.
- Bundle unrelated fixes. Small single-topic PRs were reviewed and merged fastest.
