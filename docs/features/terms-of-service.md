# Terms of Service & Copyright Takedowns (`/terms`)

The public Terms of Service page sets the rules for conduct and content: who may play, acceptable use, the licence players grant for what they post, our right to remove content and accounts, the disclaimers, the trademark notice, and how to report abuse. Its copyright section is the US DMCA notice-and-takedown process. The project has chosen not to register a DMCA agent, so a hosted Map Studio refuses art uploads: players can still build and publish maps, using native borders, colours and default flags.

## Contents

- [Where it is reached](#where-it-is-reached)
- [What the terms cover](#what-the-terms-cover)
- [Art uploads and the DMCA agent](#art-uploads-and-the-dmca-agent)
- [If an agent is ever registered](#if-an-agent-is-ever-registered)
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

## Art uploads and the DMCA agent

The §512(c) safe harbor for content users upload applies only once the service has registered a designated agent with the US Copyright Office and posts the agent's name, address, phone number and email on its site. Without it, the project could be held liable for infringing images players upload. **The owner has decided not to register an agent**, so a hosted server takes no uploaded art. Uploaded images are where the risk is; everything else Studio makes (nodes, borders, style, nations, published maps) is generated from the editor and stays available behind `ENABLE_MAP_STUDIO` as before.

```mermaid
flowchart TD
    File["backend/copyright_agent.json<br/>(all null: no agent)"] --> Agent["features.get_copyright_agent()"]
    Studio["ENABLE_MAP_STUDIO"] --> Upload["features.is_map_art_upload_enabled()<br/>Studio on AND (not hosted OR agent)"]
    Agent --> Upload
    Hosted["runtime_mode.is_hosted()"] --> Upload
    Upload -->|"false"| Refuse["POST /api/studio/maps/{id}/assets: 403<br/>Art, defs and flag upload controls hidden"]
    Agent --> Api["GET /api/features copyright_agent"]
    Api --> Terms["Terms page: notices go to the legal contact"]
```

- `GET /api/features` reports `map_art_uploads`. Studio hides the art layer, `defs.svg` and flag upload controls when it is `false`, and the flag designer too, because a designed flag is stored as an uploaded SVG. The server refuses the upload anyway (`403`), so the hidden controls are a convenience, not the guard.
- A developer's machine is not hosted, so local Studio work, the `map_studio` E2E scenario and the tests keep uploads.
- The copyright section still takes takedown notices, sent to the legal contact address. Removing infringing material when told about it is good practice even without the safe harbor.

## If an agent is ever registered

Uploads turn on by themselves once the agent is in the file:

1. Register at the US Copyright Office's DMCA Designated Agent Directory (`https://dmca.copyright.gov/`). It costs about US$6 and must be renewed every three years, or the safe harbor lapses.
2. Copy the agent's name, address, phone, email and `DMCA-<number>` designation into `backend/copyright_agent.json` through a PR. A half-filled file counts as no agent.
3. After deploying, check that `GET /api/features` returns `copyright_agent` and `map_art_uploads: true`, and that `/terms` shows the agent.
4. Have a way to act on notices: remove the art, tell the uploader, and track repeat infringers (an admin role, #499, makes this an in-app action).

## Keeping it true

- **Invariant**: A hosted server stores no uploaded map art unless `backend/copyright_agent.json` names a registered DMCA agent. `is_map_art_upload_enabled()` is the one check, and any new endpoint that stores a user's file goes through it.
- **Invariant**: A change to what players may post or upload, a new kind of user content, or a new way to remove content or accounts updates `TermsOfServicePage.tsx` (or `CopyrightSection.tsx`), its `TERMS_UPDATED` date and the table above in the same PR.
