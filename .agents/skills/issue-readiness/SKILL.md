---
name: issue-readiness
description: Use when given a GitHub issue (number or link) to judge whether it says enough to implement, before writing code. Bugs are usually clear enough; vague enhancements ("improve X", "texturing on maps") get a short, recommendation-led conversation that turns them into a concrete end state and acceptance criteria. Triggers - "is this issue ready", "triage #123", "what would #123 need", "spec out this issue", picking up an enhancement.
---

# Is this issue ready to implement?

The goal is a **definite end state**: someone could implement it and a reviewer could say "yes, that's what was asked". Get there with as few questions as possible. Every question you ask carries your recommendation, grounded in how the code works today.

Don't implement anything here. The output is a spec (section 5); building it is a separate step the user starts.

## 1. Read the issue and the code it touches

```powershell
git fetch origin
gh issue view <n> --json number,title,body,labels,comments,author --jq '{title,body,labels:[.labels[].name],author:.author.login,comments:[.comments[]|{a:.author.login,b:.body}]}'
```

- `gh issue view` refuses `--comments` together with `--json`; the `comments` field above carries them. Read them: decisions often live there, not in the body.
- An empty body is common. The title alone may be enough for a bug or a question; for an enhancement it means every row in section 3 starts open.
- Find the code and docs involved (`docs/features/`, `AGENTS.md` section 4, the components/routers named or implied) **before** forming questions. A question the code answers ("where is the toggle today?") is one you answer yourself. Look at linked issues and PRs (`gh issue view`, `gh pr view`) for earlier attempts or decisions.
- Check it is not already done or duplicated: `gh issue list --search "<keywords>" --state all`, `git log origin/main --oneline -S "<key term>"`.

## 2. Classify it

Use the labels as a hint, not the truth; a `bug` that asks for new behaviour is an enhancement.

| Kind | Usually ready when |
| :--- | :--- |
| **Bug** (`bug`) | You can state observed vs expected behaviour and find (or reasonably guess) where it comes from. Expected behaviour is often implied by the rules, an invariant, or how the desktop/phone twin behaves. Missing repro steps are a reason to try reproducing, not to ask. |
| **Polish** (`polish`) | The element and the desired look are named. Without a reference look, propose one that matches the neighbouring UI. |
| **Enhancement** (`enhancement`) | The checklist in section 3 has an answer, stated or safely inferable, for every row that applies. |
| **Question / investigation** (`question`) | The deliverable is a finding, not code: answer it from the code, citing files and lines. If the finding reveals a gap or a choice nobody has made ("it works this way, and nothing decided it should"), the issue has become a bug or an enhancement: say so and carry on with section 3 for it. |

## 3. Readiness checklist

Mark each row **stated** (the issue says it), **inferred** (you can safely decide from code, invariants or conventions; say what you assume), or **open** (a real product decision). Skip rows that do not apply.

| Dimension | What a ready issue pins down |
| :--- | :--- |
| End state | What a player sees or can do afterwards, in one or two sentences. "Improve X" is not an end state. |
| Who | Which users: seated player, spectator, host/creator, guest, sandbox/Hypothetical Mode, Studio. |
| Where | Which screen and control: top bar menu, Display Settings, macro sidebar, tools sidebar, lobby, new game page, waiting room, map. Desktop **and** phone (sheet / ≡ drawer). |
| Scope of a setting | A personal display preference (`useDisplayPrefs`, never in `GameState`), a per-match rule the host picks (`GameRules`, fixed at creation, defaults to the old behaviour), a map pack / look property (`style.json`, `manifest.skins`), or server-wide (feature flag). This decides most of the design; ask if it is not obvious. |
| Default | What happens for existing players, saved games and old rows when nobody touches it. |
| Secrecy | Does it show or send anything about other powers (orders, press, ids, seats)? If so, which viewers may see it (`secrecy-review`). |
| Persistence | Lost on reload, saved per device (`localStorage`, `traitorous_` key), per account (`user_metadata`), or in the game (Supabase). |
| Edge cases | Past turns (history view), retreats/adjustments phases, game over, surrendered or empty seats, spectators, no-GPU performance on the map. |
| Done when | Observable acceptance criteria, and which E2E scenario step will show it on desktop and phone. |

An issue is **ready** when no row is open. Inferred rows are fine; list them so the user can veto them.

## 4. Close the open rows with the user

- **Lead with a recommendation.** For each open row, propose the option you would build and why, in one line, citing the code or convention behind it ("Display Settings already holds per-player looks, so a toggle there, saved like `unitSize`"). Offer one or two real alternatives, not a menu of everything possible.
- **Ask with `AskUserQuestion`** when available: at most four questions per round, your pick first and labelled "(Recommended)", each question standing on its own. Otherwise ask in a short numbered list, recommendation first.
- **Ask about outcomes, not implementation.** "Should spectators see it?" is the user's call; "React context or a store?" is yours.
- **Shrink vague asks into a first slice.** For "improve the spectator experience" or "texturing on maps", propose a concrete, shippable first step plus what is deliberately left out, rather than trying to spec everything. Suggest splitting the rest into follow-up issues.
- **Push back** when the request would break an invariant in `AGENTS.md` section 4 (secrecy, display prefs in `GameState`, a CSS gradient under the map, a hardcoded width, ...). Say which one and offer a version that keeps it.
- Stop as soon as nothing is open. One round is the norm; more than two means the slice is too big.

## 5. Write the spec

Reply with this, filled in:

```markdown
**#<n> <title>** — <Ready | Ready with assumptions | Needs decisions>

**End state**: <one or two sentences>

**Decisions**
- <dimension>: <choice> (<stated | inferred | decided with you>)

**Acceptance criteria**
- [ ] <observable behaviour, desktop>
- [ ] <observable behaviour, phone>
- [ ] <default for existing games/players unchanged / migrated as ...>

**Out of scope** (follow-ups): <items, or "none">

**Likely touch points**: <files or areas, docs to update, E2E scenario>
```

If it is still "Needs decisions", list the open questions instead of acceptance criteria.

## 6. Record it on the issue and fix its labels (only with permission)

Posting a comment or editing the issue is visible to others, so ask first, then:

```powershell
gh issue comment <n> --body-file "<scratch>\issue_spec.md"
```

Always use `--body-file` (PowerShell mangles backticks in `--body`) and write the file in the session's scratchpad, not the repo. Prefer a comment over editing the author's body.

Then make the labels match what the issue turned out to be, using only labels that exist (`gh label list`). A `question` whose finding became a bug or an enhancement swaps `question` for those; a mislabelled bug or enhancement swaps too; keep labels like `polish` or `high-priority` that still hold. Say which labels you will change when you ask to post, so one yes covers both:

```powershell
gh issue edit <n> --remove-label question --add-label bug,enhancement
```

If the user wants follow-up issues for out-of-scope items, draft them and ask before creating each.
