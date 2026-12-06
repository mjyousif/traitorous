# Terms of Service & Copyright Takedowns (`/terms`)

The public Terms of Service page sets the rules for conduct and content: who may play, acceptable use, the licence players grant for what they post, our right to remove content and accounts, the disclaimers, the trademark notice, and how to report abuse. Its copyright section is the US DMCA notice-and-takedown process. Map Studio lets players upload art, so a hosted server keeps Studio off until a DMCA agent is registered and named on this page.

## Contents

- [Where it is reached](#where-it-is-reached)
- [What the terms cover](#what-the-terms-cover)
- [The DMCA agent and the Map Studio gate](#the-dmca-agent-and-the-map-studio-gate)
- [Map Studio launch checklist](#map-studio-launch-checklist)
- [Keeping it true](#keeping-it-true)

## Where it is reached

```mermaid
flowchart LR
    Footer["LobbyView footer"] -->|"Terms of Service, same tab"| Page["TermsOfServicePage (/terms)"]
    Auth["AuthModal"] -->|"By signing in you agree to our Terms of Service, new tab"| Page
    Menu["AccountDropdownMenu"] -->|"Terms of Service, new tab"| Page
    Url["Address bar /terms"] -->|"parseGameRoute: kind 'terms'"| Page
    Features["GET /api/features copyright_agent"] --> Page
```

- The lobby footer links it beside the Privacy Policy, in the same tab.
- The sign-in modal's note starts "By signing in you agree to our Terms of Service", so everyone sees it before they create an account or sign in.
- The account menu has a **Terms of Service** item for everyone, guests included.
- The modal and menu links open `/terms` in a new tab, so following one never drops a board. Loaded directly, `/terms` opens `viewMode` `'terms'` and Back/Forward return to it (`useGameRoute`, `openTerms` in `useSearchAndProfile`). It listens on the lobby socket like the other off-board pages.
- Both legal pages share the frame in `components/legal/LegalPage.tsx` and the contact address in `LegalContactLink.tsx`.

## What the terms cover

| Section | What it says |
| :--- | :--- |
| Who can use Traitorous | 13 or older, 16 where local law sets a higher age; a parent or guardian agrees for a minor |
| Acceptable use | Betrayal inside the game is play. Harassment, hate speech, cheating (multi-accounting, collusion with secretly controlled seats, bug abuse), spam, impersonation, uploading art without rights, and probing for hidden orders or private press are not |
| What you post and upload | Players keep ownership and grant a non-exclusive, royalty-free licence to store, display, adapt and share it within the service; a published map may be played by others; match history stays with the match |
| Removing content and accounts | We may remove content, remove players from matches and suspend or close accounts. Players delete their own account from Account Settings ([Account Deletion](account-deletion.md)), or by email if they cannot sign in |
| Copyright and takedown notices | The six elements of a §512(c)(3) notice, the counter-notice and its 10–14 business day restore window, the repeat-infringer policy, and the agent (see below) |
| Trademarks | The non-affiliation line from [Trademark Hygiene](../guides/trademark-hygiene.md#the-non-affiliation-notice) |
| No warranty, limitation of liability | As-is, no warranties; liability capped at US$50 for a free service, subject to non-waivable law |
| Contact and reporting abuse | Email the legal contact (`privacy@traitoro.us`) with the match, display name and what happened. Report Players (#498) and a site admin role (#499) are the in-app tools that will enforce the terms |

The text is a plain-language draft, not reviewed by a lawyer. The age clause, the content licence, the liability cap and governing law (the terms name none yet) are the parts to have reviewed first.

## The DMCA agent and the Map Studio gate

The §512(c) safe harbor for content users upload only applies once the service has registered a designated agent with the US Copyright Office and posts the agent's name, address, phone number and email on its site. Traitorous keeps the agent in [`backend/copyright_agent.json`](../../backend/copyright_agent.json), committed so the change is reviewed, and serves it publicly through `GET /api/features` as `copyright_agent`.

```mermaid
flowchart TD
    File["backend/copyright_agent.json<br/>name, address, phone, email, designation"] --> Agent["features.get_copyright_agent()<br/>None unless every field is filled in,<br/>email is an address, designation is DMCA-number"]
    Env["ENABLE_MAP_STUDIO"] --> Gate["features.is_map_studio_enabled()"]
    Agent --> Gate
    Hosted["runtime_mode.is_hosted()"] --> Gate
    Gate -->|"false"| Off["/api/studio/maps/* answer 404,<br/>Studio entry points hidden"]
    Agent --> Api["GET /api/features copyright_agent"]
    Api --> Terms["Terms page: agent's details,<br/>or the legal contact until registered"]
```

- `is_map_studio_enabled()` is `ENABLE_MAP_STUDIO` **and** (not hosted **or** an agent is registered). On Cloud Run or under `ENVIRONMENT=production` with no agent, Studio stays off and the server logs one warning; a developer's machine needs no agent.
- A half-filled file counts as no agent (fail closed). The frontend checks the shape again (`readCopyrightAgent` in `lib/featureFlags.ts`).
- Until an agent is registered, the Terms page sends copyright notices to the legal contact address. Once registered, it shows the agent's details and designation number.

## Map Studio launch checklist

Map Studio stays off in production until every box is ticked. Registration is a manual step for the project owner.

- [ ] Register a designated agent at the US Copyright Office's DMCA Designated Agent Directory (`https://dmca.copyright.gov/`): create an account, file the designation for the service provider (the legal name of whoever runs Traitorous) with every name the service is known by (`Traitorous`, `traitoro.us`), and pay the fee (about US$6).
- [ ] Use an email address that is monitored, and a postal address you are willing to publish (a PO box is acceptable).
- [ ] Copy the agent's name, address, phone, email and the `DMCA-<number>` designation into `backend/copyright_agent.json` and merge it through a PR.
- [ ] Set a reminder: the designation expires after three years and must be renewed, or the safe harbor lapses. Update the file if any detail changes.
- [ ] Deploy, then check that `GET /api/features` returns `copyright_agent` and `/terms` shows the agent.
- [ ] Set `ENABLE_MAP_STUDIO=true` (see the [Operations Runbook](../architecture/feature-flags.md#operations-runbook-toggling-feature-flags)) and check that `map_studio` is `true`.
- [ ] Have a way to act on notices: remove the map or art, tell the uploader, and track repeat infringers. An admin role (#499) makes this an in-app action; until then it is done by hand in Supabase.

## Keeping it true

- **Invariant**: Hosted Map Studio is off until `backend/copyright_agent.json` names a registered DMCA agent. Never bypass `is_map_studio_enabled()` with a separate `ENABLE_MAP_STUDIO` check.
- **Invariant**: A change to what players may post or upload, a new kind of user content, or a new way to remove content or accounts updates `TermsOfServicePage.tsx` (or `CopyrightSection.tsx`), its `TERMS_UPDATED` date and the table above in the same PR.
