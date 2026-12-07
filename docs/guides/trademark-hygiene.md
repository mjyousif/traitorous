# Trademark Hygiene: "Diplomacy" and "Traitorous"

*Diplomacy* is a registered trademark of Hasbro, Inc. Traitorous is an independent, non-commercial fan project that plays the same game, so it may name the game to say what it is, but it must never look like Hasbro's product or like a product called "Diplomacy". This guide is the checklist for keeping it that way as the app grows, the result of auditing the repository against it, and the method for a clearance check on our own name.

> **Not legal advice.** This is an engineering checklist written by contributors, not a lawyer. Nothing here is a legal conclusion. Anything marked **Needs a lawyer** or **Needs a database search** is open until a qualified person has done it, and the result should be recorded in the issue or PR that does it, not assumed from this page.

## Contents

- [The rule in one line](#the-rule-in-one-line)
- [Where "Diplomacy" may and may not appear](#where-diplomacy-may-and-may-not-appear)
- [The non-affiliation notice](#the-non-affiliation-notice)
- [Before anything commercial](#before-anything-commercial)
- [Repository audit](#repository-audit)
- [Clearance check for "Traitorous"](#clearance-check-for-traitorous)
- [Reviewer checklist for a PR](#reviewer-checklist-for-a-pr)
- [Related docs](#related-docs)

## The rule in one line

"Diplomacy" may describe *what the game is* ("a tactical war room for the board game Diplomacy", "under the standard Diplomacy rules"); it may never *name or brand* anything of ours (a product, page, feature, section heading, logo, domain, listing or package).

```mermaid
flowchart TD
    Q{"Does the text use the word Diplomacy?"} -->|No| OK["Fine"]
    Q -->|Yes| R{"Is it naming or branding something of ours?<br/>(title, logo, heading, feature, domain, listing, package)"}
    R -->|Yes| NO["Not allowed: rename it"]
    R -->|No| D{"Does it only describe the game,<br/>its rules, or a third party's own name?"}
    D -->|Yes| OK2["Allowed: keep it plain, no logo or stylised wordmark"]
    D -->|Not sure| ASK["Rephrase without it, or ask in the PR"]
```

## Where "Diplomacy" may and may not appear

| Surface | Allowed | Not allowed |
| :--- | :--- | :--- |
| Logo, favicon, app icons, `og-image.png` | Nothing: the mark is the cannon emblem and the word **TRAITOROUS** | The word "Diplomacy", Hasbro's or Avalon Hill's logos or box art, or a look-alike of them |
| Page `<title>`, `og:title`, `twitter:title` | "Traitorous" only | "Diplomacy" anywhere in a title |
| `<meta name="description">`, `og:description` | A plain description that names the game ("…for the board game Diplomacy…") | Wording that reads as a product name ("Tactical Diplomacy", "Diplomacy Online") |
| Domain, subdomain, Cloud Run service name, app-store or listing name, social handle | "traitorous" | Any name containing "diplomacy" |
| Package names (`pyproject.toml`, `package.json`, Docker image) | `traitorous`, `frontend` | A package published under a "diplomacy" name. Depending on the third-party `diplomacy` Python library is fine: that is its own name |
| UI headings, buttons, tab and section labels | Descriptive labels ("Press", "Diplomatic Matrix") | "Diplomacy" as a section or feature label ("Press & Diplomacy") |
| UI body text, validator messages, tooltips | The game's name where it explains the rules ("In Diplomacy, units cannot swap places…"), a third party's own name ("UK Diplomacy Zine Archive"), the library's name (`python-diplomacy`) | Implying endorsement ("the official Diplomacy…") |
| README, `docs/`, ATTRIBUTION | Descriptive and referential use; the rulebook reference may say "Diplomacy rules" | Calling the project "a Diplomacy app" in a heading or tagline without the notice nearby |
| Internal identifiers (Terraform resource names, Python module names, CSS classes, test ids) | Allowed, users never see them; renaming Terraform resources would recreate infrastructure, so leave them | — |
| Browser storage keys | `traitorous_*` | New keys under `diplomacy_*` or `sloplomacy_*` |

## The non-affiliation notice

Wherever the project describes the game in public, a non-affiliation line sits with it. Current places:

| Place | Text |
| :--- | :--- |
| `README.md` | Disclaimer block under the title |
| `ATTRIBUTION.md` | Section 1, Game Design & Trademark Notices |
| Lobby footer (`components/LobbyView.tsx`) | "Independent fan project. Diplomacy is a registered trademark of Hasbro, Inc. Not affiliated with Hasbro, Inc. or Renegade Game Studios." |
| `frontend/index.html` | The `<noscript>` intro search engines and script-blocked visitors read |
| Terms of Service (`components/legal/TermsOfServicePage.tsx`, `/terms`) | The Trademarks section: the same line, adding "endorsed or sponsored by" |

Still to add when they exist: any store listing and any social profile. A new public surface that describes the game gets the line in the same PR.

## Before anything commercial

The fan-project position depends on the project being non-commercial. Before adding **donations, ads, paid features, sponsorships, merchandise or a paid hosting tier**, stop and re-check this page with a lawyer. **Needs a lawyer**: whether any of those changes how "Diplomacy" may be used, and whether the non-affiliation notice is still enough. Do not merge a commercial feature on the strength of this guide.

## Repository audit

Audited on 2026-12-06 (issue #596) with a case-insensitive search for `diplomacy` across `frontend/`, `backend/`, `docs/`, `scripts/`, `terraform/`, the README and package manifests, plus a look at every image in `frontend/public/`.

**Fixed in #596:**

| Where | Was | Now |
| :--- | :--- | :--- |
| `frontend/index.html` meta, `og:` and `twitter:` descriptions | "Tactical Diplomacy war room…" (reads as a product name) | "A tactical war room for the board game Diplomacy: … Unofficial fan project." |
| Phone press sheet heading and label (`MobilePressSheet.tsx`) | "PRESS & DIPLOMACY" | "PRESS" |
| Drawer button (`ToolsSidebar.tsx`) | "Open Press & Diplomacy" | "Open Press" |
| Map Studio messages (`datcKeywords.ts`, `NodesInspector.tsx`, `backend/engine/map_keywords.py`) | "reserved Diplomacy keyword", "reserved Diplomacy .map directive" | "reserved order keyword", "reserved .map directive" |
| Lobby footer | Non-affiliation only | Adds the trademark attribution |
| Browser storage keys | `sloplomacy_*`, `diplomacy_1901_*` | `traitorous_*`, renamed once on load by `lib/storageMigration.ts` so saved preferences, local sign-in and press read marks survive |

**Checked and allowed as they are:**

- Page title, `og:title`, `twitter:title`: "Traitorous".
- Logo, favicon, `apple-touch-icon.png`, `og-image.png`, `icons.svg`: cannon emblem and "TRAITOROUS", no text naming the game.
- Package names: `traitorous` (Python), `frontend` (npm). The `diplomacy` dependency is the third-party library's own name.
- Cloud Run service name `traitorous`. Terraform resource identifiers such as `diplomacy_service` are internal and stay.
- Validator explanations ("In Diplomacy, colliding retreats bounce…"), the Openings source "UK Diplomacy Zine Archive", Studio's `python-diplomacy` references, the AI map prompts ("a custom Diplomacy map"): descriptive or a third party's name.
- The game-over tab "Diplomatic Matrix": the ordinary English word.
- README, docs and the rulebook reference: descriptive, with the README disclaimer.

## Clearance check for "Traitorous"

The issue asks for a quick clearance search on our own name. It has **not** been done yet: it needs someone to run the database searches below and record what they find. The closest known name is *The Traitors* television franchise.

**Method:**

1. **Classes.** Search Nice classes **9** (downloadable software, apps), **28** (games, board and video games as goods) and **41** (entertainment, online games as a service).
2. **USPTO** (Trademark Search at `tmsearch.uspto.gov`): search the word mark `traitorous`, then the stems `traitor*` and `traitors`, live and dead marks, filtered to those classes. Note each hit's owner, status, classes and goods/services wording.
3. **EUIPO** (eSearch plus, and TMview for national EU offices): the same terms and classes.
4. **UK IPO** and **WIPO Global Brand Database**: the same, since the site is reachable worldwide.
5. **Unregistered use.** App stores (Apple, Google Play), Steam and itch.io, board-game listings (BoardGameGeek), and domain availability for the obvious variants, to find games already trading under a similar name.
6. **Record.** For each relevant hit: mark, owner, number, status, classes, and why it may or may not matter (how similar in sound and meaning; how close the goods are).

**What a reviewer must still decide by hand:**

- **Needs a database search:** steps 2–5 above. Nothing on this page is the result of one.
- **Needs a lawyer:** whether any hit, especially *The Traitors* (a TV show and its spin-off games and apps, likely registered in classes 9, 28 and 41), is close enough to matter for a non-commercial web game called Traitorous, and whether that changes if the project ever becomes commercial.
- Whether to register "Traitorous" ourselves. Not needed for a fan project; a lawyer's call if it goes commercial.

Record the outcome on issue #596 (or a follow-up issue) with the search date, since a clearance search goes stale.

## Reviewer checklist for a PR

- [ ] No "Diplomacy" in a title, heading, button, tab label, logo, icon, domain, listing or package name.
- [ ] Any new "Diplomacy" in user-visible text describes the game, its rules or a third party's name.
- [ ] A new public page or listing that describes the game carries the non-affiliation line.
- [ ] New browser storage keys start with `traitorous_`.
- [ ] Anything commercial has been through [Before anything commercial](#before-anything-commercial).

## Related docs

- [Privacy Policy Page](../features/privacy-policy.md) and [Terms of Service](../features/terms-of-service.md): the other public legal surfaces.
- [Local Development & Testing Guide](development.md): the dependency licence check and third-party notices.
- `ATTRIBUTION.md` and `README.md` at the repository root: the trademark and non-affiliation notices.
