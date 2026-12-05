# Multi-Team Platform Roadmap

Status as of 10 October 2026. This file is the plan of record: when a change completes or advances a step, update the step's Status, the Progress table and "What landed" in the same pull request.

## Summary

Gearbox becomes one hosted platform at frcgearbox.com. Each team gets its own sign-in, branding and choice of apps, at addresses like `1648.frcgearbox.com/orders`, named by the team's FRC number.

The work runs in seven phases. G3 is the first team from the first migration, so `main` stays deployable for G3 at every step and there is no long-lived fork.

```mermaid
flowchart LR
  P0["Phase 0: Groundwork<br/>Tests, staging, auto deploys"] --> P1["Phase 1: Remove G3<br/>Gearbox naming, team branding"]
  P1 --> P2["Phase 2: Tenancy core<br/>Teams, gateway, team sign-in"]
  P2 --> P3["Phase 3: Scoped apps<br/>Data per team, settings as data"]
  P3 -- "G3 moves to frcgearbox.com" --> P4["Phase 4: App library<br/>Subscriptions, team dashboard"]
  P4 -- "Invited pilot teams join" --> P5["Phase 5: Live demo<br/>Seeded team, guest sessions, scheduled reset"]
  P4 --> P6["Phase 6: Creator portal<br/>Variants submitted, reviewed and published"]
  P5 -- "Public sign-up opens" --> Open(["Open to every team"])
```

Labels on the arrows mark the three release points. Phases 5 and 6 each depend on Phase 4 but not on each other.

| Phase | What exists when it ends | Relative size |
| --- | --- | --- |
| 0. Groundwork | Tests, automated deploys, staging, one shared auth middleware, Attendance on D1 | Medium |
| 1. Remove G3 from the platform | G3 branding comes only from the team's config; internal code names stay | Medium |
| 2. Tenancy core | Teams, a team on every account, the gateway, a branded sign-in per team | Large |
| 3. Team-scoped apps | Every row and file belongs to a team; team settings are out of code | Largest |
| 4. App library and dashboard | Team admins turn apps on and off and edit settings | Medium |
| 5. Live demo | Anyone can try a seeded team with no account | Medium |
| 6. Creators' portal | Teams submit app variants; you review and publish them | Medium |

Sizes compare the phases to each other. They are not a schedule.

Three release points sit between phases: G3 moves to its frcgearbox.com addresses (done early, before Phase 3: its old g3robotics.com app addresses are retired), invited pilot teams join after Phase 4, and public sign-up opens after Phase 5.

## Progress

As of 10 October 2026, five of the six Phase 0 steps are done on `main`, Phase 1 is done (nothing a user sees says G3 unless it's G3's own settings), and Phase 2 is done: teams in G3ID, a team-aware gateway, sign-in, Slack and sign-up per team, and pages that take their team from their address. Phase 3 has started: its shared pieces (the platform SDK in `@g3/auth`, the tenancy lint and the isolation harness) are in, and Skill Tree, Pit, Attendance, Inventory (a ninth app, added built to that pattern), Orders, Shop and Edge (steps E.1 and E.2) are team-scoped, and Portal, which has no data of its own, shows only the team's own brand, each with a passing two-team isolation test. Scouting is now team-scoped in this branch, completing the remaining Phase 3 app work; its engagement controls provide optional plugins in Phase 4. Phase 4 has started: teams switch apps on and off on their home's `/admin` pages (offered each app's data as a download first, and every admin is told on Slack), the gateway keeps switched-off apps closed, the home lists only the apps that are on, every app's manifest lists its settings, plugins and hooks, the team's log records big settings changes in any app, and the home's admin pages have each app's settings in forms built from its manifest, the team's sign-in methods and its integrations. Release verification and the remaining Phase 4 work are tracked below. Phase 5 is mostly done: the public demo (team 9999, every app in it) needs no sign-in, resets every night at midnight Eastern and takes only safe text from visitors, and every app's text boxes are one shared `TextField`. Phase 6 has not started. Edge is now planned as an admin-only app for managing a team's boxes, with each app running its own services on them (see "Edge: boxes and the services apps run on them"); its box link and pairing many boxes per team, the first steps toward that, are done.

| Phase | Status | What is left |
| --- | --- | --- |
| 0. Groundwork | In progress: staging's config, resources and the deploy workflow for both environments are in (0.2) | Staging's secrets and its first deploy (0.2) |
| 1. Remove G3 from the platform | Done | Nothing |
| 2. Tenancy core | Done; gateway request and API abuse limits added | Nothing |
| 3. Team-scoped apps | Compact, field-versioned Scouting paths added; per-team file quotas, oldest-file fallback toward 90%, and multipart upload safeguards added. Implemented in this branch: all apps including Scouting use the shared helpers and isolation tests; Scouting rejects expired or mismatched submissions and opens the next TBA form with atomic assignments, forward-only progression and draft preservation | Release and staging verification |
| 4. App library and dashboard | Team-wide cleanup or keep-files policy, storage usage, file downloads, threshold warnings and verified Scouting season export/reset added; in progress: the app library with full manifests (settings, plugins, seed, delete and export hooks), subscriptions, export before switching off, grace-period delete, Slack notes to admins, the gateway's check, Portal from subscriptions, the team's log of big settings changes, and the dashboard's Apps, Appearance, Sign-in and Integrations pages (Slack is connected on Integrations) | The "Done when" check on staging (needs 0.2). A setting for one app stays in that app, so there are no per-app settings forms on the dashboard (decided 10 October). Release verification (the decisions of 15 October are done: Attendance's own pages, Portal's front door, and members, kiosks and the account page on Portal) |
| 5. Live demo | In progress: the demo team (9999), sign-in by picking a role, sample data in every team-scoped app, the nightly reset at midnight Eastern, the gateway's guard (blocked routes, no uploads, a rate limit, only words the demo has) and one `TextField` for every app that offers safe text in the demo | The "Done when" check on staging |
| 6. Creators' portal | Not started | All of it |

### What landed


| Change | Roadmap step | Pull request |
| --- | --- | --- |
| Plan for a single-team self-hosted China adaptation: DingTalk Enterprise Internal App integration (two-step OAuth + org check, missing-email handling, Day-1 IP-whitelist smoke test, Custom Group Robot webhooks with HMAC-SHA256 signing, batched DMs, KV token caching) and Mainland China e-commerce improvements in Orders (Taobao/Tmall/1688/JD link & share-text parsing, product key normalization, CNY `¥`/`￥` input, CJK search tokenization, Chinese courier tracking). See [dingtalk-and-cn.md](dingtalk-and-cn.md) | Beside the phases: self-hosted China adaptation (CN.0 to CN.9, planned) | This PR |
| One address per team: every app is a path on its team's address, `1648.frcgearbox.com/orders` (sign-in `/id`, FTC `ftc12345.frcgearbox.com/orders`, staging `1648-dev.g3robotics.com/orders`), each app's API at `/<app>/api` (replacing `/api/~<app>`). One origin per team, so nothing in the browser is shared with another team; a team's own app stays on a host of its own (`<slug>-external-<number>`). The old one-host-per-app form (`1648-orders`) gets a notice page that carries a kiosk's token and unsent drafts to the new address, a service worker that removes itself for an installed app, and a 308 for everything else; a WebSocket upgrade (an edge box's link) is answered at the new address, and the edge agent and the pit log downloader rewrite an old address themselves | Hosting decisions (addresses), 2.3, 2.4 | This PR |
| Network only records the sites each device uses once a team's admins switch on **Record sites** (Controls), off by default; switching it off deletes them, and the box stops sending them. The privacy policy and terms say so, and Portal's Edge boxes doc says what each service needs from a box | Edge E.8, E.9 | This PR |
| Edge has no app of its own: edge boxes are switched on on the team's Integrations page, and its Boxes and Add a box pages are in the team home's Admin. Edge's address only answers boxes; its pages go to Boxes | Edge (beside E.7) | This PR |
| A tenth app, **Network**: Edge's network pages (usage, sites, devices, blocking), the shop drive and door sounds move into it, with its own worker and database; each team's history is copied from Edge by itself. Its services run on the boxes chosen on its Admin page, and boxes send it their data through Edge. Edge is now only for managing boxes | Edge E.7 | This PR |
| Shop and Orders own printing and part lookup on the team's edge boxes: admins choose the boxes on Shop's new Printers page and Orders' Admin page; printing can run on several boxes, with every box's printers on Shop's new Print page. Edge's Print and Printers pages are gone. App workers reach their services through `edgeService()` in `@g3/auth` | Edge E.6 | This PR |
| Edge: apps list the services they run on edge boxes in their manifests, and admins choose which boxes run each one, with its options (network ports, the door switch's input, the speaker), on the app's page with a shared picker that flags boxes lacking what a service needs; Edge's five are on its new Services page for now. The main box is gone: each team's was given every service | Edge E.5 | This PR |
| Edge: the agent on a box is a supervisor. Network, printing, part lookup, the drive and door sounds are services it downloads (a few hundred KB each, published at each deploy) and runs as their own processes, restarted if they stop and taken back to the version before if a new one keeps failing; they update with each release by themselves. Each box reports its hardware, and the Boxes page shows it with the services running | Edge E.4 | This PR |
| Edge: a team adds any number of boxes from the new admin-only Boxes page, each with one command on the box that installs the agent (from a private R2 bucket, published at each deploy) and pairs it with a one-time code; boxes update from the same page and go back to the old version if the new one doesn't start. Each box has its own key, link and status, and the team's main box runs Edge's features until apps run their own services. The plan for boxes and services is now `docs/roadmap/edge.md` | Edge E.3 | This PR |
| Teams can switch on email and password sign-in (Portal's Admin → Sign-in, off by default): members add a password on their Account page, people can sign up with email on a team with sign-up without chat, and anyone can reset a forgotten one, each after entering a code emailed to the address (Cloudflare Email Service). G3ID stops sending at its own limit so the account never passes the 3,000 emails Workers Paid includes, and the console's Cloudflare page shows Email Sending's count and G3ID's | 2.5 | This PR |
| FTC teams: sign-up asks FRC or FTC; a team's id is its program and number (`frc1648`, `ftc12345`), unique per program, with FTC addresses at `ftc<number>-<app>`; teams from before are asked once by an admin, and an FTC one moves to its `ftc` id in every app (each manifest's new `move` hook, then ID, then the platform; retried hourly), its old addresses redirecting pages and passing API calls on until an FRC team takes the number; operators can change a team's program | 2.7, 2.8 (teams change program: "What this changed in the plan") | This PR |
| Admins can disable automatic capacity deletion team-wide and block excess uploads instead; effective-mode warnings stay deduplicated, failed policy reads preserve files, and changes are logged and announced | 4.5 | This PR |
| Capacity cleanup continues from six-month-old files into the oldest remaining files, including recent ones, to target 90%; warnings, Storage and Pit controls explain the fallback | 3: storage safeguards; 4.5 | This PR |
| Storage adds Scouting game-year review, explicit selection of unlinked items, actual-file archives, saved-backup verification and conditional season reset; reusable setup, other years and new/changed data stay | 4.5 | This PR |
| New Scouting drawings and auton trajectories store bounded coordinates against a shared field; legacy images stay readable, image URLs render SVG, and backups include raw paths plus the field | 3: Scouting storage | This PR |
| Portal adds admin Storage with usage, cleanup status and actual-file archives; warnings at 90/95/100 rearm only below 85%, separate from cleanup summaries | 4.5 | This PR |
| Shop, Scouting and Pit enforce file caps with oldest-first cleanup targeting 90%: files over six months old go first, then the oldest remaining files, including recent ones, as needed. Admin notices are batched; text reports and auton steps remain. Multipart safeguards and the 2 MiB ordinary request limit bound abuse | Phase 3: storage safeguards | This PR |
| Gateway throttles requests before downstream work, with per-IP API, mutation and costly-route limits and a shared API ceiling; 429 responses include retry guidance and limiter failures fail closed. Native counters are approximate and do not cap gateway charges | 2.3 hardening | This PR |
| A team's admins can let people sign up with Google or GitHub instead of the team's chat (Portal's Admin → Sign-in, off by default). Those sign-ups pass a Cloudflare Turnstile check on ID's sign-up page, enter their full name and wait for an admin's approval | Beside the phases: confirmed 6 November 2026 (Hosting and stack decisions) | This PR |
| The operators' console has a Cloudflare page: the account's usage this month (Workers, D1, R2, KV, Durable Objects, Queues, Workers AI) against Workers Paid, an estimated bill, warnings at 80% of what's included, each zone's traffic and last day's security events, and each worker's deploys. Read with a read-only token kept on the platform Worker; operators only, and only from the console's own pages. Billing and Workers Logs are left out | 2.8 | This PR |
| The operators' console's Teams table shows each team's active members and, on a Count storage button, how much it keeps in R2 (each app's `storage` hook). A team's page no longer shows its members' names or emails, only counts: the member list opens on its own, with a reason, after a warning that the team's admins will see it. Portal splits the log in two: Operator Access (the team's details opened, with a docs list of what they hold, and changes) and Member Access (the member list opened) | 2.8 | This PR |
| The terms and privacy policy match the apps again and are in force (no longer drafts) (Edge's network data, every cookie, account deletion), with a General section, copyright complaints and the operator's address; sign-up records which version of the terms a team accepted (platform migration `0017`), and a team's owner accepts new terms on Portal's home after a material change | Terms and privacy | — |
| Gearbox is licensed AGPL-3.0-only (was MIT): every source file starts with its SPDX line and every package.json says it, every app's menu links its source code, checked in CI by `pnpm lint:license` (`--fix` adds them) | Part of 0.6 | — |
| The pit log downloader installs small: the setup steps clone only the released code (`public`) and the downloader's folders, and each release commits its status page built, so a laptop installs no build tools (about 8 MB instead of 160 MB) and `git pull` updates it | Pit log downloader: L.2 | This PR |
| Notifications are two types, Informational and Critical (migration `0016` makes Warnings Informational and joins each team's Warning settings into its Informational ones), and a team's admins send notifications to their own team from Portal's Notifications page, under the writer's name. Where they go (home page audience, chat channel) is set separately for Gearbox's and the team's own; only Gearbox's Critical ones are DMed. The console never lists a team's own | 2.8 (operators' console: notifications) | This PR |
| The operators' console has a Stats page: teams by status and new in 30 days, members (with mentors, online now, active in the last 7 and 30 days, joined in 30 days and awaiting approval) and how many active teams have each app on. Counts only, never who, leaving out the public demo; operators only. G3ID now notes when each member last used Gearbox (`last_seen_at`, from every app's `/auth/me`, at most once a minute), which team admins see as Last online on Portal's Members pages; the privacy draft says so | 2.8 | This PR |
| Orders' part lookup reads REV's product feed and any Shopify store's Storefront API itself, so most FRC vendors' links fill in without an edge box; the box is only asked for other sites (Amazon, McMaster, DigiKey), when the team has Edge. Catalog parts link to their price and stock history on VendorDiff | Edge as an optional provider ("Edge: boxes and the services apps run on them") | This PR |
| Docs for team admins at `docs.<platform>` (served by the platform worker, under the existing wildcard route): Getting started, the team's admin pages and every app, each with a setup checklist and how-tos. The pages are Markdown in each app's `docs/` folder, built at build time with broken links failing the build; every app's menu has a Help link to its part | Beside the phases: helps 4.5 (teams setting up their own apps) and E.9 (Edge's setup kit) | This PR |
| AdvantageScope's field and robot models download about a third the size (gzipped: built-in ones at build time, uploaded ones as they're stored) and are kept on the device by Pit's service worker, which asks for persistent storage, so a reload downloads them again only when the asset changed. Match logs opened there are kept on the device too (gzipped), and the log picker says which are on the device and how much the others download, and the Logs page saves AdvantageScope, the team's fields and robots and all the logs to the device ahead (on the hotel's wifi, before matches), so AdvantageScope opens with no connection | Pit log downloader: L.5 | This PR |
| Report a problem: every app's menu sends a problem or an idea to the platform, which posts it as a public issue on Gearbox's GitHub (no GitHub account needed) and DMs the reporter when it's closed; a daily Claude task's instructions for issues a maintainer marks `ai-ready`. See [issues.md](issues.md) | Outside the phases: reporting problems | This PR |
| Scouting match forms never lose a scout's work: answers and drawings are kept on the device as they're written, a bar counts down before the form moves on (with up to three 30-second extensions), a report that missed the move is offered above the next form and lands on its own match marked late (`late_window_seconds`, 10 minutes by default; migration `0036`), and a sent report shows a done screen with the next match until it starts. See [deadline validation](scouting-form-deadlines.md) | Phase 3: Scouting match integrity | This PR |
| AdvantageScope in Pit: AdvantageScope Lite (the stable v26.0.2 release, a submodule with a small patch) at Pit's `/scope/`, unchanged to look at. Open Log lists the team's match logs, and each log on the Logs page opens there; its preferences and layout are the team's, kept by Pit; mentors upload fields and robots for the whole team and remove them on the Logs page. Connecting live to a robot doesn't work from a hosted page | Pit log downloader: L.5 | This PR |
| Scouting opens the next TBA form immediately after saving, capped at one match ahead of the shared current match without a start-time submission gate. Assignments are atomic and validate current lineups; automatic advancement cannot move backward. Drafts survive schedule failures and device clock changes; extended deadlines reopen empty forms. See [next-match validation](scouting-next-match-validation.md) | Phase 3: Scouting match integrity | This PR |
| Scouting match forms show the cutoff time and countdown, clear answers and drawings on expiry or assignment changes, and reject stale match/team submissions, including uploads that cross the cutoff. Pit drafts remain independent. See [deadline validation](scouting-form-deadlines.md) | Phase 3: Scouting match integrity | This PR |
| Discord beside Slack: a team connects one or the other on Integrations (or at sign-up, where adding the bot also makes the founder its first admin); members sign in, sign up and link with Discord, if they're in the team's server; every DM and channel post (Orders' approvals, Shop's releases and summaries, Schedule's reminders, Scouting's service alerts, notifications, admins' alerts) goes out on whichever the team uses, through one chat layer in G3ID and one message format; channel pickers, sign-in methods, the members list, the account page and page text follow the team's chat; a Discord link on Portal. [Plan](discord.md) | Beside the phases: confirmed 16 October 2026 (Hosting and stack decisions) | This PR |
| Scouting combines the Competition overview and zero-rating fixes with report filters, prediction reliability and isolated credentials. One seconds-based advance delay defaults to 120 seconds and preserves saved values. See [combined validation](scouting-merged-validation.md) | Phase 3: Scouting integration | This PR |
| Scouting reserves legacy deployment API keys for their original team. Other teams use their own saved credentials; configuration status and event validation enforce the same rule. See [credential isolation](scouting-api-key-isolation.md) | Phase 3: Scouting credentials | This PR |
| Scouting separates match and pit forms and adds report-type filters and sorting. Analysis uses named competitions across statistics, auto paths and comparisons; public TBA names are cached while manual names remain private to their team. See [validation](scouting-report-validation.md) | Phase 3: Scouting report organization | This PR |
| Scouting automatically advances two minutes after a match finishes by default. Teams customize the delay in Admin; assignments and report links use the same TBA-based selection, independently of predictions. [Validation](scouting-match-advance-validation.md) covers timing, permissions and saved settings | Phase 3: Scouting match timing | This PR |
| Scouting's prediction page loads local points and history independently of Statbotics. Requests have bounded waits, shared public match caching and short failure caching; live single/combined pick validation remains mandatory. Errors name the active event and distinguish missing events from server failures. [Validation](scouting-prediction-validation.md) covers outages, timeouts and preserved balances | Phase 3: Scouting prediction reliability | This PR |
| Scouting's inline mobile maps expose labeled Undo and Clear, with larger controls and no toolbar covering the drawing. All three canvas editors handle canceled and secondary pointers, auto-route clearing is undoable, and phone fullscreen preserves the field's proportions. [Mobile validation](scouting-mobile-validation.md) covers all pages and mouse/touch drawing workflows | Phase 3: Scouting mobile usability | This PR |
| The pit log downloader moved into the repository (`devices/pit-log-downloader`), with its team number, Drive folder and paths in a settings file instead of the code, so any team can run it on Linux, Windows or macOS. Its status page is now React from the shared Gearbox parts, in the built-in colors with light and dark mode | Pit log downloader: L.1 | This PR |
| Pit's checklist archives page is Archives, and its new Logs page pairs the team's log downloaders: setup steps for each system, a 6-digit pairing code, and each downloader's own key for Pit's API. The downloader needs no settings file, does nothing until it's paired, and takes its team's Team Appearance from Pit | Pit log downloader: L.2 | This PR |
| Match logs live in Pit: the downloader uploads them (in parts) to R2 instead of Google Drive, and Pit's Logs page lists, downloads and deletes them | Pit log downloader: L.3, L.4 | This PR |
| The team's admins see the operator access log, as the privacy policy draft already promised: Portal's Operator Access page lists each time an operator opened the team's member list, handed over its ownership or suspended or reactivated it, with when and the reason given, but not which operator | 2.8 | This PR |
| ID only signs people in: each member's Account page (sign-ins, kiosk PIN) and the admins' Members and Kiosk Devices pages moved to Portal, ID's old addresses redirect, signing in or linking a sign-in lands on Portal, and ID is no longer a tile on Portal or in the All Apps menu. Status badges show only Pending and Rejected | 4.5 (decisions of 15 October) | This PR |
| A team's name is the one in its Team Appearance: saving a new one renames it in G3ID and the platform's registry (the console, ID's sign-in page, the gateway's lookup). Every app sends a signed-out visitor straight to sign in, the sign-in app is called "ID", and ID's sign-in pages link to the platform's team finder ("Not team N? Find your team") | 4.5 (decisions of 15 October) | This PR |
| Attendance is its own app: Leaderboard, a new My Attendance page (your hours, place, meetings, streak and visits), QR Codes (the displays and how to set up a shop screen) and Admin, under the shared bar; G3ID's Leaderboard and Attendance pages redirect there, and Portal and the All Apps menu list it. A QR display that can't get a new code says why (no connection, signed out, not an admin), retries, and hides its code once it's too old to scan; the displays fit the screen without scrolling | 4.5 (decisions of 15 October) | This PR |
| The public demo: team 9999 with no sign-in (pick student, mentor or admin), sample data in every team-scoped app, reset every night at midnight Eastern by the platform's hourly cron, and a gateway that refuses typed text, uploads and anything that reaches outside the platform, with a rate limit per visitor. Every app's text boxes are one `TextField` in `@g3/ui`, which offers safe text to pick on the demo's pages | 5.1 to 5.7 | This PR |
| Scouting team isolation completed: 27 private tables, preserving migration, scoped Drizzle queries, team roles and files, prediction/OCR integrity, per-team cron and full isolation tests. Platform exposes Scouting to every team with seed, export and D1/R2 deletion hooks | Phase 3: Scouting | This branch |
| `pnpm staging:copy-team`: copies G3's data from production into staging (only the site team's, for the privacy draft), leaving out sessions, codes, kiosks, encrypted settings and files, so releases and migrations can be rehearsed on real data | 0.2, and the cutover's "rehearse on staging with a copy of production data" | This PR |
| Staging in the repo: every worker's `[env.staging]` (written by `pnpm configure` from production's), a staging build switch with a banner on every page, addresses at `<label>-dev.g3robotics.com`, one deploy workflow (migrations, workers, gateway) for staging from `main` and production from each release on `public`, replacing Cloudflare's Workers Builds, and `pnpm staging:create` for staging's resources. The production gateway keeps only G3's retired addresses on g3robotics.com | 0.2 (the secrets and first deploy are left) | This PR |
| Orders' default sales tax rate is a team setting on its Settings page: the 8.9% a new order's tax started at was still fixed in the Carts page. It's now G3's row (migration `0020`), and a new team starts at 0% | Phase 3: Orders (a setting left in code) | This PR |
| Inventory, a new app: what a team owns, where it's kept (a tree of locations) and what's in use on a robot, with check out and check in, vendor listings tied to Orders' catalog, merge and split, and a history per entry. Its fields, locations, robots and subsystems are a team's own: made on Settings or loaded from a setup file, with none in code or migrations. Orders can put received parts into it, required or not by a team setting | Built to the Phase 3 pattern from the start: tenancy sheet settled, settings out of code, a starter file in place of the seed hook (4.3) | [#154](https://github.com/midtownrobotics/Gearbox/pull/154) |
| App library: a manifest per app, which apps each team has on (`team_apps` on the platform), seed hooks on switching on, 90 days' grace then delete on switching off (a daily cron), the gateway's "not enabled", Portal from subscriptions, and the team's admin pages on its home (Apps, Appearance and Slack, the last two moved from G3ID). Teams already here keep every app; new teams start with none | 4.1 to 4.4 (no export), 4.6, 4.7, part of 4.5 | [#163](https://github.com/midtownrobotics/Gearbox/pull/163) |
| The team dashboard's Sign-in and Integrations pages: each app with settings answers `GET`/`PUT /api/team-settings` (`teamSettingsRoutes` in `@g3/auth`: values by manifest key, checked by type, editors from the manifest, logged, and what its integrations are). The Integrations page shows whether Slack, the edge box, Onshape and Share-A-Cart are connected and where to set each up. Admins choose which sign-in methods (Google, GitHub, Steam, kiosk PINs) the team allows; Slack is always on | 4.5 | This PR |
| Manifests in full: each app's settings (type, default, who edits it and where), optional plugins (Scouting's engagement modules) and an export hook. Each app with team data answers `GET /api/internal/teams/:id/export` (secrets left out), and the Apps page offers it as a download before switching an app off. Every admin gets a Slack DM when an app goes on or off. The team's log now records big settings changes in any app (Team Appearance, Slack, and each app's team settings: which fields, never values), sent through G3ID | 4.1, 4.4, part of 4.5 | This PR |
| Workers test setup and baseline tests for every worker | 0.1 | [#128](https://github.com/midtownrobotics/Gearbox/pull/128) |
| One auth middleware in `packages/auth` | 0.3 | [#128](https://github.com/midtownrobotics/Gearbox/pull/128) |
| One site config for domain, team and branding, with `pnpm configure` writing the generated values | 0.4, 1.5, most of 1.1, part of 1.4 | [#128](https://github.com/midtownrobotics/Gearbox/pull/128) |
| Attendance on D1, with production history copied and verified | 0.5 | [#133](https://github.com/midtownrobotics/Gearbox/pull/133) |
| MIT license, and draft terms and privacy policy in `docs/legal/` | Part of 0.6 | [#132](https://github.com/midtownrobotics/Gearbox/pull/132) |
| Each app's Worker serves its page and `/api`, behind one gateway on `*.g3robotics.com`; Pages retired | Most of 2.4, the start of 2.3 | [#138](https://github.com/midtownrobotics/Gearbox/pull/138), [#140](https://github.com/midtownrobotics/Gearbox/pull/140) |
| `apps/admin` and `workers/api` stubs removed | Rest of 0.6 | [#142](https://github.com/midtownrobotics/Gearbox/pull/142) |
| Teams in G3ID: a team on every account, kiosk, PIN and Slack code, and PINs unique within a team | 2.1, 2.2 | [#142](https://github.com/midtownrobotics/Gearbox/pull/142) |
| Team-aware gateway: team-number addresses, sessions and Origins kept to their team, identity headers; pages call other apps' APIs at a relative `/api/~<app>` | 2.3, most of 2.4 | [#142](https://github.com/midtownrobotics/Gearbox/pull/142) |
| Sign-in per team on `<number>-id`, with provider callbacks on `id.<domain>` and the team in the sign-in's state | 2.5 | [#142](https://github.com/midtownrobotics/Gearbox/pull/142) |
| Slack per team: workspaces connected from G3ID's admin page, tokens encrypted, commands and events routed by workspace | 2.6 | [#142](https://github.com/midtownrobotics/Gearbox/pull/142) |
| Team sign-up on the platform Worker: details, Slack, and the founder's code; the team registry; other teams' addresses on frcgearbox.com | 2.7 | [#142](https://github.com/midtownrobotics/Gearbox/pull/142) |
| Old `api.<app>` addresses retired (410 with the new address); Onshape webhook re-registers on save; time zone dropped from sign-up | Rest of 2.4, 2.7 | This PR |
| Local development through the gateway: every team's addresses on `*.gearbox.localhost:8796`, with links and sign-in kept local | 2.9 | This PR |
| Team context per page: names and links from the team's appearance settings, addresses from the page's team, no `%SITE_*%` placeholders | 2.10 | This PR |
| G3 removed from what users see: sign-in pages, messages, Scouting's logo, share image and colors, tab icons; README rewritten | 1.1, 1.3, 1.4, 1.6, 1.7 | This PR |
| G3 moved to its frcgearbox.com addresses (`1648-<app>.frcgearbox.com`); its g3robotics.com app, sign-in and console addresses retired (410) | G3's cutover, early | This PR |
| Operators' console on the platform Worker at `admin.<domain>`: an operator flag kept by the platform, teams and number reports, and tools to hand over, suspend or delete a team, with a 12-month access log (renumbering, also built then, was removed in Phase 3) | 2.8 | This pull request |
| A version per app, changelogs, and a `main` to `public` release flow | Part of 0.2 | [#128](https://github.com/midtownrobotics/Gearbox/pull/128), [#129](https://github.com/midtownrobotics/Gearbox/pull/129) |
| Shared navbar, light and dark mode, one color scheme | Groundwork for 1.3 | [#126](https://github.com/midtownrobotics/Gearbox/pull/126), [#127](https://github.com/midtownrobotics/Gearbox/pull/127) |
| Phase 3's shared pieces in `@g3/auth`: the request's team, team-scoped query helpers and members with roles; the tenancy lint in CI and the two-team isolation harness. Skill Tree is the first team-scoped app: a team on its tree set, students from the member list, and its isolation test | Phase 3: shared pieces, Skill Tree | This PR |
| Pit team-scoped: `team_id` on its tables, settings keyed by team, the team number from the team, the platform's Blue Alliance and Nexus keys for every team, and an isolation test | Phase 3: Pit | This PR |
| Deleting a team (operators' console) deletes its data in every team-scoped app first (each app's `DELETE /api/internal/teams/:id`, over service bindings; nothing else is deleted if one fails), then in G3ID; Shop also deletes its R2 files and Onshape webhook, Edge its box key and link. Orders' Share-A-Cart tokens are encrypted. Team renumbering removed from the console (and the terms draft) | Fixes 2.8 for Phase 3 | This PR |
| Portal: G3's bundled logo removed; the public-site tile shows the team's logo from Team Appearance, or a globe | Phase 3: Portal | This PR |
| Edge team-scoped, one box per team (E.1, E.2): `team_id` on its 11 tables and a new `edge_boxes`, each box's own key (made by admins on the Edge Box page, stored hashed), a link per team, a nightly rollup per team, days in the box's own time zone, Orders' lookups and Shop's printing on the member's own team's box, and an isolation test | Phase 3: Edge (E.1, E.2) | This PR |
| Shop team-scoped: `team_id` on its 15 tables, its R2 files under `teams/<team>/` (G3's copied once by a script), each team's own Onshape keys and webhook (encrypted, the team found by the address an event comes in on), release and summary posts on the team's own Slack through G3ID (`sendTeamMessage`), and an isolation test over D1 and R2 | Phase 3: Shop | This PR |
| Orders team-scoped: `team_id` on 16 of its 17 tables (the lookup cache stays shared), keys unique within a team, every query kept to the team; each team's own copy of the starter parts catalog; the team's currency and fiscal-year start as settings, with dates in each viewer's local time (no team time zone); Share-A-Cart connected per team; approval DMs on the team's own Slack through G3ID (`sendTeamDM`); part lookup refused, not broken, for teams without an edge box; an isolation test | Phase 3: Orders | This PR |
| Inventory team-scoped: `team_id` on its nine tables, every query (its stock SQL included, moved to Drizzle) kept to the team, deliveries from Orders in the member's own team, and an isolation test | Phase 3: Inventory | This PR |
| Attendance team-scoped: Drizzle with the team helpers, `team_id` on its tables, the team's members for the leaderboard, per-team school year and auto sign-out settings (edited on G3ID's Attendance admin page), and an isolation test. Its kiosk and confirm pages use the shared colors and fonts | Phase 3: Attendance | This PR |
| G3ID's admin routes, member lists and name lookups kept to the caller's team (another team's admin could list, promote or delete any account and revoke any kiosk); a member can only unlink their own sign-ins; G3ID's own two-team admin isolation test | Fixes 2.2 and 2.5; groundwork for Phase 3's isolation tests | [#155](https://github.com/midtownrobotics/Gearbox/pull/155) |
| Slack sign-in and link codes unique within a team, not across the table, with expired codes cleared and a taken code drawn again (they had begun to collide, failing sign-ins) | Fixes 2.6 | [#153](https://github.com/midtownrobotics/Gearbox/pull/153) |
| Edge box reached over its own WebSocket (a Durable Object) instead of a Cloudflare Tunnel; live online clients and box addresses | Edge E.0: the box link that lets any team's box connect without a tunnel | [#151](https://github.com/midtownrobotics/Gearbox/pull/151) |
| Optional Scouting engagement with configurable points label, predictions, combined picks and standings; neutral prediction language | Part of 1.6; groundwork for 4.1 and 4.5 | [#143](https://github.com/midtownrobotics/Gearbox/pull/143) |
| Editable team appearance, reset to defaults, and editable/hidden portal resource links | Part of 1.3 and 1.4 | [#134](https://github.com/midtownrobotics/Gearbox/pull/134) |
| Skill Tree rebuilt on the shared app pattern: a React frontend in place of the Firebase-shaped shim, the shared navbar, palette, fonts and dark mode, and mentors taken from G3ID roles. Its trees are now a team's own content: a tree set that is loaded from a file (the default set on first use) and edited in the app. Its student list is G3ID's accounts. Earlier progress was cleared | Phase 3 for Skill Tree: tenancy sheet, settings out of code, frontend rewrite, and a stand-in for its seed hook (4.3). Part of 1.3 | [#144](https://github.com/midtownrobotics/Gearbox/pull/144) |

### What this changed in the plan

- **Internal names stay.** The team decided that `@g3/*` packages, the `G3ID` binding, and cookie and database names are not branding, and none of them are renamed in this roadmap. Step 1.1 covers only what users see, and the cookie rename (1.2) is dropped: in step 2.5 the `g3_session` cookie keeps its name and only moves to the frcgearbox.com domain.
- **One team per account.** A user belongs to exactly one team, held as `team_id` on the user row. There is no memberships table, and `is_admin`, `is_mentor` and `status` stay on the user as they are today (steps 2.1, 2.2).
- **The site config is the bridge to team records.** It is compiled into each app today, so one build serves one team. Step 2.10 replaces it with team context resolved on each request.
- **Releases shape deploys.** `staging` deploys to staging and `public` to production (0.2). An approved variant goes live with the next release (Phase 6).
- **Operator tools live in the platform, not G3ID.** The operator flag, the console's API and its log are the platform Worker's, with the console in the platform app at `admin.<domain>` (step 2.8). G3ID only carries out what touches its accounts, through internal routes.
- **Changesets apply to everyone.** A variant's pull request needs one, like any other change to an app (6.4).
- **One app-level role list is gone before Phase 2.** Skill Tree kept its own list of mentors. It now uses the mentor and admin roles from sign-in, so step 2.2 has one less place to map roles from. Scouting's strategy admins are the list still left.
- **A ninth app, Inventory.** It wasn't in the plan. It's a core app like Orders, built the way Phase 3 leaves an app: every table is one team's data with no key that is unique across teams, and nothing about a team is in code. It adds one production database and one Worker, which the plan's limits have room for. Orders reaches it over a service binding as an optional neighbor, the same rule as for Edge: Orders works without it.
- **App content is loaded, not migrated.** Skill Tree's default trees are a file that goes through the same loader as a team's own file, the first time the app is opened. No migration holds content. That first-use load is what the seed hook (4.3) replaces, and it is the pattern for the other apps' starter data.
- **Edge is for every team, not only G3.** Edge was planned as G3's single-team app because each box needed a Cloudflare Tunnel set up by hand on G3's account. The box now opens its own WebSocket to the edge Worker, so another team's box needs only an address and a key, and nothing on Cloudflare per team. Edge becomes an optional app any team can subscribe to and pair its own box with. Its plan is the section "Edge: an app any team can run", which replaces "Edge: G3's single-team app"; Phase 3's Edge row, the Durable Object decision and the privacy notes change with it.
- **Boxes run services that belong to apps.** Edge had one box per team and one agent with every feature built in, on Edge's own pages. G3 runs three boxes (the shop box, the laser, the router), and features couldn't be worked on apart. Decided 30 November 2026: a box starts blank and runs a supervisor; each app lists its services in its manifest, and admins choose on the app's Admin page which boxes run them; the supervisor downloads each service as its own bundle (from the start, not one binary first) and runs it as its own process; app workers call a service, not a box, and the edge Worker merges or routes across boxes. Edge becomes admin-only box management. Its network pages, the shop drive and door sounds move to a new Network app (the drive and door sounds get their own app later). The old steps E.3 to E.9 are renumbered and reshaped in the Edge section.
- **The SDK doesn't take the user from headers alone.** The plan said the SDK reads the gateway's identity headers. It reads the team from `X-Team-Id`, but still confirms who is signed in with G3ID (as `@g3/auth` already did), and counts a session only on its own team's addresses. Trusting `X-User-Id` alone would save one call per request, but then a worker reachable without the gateway (a `workers.dev` address left on by mistake) would let anyone claim to be anyone. The plan also had the SDK as its own package, `packages/platform`; it went into `@g3/auth` instead, since every worker already imports that for sign-in, and G3ID and the Platform worker stay separate services.
- **Each team gets its own copy of the parts catalog.** The plan had Orders' seeded catalog as shared reference data, with a team's edit making a copy for that team. Orders instead keeps the FRCDesign parts once as a starter and copies them to a team the first time it opens Orders: every catalog query is then an ordinary team query (the lint and isolation test check it like any other table), where shared rows would have needed copy-on-write in every catalog read, edit, category move and delete. The copy is about 2 MB per team in D1, about 400 MB for 200 teams, well inside the 10 GB a database can hold. The decision's effect is the same: a team's edits and prices stay with it. What it costs: a later fix to the starter (a script-generated relink like migration `0012`) has to update each team's copy too, and should only touch parts still as the starter had them, as `0015` does.
- **Apps send Slack messages through G3ID.** The decision was that apps ask G3ID for a team's Slack installation. They ask G3ID to send the message instead (`sendTeamDM` and `sendTeamMessage` in `@g3/auth`, G3ID's `/internal/teams/:id/slack/dm` and `/slack/message`), so a team's bot token never leaves G3ID. Orders and Shop use them; Scouting will.
- **Per-team secrets live in each app's own database.** The plan had them in the platform database. Shop keeps a team's Onshape keys in its own team-keyed settings, encrypted with its own `SECRETS_KEY` (the helper, `encryptSecret`, moved from G3ID into `@g3/auth`), following the 6 October decision that each app keeps its team settings in its own D1. Slack tokens stay in G3ID.
- **The app library is code, not a table.** The plan had an `apps` table filled from the manifests at deploy. The platform Worker imports every app's manifest instead (`src/registry.ts`), so the library is whatever was deployed, with nothing to keep in step. A table can come back with Phase 6's variants if they need one.
- **Settings and secrets stay in the apps.** Step 4.2's `team_settings` and `team_integrations` aren't built: following the 6 October decision, each app keeps its team's settings in its own D1 (secrets encrypted with its own `SECRETS_KEY`). The platform keeps only the registry, subscriptions and the team's log. Each app also edits them on its own pages: a setting that applies to one app is never on the team's home (decided 10 October).
- **The dashboard is Portal's `/admin`.** The team's home is Portal, so its admin pages are Portal pages too, calling the platform's API through the gateway's `/platform/api` and G3ID's through `/id/api`. A separate dashboard app on the same host would have clashed with Portal's assets and dev server.
- **Teams already on the platform keep every app.** Before the library every team had every app, so migration `0005` switches all of them on for existing teams; a team that signs up after it starts with none. Scouting is offered to every team after the team-scoping changes in this branch.
- **A feature that needs another app is left out while that app is off.** The gateway closes a switched-off app to people, and pages leave out what depends on one (`useAppOn` and `appOn` in `@g3/ui`): Shop's printing without Edge (Orders' part lookup asks anyway: REV and Shopify stores don't need the box, and other sites say they need an Edge box), Orders' receiving into Inventory without Inventory, Inventory's catalog, Request buttons and request links without Orders, and Attendance's tile on Portal without Attendance. Orders' Settings page leaves out its Inventory setting while Inventory is off. Workers can ask too (`teamHasApp` in `@g3/auth`, through G3ID): Orders never requires an Inventory place while Inventory is off. One app can still reach another over a service binding; the pages just stop asking.
- **FTC teams, and teams change id once.** The platform was for FRC teams, a team's id was `frc<number>` and it never changed (renumbering was removed in Phase 3). FTC teams sign up too now, so a team's id is its program and number (`frc1648`, `ftc12345`), unique per program (FRC 254 and FTC 254 are two teams), and an FTC team's address is `ftc<number>.<platform>`, its apps at paths there. Teams that signed up before were all `frc<number>`; each is asked once, by an admin, which program it's in, and an FTC one moves to its `ftc` id. A move is like deleting a team, in reverse: every app with a `delete` hook has a `move` hook (`POST /internal/teams/:id/move { to }`: its rows, its R2 files and the keys that name them, Shop's Onshape webhook, Edge's box link), run until it's done, then G3ID's, then the platform's own rows (`workers/platform/src/moves.ts`, `team_moves`), retried hourly if one stops; the team's addresses are closed while it runs. Afterwards the old addresses redirect pages and pass API calls on (devices and webhooks keep working) until an FRC team signs up with the number. A team's number still never changes. Apps that only make sense for FRC (Scouting's and Pit's FRC data sources) stay as they are for now (decided 11 November).
- **Apps need the team's members with their roles.** Skill Tree's students are G3ID's accounts that aren't mentors, but G3ID's list of accounts carries no roles, so Skill Tree works out who the mentors are from sign-ins. The member list that apps read should include each member's role. This is added to the platform SDK's list in Phase 3. Done in Phase 3: `@g3/auth`'s `teamMembers` reads G3ID's member list with roles, and Skill Tree's `mentors` table is gone.

## Where the codebase started

This is the baseline from 3 October 2026, before any roadmap work. The Progress section shows what has changed since. Every layer assumed one team: one domain, one Slack workspace, one user list, and about 90 tables with no team column.

| Area | What is single-team today | Where |
| --- | --- | --- |
| Domain | `g3robotics.com` is hardcoded in 67 files (143 lines): CORS allowlists, the redirect check, the cookie domain, `.env.production`, Wrangler routes | every worker's `src/index.ts`; `workers/g3id/src/lib/redirect.ts` and `cookie.ts` |
| Users and roles | One global user list. `is_admin` and `is_mentor` are columns on the user. Emails are unique globally. PINs are 3 digits and unique globally, so 1,000 at most | `workers/g3id/src/db/schema.ts` |
| Sessions | Cookie `g3_session` on the parent domain. KV maps a session to a user ID and nothing else | `packages/auth`, `workers/g3id/src/lib/session.ts` |
| Auth in app workers | Seven workers each carry their own copy of the "ask G3ID who this is" middleware | `workers/*/src/middleware/auth.ts` |
| Slack | One workspace ID and one bot token in env. Sign-up is Slack-only | `workers/g3id/wrangler.toml`, `lib/slack-code.ts` |
| Data | Seven D1 databases, one per worker. Attendance keeps its data in a Firebase project (`g3-attendance`) instead | migrations; `workers/attendance/src/firestore.ts` |
| Hardware | One edge box: singleton rows (`CHECK (id = 1)`), one agent URL, one shared key | `workers/edge` |
| Deploys | Workers by hand with `wrangler deploy`. Frontends through Cloudflare Pages, one project per app. CI only lints, type-checks and tests | `.github/workflows/ci.yml` |
| Tests | Only `devices/edge-agent` has tests (10 files). No worker has any |  |

### Team settings that live in code or config

These are the items to pull out into per-team data.

| App | Setting | Where it lives now |
| --- | --- | --- |
| Pit | Team number, event key | `TEAM_NUMBER` and `EVENT_KEY` vars in `wrangler.toml` |
| Scouting | "Our team" is `frc1648` in match logic; `relationTo1648` in the API; "BoyleBucks" game name; strategy admins by email | `workers/scouting/src/index.ts`, `apps/scouting/src` |
| Portal | The app list, public site, Slack, TBA, Statbotics, GitHub and Instagram links | `apps/portal/src/plugins/home/home-page.tsx` |
| Skill Tree | All tree content, 60 KB of it | `apps/skill-tree/data/trees.js` |
| Shop | Two Slack channel IDs seeded by migrations; Onshape company ID and API keys in env; R2 bucket `g3-bucket` | migrations `0008`, `0015`; `wrangler.toml` |
| Orders | Fiscal year start (July) in code; Share-A-Cart account; Slack bot token | `src/lib/fiscal.ts`, env |
| Edge | 50 GB cap seeded by migration; agent URL and key in env | migration `0001`, `wrangler.toml` |
| All | Logo `g3.png`, burgundy palette, Agency FB font, "G3" in every title and nav bar | `packages/ui/src`, each app's `index.html` and `nav-bar.tsx` |

### What is already in good shape

- Most of what you named as team data is already rows that mentors edit in the UI: Orders budget categories, yearly budgets, vendors, naming template and keyword rules; Shop processes and subsystems; Pit checklists; Scouting forms. These need a team column, not a redesign.
- Six of nine apps share the plugin layout, every worker is Hono, and six of the eight use Drizzle on D1. One pattern covers most of them.
- Workers already reach G3ID through a service binding, so there is one place to add team context.

### What will cost the most

- Scouting is one 3,255-line worker file and a 2,118-line `App.tsx`, with 31 tables.
- Skill Tree is plain JavaScript written against a Firebase-shaped shim.

## Target architecture

One gateway Worker answers every `*.frcgearbox.com` request. It reads the team and app from the hostname, checks the session and the team's subscription, and hands the request to that app's Worker.

```mermaid
flowchart TD
  B["Browser<br/>1648.frcgearbox.com/orders"] -- "every request to *.frcgearbox.com" --> G["Gateway Worker<br/>1. Read the team from the hostname and the app from the path<br/>2. Resolve session, the user's team and role<br/>3. Check the team subscribes to the app<br/>4. Forward with verified identity headers"]
  G --> I["G3ID Worker<br/>Accounts, sessions, teams, kiosks, Slack installs"]
  G --> P["Platform Worker<br/>App registry, subscriptions, settings, branding, submissions"]
  G -- "service binding, no public address" --> A
  subgraph A["App Workers, one for each app and each approved variant"]
    direction LR
    Orders
    Shop
    Pit
    Scouting
    SkillTree["Skill Tree"]
    Attendance
    Edge["Edge (with the team's own box)"]
    Variant["An approved variant"]
  end
```

App Workers have no public address, so the gateway is the only way in. It asks the G3ID and Platform Workers who the user is and what the team has switched on.

### Addresses

| Address | What it serves |
| --- | --- |
| `frcgearbox.com` | Public site, team sign-up, "Try the demo" |
| `<number>.frcgearbox.com` | Team home (app launcher) and the team admin dashboard, at the root |
| `<number>.frcgearbox.com/id` | The team's sign-in page (G3ID) |
| `<number>.frcgearbox.com/<app>` | One app for one team, its API at `/<app>/api`. Every page and API of a team shares one origin, so CORS isn't needed, and no team shares it with another |
| `<slug>-external-<number>.frcgearbox.com` | A team's own app on its own server ([connections.md](connections.md), planned): a host of its own, never a path on the team's address, so its pages never share the team's origin |
| `id.frcgearbox.com` | OAuth callbacks (and Slack endpoints, 2.6). One fixed host, because providers need a registered callback address; the team travels in the sign-in's state |
| `creators.frcgearbox.com` | Creators' portal |
| `admin.frcgearbox.com` | Your team's console: review queue, teams, app library. Served by the platform Worker; until G3's cutover also at `admin.g3robotics.com`, where G3's operators' session cookie is |

A team's address is its team number: its number for an FRC team, `ftc<number>` for an FTC team (`ftc12345.frcgearbox.com`, its Orders at `ftc12345.frcgearbox.com/orders`). No two teams in one program share a number. The first part of the path names the app (`/skill-tree`); anything else is the team's home. A hostname that is a number, or `ftc` and a number, is a team; platform addresses (`www`, `id`, `creators`, `admin`, `demo`) are other words, so teams need no slugs and no reserved list. A team's id everywhere is its program and number, `frc<number>` or `ftc<number>`.

### Identity

- **Each account belongs to one team.** The user row carries `team_id`, and roles stay where they are: `is_admin`, `is_mentor` and `status` (pending, active, rejected) on the user. A team's owner is recorded when team sign-up (2.7) is built. There is no memberships table. Emails and linked sign-ins stay unique across the platform, so someone who helps two teams needs a second account with a different email and sign-in.
- **Each team owns its sign-in environment:** which sign-in methods are allowed, how people join (invite link, its Slack workspace, admin approval), its Slack connection, its kiosks and PINs.
- **Platform operators are separate.** A flag the platform Worker keeps on G3ID accounts (its `operators` table), which no team role implies.
- **App code never sees the session cookie.** The gateway reads it, removes it, and passes verified identity (user, team, role, session type) to the app Worker over a service binding. App Workers have no public address of their own.
- **Kiosk PIN sessions belong to one team** and are refused on any other team's hosts.

### Data

- **One shared database per app, with a `team_id` on every team-owned row.** This keeps D1 and the current migrations. Queries go through a shared helper that cannot run without a team.
- **Three kinds of table,** decided per app: team data (has `team_id`), shared reference data that every team reads (TBA caches, the part-lookup cache, the base parts catalog), and platform data (teams, apps, subscriptions, submissions).
- **Files, keys and jobs carry the team:** R2 objects under `teams/<team_id>/`, KV keys prefixed, queue messages tagged, cron jobs looping over teams.
- **Per-team secrets** (Slack bot token, Onshape keys, Share-A-Cart tokens) are stored encrypted in the database of the app that uses them (Slack's in G3ID), with the key held as that Worker's secret (`encryptSecret` in `@g3/auth`). Done for Slack, Shop's Onshape keys and Orders' Share-A-Cart tokens.

### App library

- **An app is one Worker plus a manifest.** The Worker serves the built frontend and the API. The manifest declares slug, name, icon, roles, integrations it needs, a settings schema with defaults, and hooks to seed, export and delete a team's data.
- **Four levels of customization.** Settings need no code. Optional plugins inside an app are switched on per team. A variant is a separate library entry with its own slug, built by a team and approved by you. A single-team app is a variant that only its author team can run. It is still listed publicly, so other teams can read it and build their own from it.

## Hosting and stack decisions

Seven choices were confirmed on 3 October 2026, one more on 6 October, widened the same day to every team's box, the demo's rate limit on 15 October, Discord on 16 October, and Turnstile on 6 November. Everything else stays on the current stack.

| Decision | Confirmed choice | What it replaces |
| --- | --- | --- |
| Domain and addresses | `frcgearbox.com`, one level deep: `<number>.frcgearbox.com/<app>`, one origin per team (decided 2 December 2026, replacing one host per app, `<number>-<app>`, which the gateway redirects). A team's own app on its own server gets a host of its own, `<slug>-external-<number>` ([connections.md](connections.md)) | `<app>.g3robotics.com` and `api.<app>.g3robotics.com` |
| Certificates | The free certificate for `*.frcgearbox.com`, one wildcard DNS record, one wildcard route | A Custom Domain and its own certificate per hostname |
| Frontends | Each app's Worker serves its own built frontend (Workers static assets) behind the gateway | Nine Cloudflare Pages projects |
| Attendance storage | D1 | The Firebase project `g3-attendance` |
| Deploys | GitHub Actions (`.github/workflows/deploy.yml`): `staging` deploys to staging and `public` to production, migrations first. Decided 12 October 2026, replacing Cloudflare's Git integration (Workers Builds), which deployed each Worker on its own with no migrations step | `wrangler deploy` by hand and Pages Git builds |
| Variant apps | Reviewed pull requests merged into this repo | New |
| Staging address | Production's addresses with `-dev` on the first part, on g3robotics.com: `1648-dev.g3robotics.com/orders`, the platform at `dev.g3robotics.com` (decided 11 October 2026, after G3's cutover). One level deep, so the free certificate covers it, and a domain apart from production's, so they never share a cookie; G3's retired addresses there stay production's | New |
| Demo rate limit | Cloudflare's Rate Limiting binding on the gateway, 60 changes a minute per visitor on the public demo team only (confirmed 15 October 2026). Included in Workers Paid | New |
| Edge box link | A Durable Object (SQLite-backed, hibernating WebSockets) holds each edge box's connection, one object per team's box, on the existing Workers Paid plan. Confirmed 6 October 2026 for G3's box, then for every team that runs Edge | The Cloudflare Tunnel to `edge-agent.g3robotics.com` |
| Discord | Discord as a second chat service beside Slack: one Discord app (and a separate one for staging), a team connects Slack or Discord, members sign in with Discord OAuth. Free, no paid add-on, no new Cloudflare product (confirmed 16 October 2026). Plan: [discord.md](discord.md) | New |
| DingTalk (self-hosted CN) | Single-team self-hosted China adaptation: DingTalk Enterprise Internal App (two-step OAuth + org check, Custom Group Robot HMAC-SHA256 webhooks, batched DMs, KV token cache) and Mainland China e-commerce improvements in Orders (no scraping/extensions). Optional static-IP proxy gated on Day-1 smoke test. Plan: [dingtalk-and-cn.md](dingtalk-and-cn.md) | Planned (self-hosted) |
| Turnstile | Cloudflare Turnstile (free) on ID's sign-up page, for teams that let people sign up with Google or GitHub instead of their chat: one widget for `frcgearbox.com` and `g3robotics.com`, its keys as G3ID secrets (confirmed 6 November 2026; `docs/deploy.md`, "Turnstile") | New |
| Email sending | Cloudflare Email Service's Email Sending (beta), for the codes that check an address before email and password sign-in works, which teams switch on themselves: included in Workers Paid (3,000 a month for the account, then $0.35 per 1,000). G3ID never sends past 2,900 in any 31 days (staging 100), so the account stays inside what's included; sends from `noreply@<platform domain>` (confirmed 20 November 2026; `docs/deploy.md`, "Email") | New |

**Why one level.** Cloudflare's free certificate covers the domain and one level of subdomain ([Universal SSL limitations](https://developers.cloudflare.com/ssl/edge-certificates/universal-ssl/limitations/)). Today's two-level names work because each is a Custom Domain with its own certificate, but Custom Domains take no wildcards and stop at 100 per zone ([Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/), [Workers limits](https://developers.cloudflare.com/workers/platform/limits/)). A wildcard route matches any hostname ([Routes](https://developers.cloudflare.com/workers/configuration/routing/routes/)), and a wildcard DNS record can be proxied on every plan ([Wildcard DNS records](https://developers.cloudflare.com/dns/manage-dns-records/reference/wildcard-dns-records/)).

**Unchanged.** Cloudflare Workers, D1, KV, R2, Queues, Workers AI and cron triggers; Hono, Drizzle, React, Vite and Tailwind v4; pnpm, Biome and GitHub.

**Not in this roadmap.** Each of these would need a separate yes from you: Advanced Certificate Manager, a custom domain per team, Workers for Platforms, a payment provider, and any email-sending service beyond the one above (sign-in codes only). Durable Objects are confirmed for edge box links only (one per team's box); any other use needs its own yes.

### Plan limits that affect the work

| Limit | Workers Free | Workers Paid |
| --- | --- | --- |
| D1 databases per account | 10 | 50,000 |
| Size of one D1 database | 500 MB | 10 GB |
| Workers per account | 100 | 500 |
| Static files per Worker | 20,000 | 100,000 |

The account is on Workers Paid with the Standard usage model, so the right-hand column applies. Eight production databases (Inventory's is the eighth) and a staging copy of each fit well inside it. Sources: [D1 limits](https://developers.cloudflare.com/d1/platform/limits/), [Workers limits](https://developers.cloudflare.com/workers/platform/limits/).

## Phase 0: Groundwork

Phase 0 changes nothing a user can see. It makes the later phases safe to ship, with tests for every worker and deploys that nobody runs by hand.

| Step | Change | Where | Status |
| --- | --- | --- | --- |
| 0.1 | Add a Workers test setup and baseline tests for sign-in, sessions, roles, kiosk PINs and each worker's main routes | every `workers/*`, `packages/testing`, `.github/workflows/ci.yml` | Done |
| 0.2 | Add a staging environment to every worker: `main` deploys to staging and `public` to production, with migrations before workers. Both deploy through GitHub Actions (`deploy.yml`; production moved off Cloudflare's Git integration on 12 October). Staging runs on `<label>-dev.g3robotics.com`. **Done in the repo:** `[env.staging]` in every `wrangler.toml`, written by `pnpm configure` from `[env.production]`; a staging build switch in `@g3/site-config` (`isStaging`, `platformHost`) with a banner on every page; `.github/workflows/deploy.yml` (migrations, workers, gateway), called on every push to `main` (`staging.yml`) and for each release on `public` (`release.yml`); `pnpm staging:create`, run: staging's databases, namespaces, buckets, queue and placeholder Workers exist. **Left:** the secrets, DNS and GitHub environments (`docs/deploy.md`, "Staging"), disconnecting the Workers Builds, the first deploy, and a Slack app for staging | each `wrangler.toml`, `scripts/configure.ts`, `.github/workflows/staging.yml` | In progress |
| 0.3 | Replace the seven copies of the auth middleware with one in `packages/auth` | `packages/auth/src/g3id.ts` | Done |
| 0.4 | Put the domain in one config module and remove the hardcoded references. Drop `*.pages.dev` from the CORS allowlists | `packages/site-config/src/site.ts`, `scripts/configure.ts` | Done |
| 0.5 | Move Attendance from Firestore to D1 and import G3's attendance history | `workers/attendance` | Done |
| 0.6 | Remove the `apps/admin` and `workers/api` stubs and the stale files in `docs/`, add the MIT license at the repo root, and make `CLAUDE.md` the architecture reference | `apps/admin`, `workers/api`, `docs/` | Done |

**What is left.** Staging's secrets and first deploy (0.2), then its own Slack app.

**Done when:** a merge to `main` reaches staging with nobody running Wrangler, and CI fails when a sign-in or role test breaks.

Steps 0.3 and 0.4 matter most for what follows. After them, team context is added in one middleware and one config module instead of in dozens of files.

## Phase 1: Remove G3 from the platform

After Phase 1 the platform is named Gearbox and "G3" appears only in G3's own brand record. G3's members see no difference.

| Step | Change | Where | Status |
| --- | --- | --- | --- |
| 1.1 | Every name a user sees comes from the team: its name, short name, number, app titles and the sign-in app's name, from its Team Appearance settings at runtime (`useTeamNames()`), and G3ID's messages use the team's own sign-in name. Other workers' messages are worded without a team name. Internal names stay as they are: `@g3/*` packages, the `G3ID` binding, and cookie and database names | `packages/ui`, each app, `workers/g3id/src/lib/team-ui.ts` | Done |
| 1.2 | Rename the session cookie. Dropped: `g3_session` is an internal name and keeps it. Only its domain changes, in step 2.5 |  | Dropped |
| 1.3 | Theme from data: keep the `primary-*` and `secondary-*` class names, and set their CSS variables at runtime from the team's Team Appearance (brand color, light and dark palettes, display font). Apps with their own CSS (Scouting) use the same variables. Gearbox's default palette is the burgundy one its own site uses; each team sets its own | `packages/ui`, team appearance settings, `apps/scouting/src/styles.css` | Done |
| 1.4 | The team's brand lives in its Team Appearance record (`team_ui_settings`): name, short name, logo, colors, font and links, with defaults from the team's own name and number. G3's defaults come from `site.ts`. Pages show the team's logo (Scouting's header, Portal's public-site tile), and Portal's and the platform's tab icon is Gearbox's gear, not G3's | `packages/site-config`, `packages/ui`, `apps/portal`, `apps/scouting` | Done |
| 1.5 | Titles, nav bars and meta descriptions read the team's name: at runtime, from its Team Appearance (2.10); `index.html` holds only the app's own name | `@g3/ui` (`team-ui.ts`, `AppNavBar`), each app's `index.html` | Done |
| 1.6 | Rename G3-specific names in features: `relationTo1648` to `relationToTeam`, the `g3-match` class to `team-match`, and the points label the team sets. "Our team" for match labels is the request's team (`X-Team-Id`). Scouting engagement settings and local sample data now use the requesting team | `apps/scouting`, `workers/scouting` | Done |
| 1.7 | Rewrite `README.md` for the platform: what Gearbox is, the apps, hosted or self-hosted use, developing and contributing. `CLAUDE.md` points every session at this roadmap | repo root | Done |

**Leave alone for now.** Names on the edge box (`g3-edge-agent`, `/var/lib/g3-edge`, the nftables table `inet g3`) stay as they are: like the `@g3/*` packages, they are internal names that members never see, even on another team's box. Cloudflare resource names such as `g3-orders-prod` and `g3-bucket` are never shown to users and can stay.

**Done when:** nothing a user sees says G3, g3robotics.com or 1648 unless it came from the team's config. Internal names and G3's seed data are the exceptions. Edge's G3 values (the 50 GB cap, the door-sounds wiring) leave code in step E.5 (a service's options) and E.7 (the Network app).

## Phase 2: Tenancy core

After Phase 2 a second team can be created on staging, sign in on its own branded page and land on an empty team home. This is where "create their own SSO environments" is built.

| Step | Change | Where | Status |
| --- | --- | --- | --- |
| 2.1 | Teams in G3ID's database: a `teams` table keyed by the team's `frc<number>` key (the key `team_ui_settings` already uses), with its number and name, and a required `team_id` on users, kiosk devices, activation codes, PINs and Slack codes. PINs are unique within a team, and a kiosk signs in only its own team's members. Branding is `team_ui_settings` ([#134](https://github.com/midtownrobotics/Gearbox/pull/134)); sign-in settings, invites and Slack installations get their tables in the steps that use them (2.5, 2.7, 2.6) | `workers/g3id/src/db` | Done |
| 2.2 | Create G3's team (`frc1648`) and set it as the team of every existing user, kiosk, PIN and Slack code. `is_admin`, `is_mentor` and `status` stay as they are | `workers/g3id/src/db/migrations/0013_teams.sql` | Done |
| 2.3 | Gateway Worker on `*.<domain>/*` (frcgearbox.com once `site.ts` moves there): parse the hostname (`<number>-<app>`, `<number>`, and the site team's current addresses), load the team, drop a session whose user belongs to another team, refuse `/api` requests whose Origin is another team's host (reads too, since CORS allows the whole domain), forward over a service binding with identity headers. App Workers have no workers.dev address | `workers/gateway` | Done; request, API, mutation and costly-route throttles run before downstream lookups (`workers/gateway/RATE_LIMITS.md`); account-level billing controls remain separate |
| 2.4 | Each app Worker serves its own built frontend plus `/api`. Frontends call their own API and another app's at `/<app>/api` on the team's address (until December 2026, a relative `/api` and `/api/~<app>` on each app's own host) (the gateway routes it, for the same team). The public `api.*` addresses are retired: the gateway answers them `410 Gone` with the address to use, after Slack, Onshape's webhook and the edge box move (`docs/deploy.md`). The Pages projects are gone | every `wrangler.toml`, each app's `vite.config.ts` and API client, `workers/gateway` | Done |
| 2.5 | Sign-in per team, with G3ID kept as the sign-in app: each team signs in at `<number>-id.frcgearbox.com/login`, which shows the team's number and name. OAuth callbacks land on `id.frcgearbox.com` with the team and return address in the sign-in's state (kept server-side in KV, or signed for GitHub), and only that team's members are signed in, by every method (Google, GitHub, Steam, Slack codes, email, kiosk PIN). The redirect check accepts only pages of the team being signed in to. The session cookie keeps its name (`g3_session`) and moves to the frcgearbox.com domain with `site.ts` | `workers/g3id/src/routes/auth/*`, `lib/redirect.ts`, `lib/oauth-state.ts`, `apps/g3id` login page | Done |
| 2.6 | Slack per team: one Slack app, made installable by any workspace; a team admin connects the team's workspace from G3ID (Admin → Slack, calling back on `id.<domain>`). Each team's workspace ID and bot token are stored in `slack_installations`, the token encrypted with the `SECRETS_KEY` secret. Slash commands and events find the team by workspace, a sign-in code only works from its own team's workspace, and the bot replies with that workspace's token. Removing the app from a workspace forgets it. G3 keeps its existing settings (`SLACK_BOT_TOKEN`, `SLACK_TEAM_ID`) until it connects through the admin page. Orders, Shop and Scouting now ask G3ID to send messages through the owning team's Slack installation | `routes/slack.ts`, `lib/slack-code.ts`, `lib/slack-install.ts`, G3ID's Admin → Slack page | Done |
| 2.7 | Team sign-up on `frcgearbox.com`, served by a new platform Worker that keeps the team registry (number, name, country, status, founder): the founder enters the team number, name and country and accepts the terms, then adds the Slack bot to the team's workspace, then sends the bot a code from that workspace. That makes them the team's first admin, with Slack as their sign-in, and signs them in on the team's own address. Members join through the team's Slack, so nobody signs up on other providers. Sign-up is refused when another team already holds that number. Other teams' addresses are on frcgearbox.com; G3 keeps g3robotics.com | `workers/platform`, `apps/platform`, `workers/g3id/src/routes/internal.ts` | Done |
| 2.8 | Platform-operator flag, with tools to delete a team or transfer its ownership when a number was claimed wrongly. Built in the platform Worker and app, not G3ID: the `operators` table flags G3ID accounts (no team role implies it), and the console at `admin.<domain>/console` lists teams and number reports, hands a team to another member, suspends or reactivates it, and deletes it. G3ID does its part through internal routes (members, delete, owner). Every action and each look at a team's members goes in `operator_actions`, kept 12 months. The site's own team can't be deleted or suspended. A team's number never changes (renumbering was removed in Phase 3): the number is part of the team's id in every app's data, so a wrong claim is deleted and signed up again. Its program (FRC or FTC) can change, which moves it to its other id in every app (each app's `move` hook, `workers/platform/src/moves.ts`). Now that Phase 3 scopes app data, deleting a team must reach each app's rows too | `workers/platform/src/console.ts`, `apps/platform/src/console`, `workers/g3id/src/routes/internal.ts` | Done |
| 2.9 | Local development: the gateway on one port (8796) with `gearbox.localhost` standing for the platform's domain (`gearbox.localhost:8796` the platform, `<number>-<app>.gearbox.localhost:8796` a team's app), so one sign-in cookie covers every app. `/api` goes to each app's local worker and pages to its Vite server; every link in dev stays local (`localGateway` in site-config). `.dev-ports.json` and the port printer list it | `workers/gateway`, `packages/site-config`, `scripts/print-dev-ports.js`, `.dev-ports.json` | Done |
| 2.10 | Team context per page, so one build serves every team: a page learns its team from its address (`pageTeamId`) and its names, colors, logo and links from that team's Team Appearance settings at runtime (`useTeamNames()` in `@g3/ui`, G3ID's `/team/ui`). A team that hasn't set its appearance gets its own name, number and FRC links (`teamUiDefaults`); G3's come from `site.ts`. Address helpers (`appUrl`, `allAppsUrl`) use the page's team, and the `%SITE_*%` placeholders and build-time G3ID addresses are gone. `pnpm configure` stays for the deployment's own values (its domains, OAuth redirect URIs, the gateway's routes), which aren't per team | `packages/site-config`, `packages/ui`, each app's `index.html` and `vite.config`, `workers/g3id/src/lib/team-ui.ts` | Done |

**Keeping G3 running.** Until G3 moves, a request on an old `g3robotics.com` host is treated as team 1648 (`frc1648`). This lets apps move behind the gateway one at a time.

**PINs.** A 3-digit PIN is now unique within a team, not across the platform, and a kiosk token is tied to one team.

**Done when:** two teams exist on staging, a member of one gets a 403 on the other's hosts, and G3's members sign in with their roles unchanged.

## Phase 3: Team-scoped apps

After Phase 3 every app serves any number of teams from one deployment, and nothing team-specific is left in code or config. This is the largest phase and it is done one app at a time.

### The same five steps for each app

1. **Tenancy sheet.** Classify every table as team data, shared reference data or cache.
2. **Migration.** Add `team_id`, fill it with G3's team for existing rows, and rebuild any table whose primary key or unique index must now include the team. Examples: `vendors.key`, `app_settings.key`, `catalog_categories.name`, and every `CHECK (id = 1)` settings row.
3. **Scoped access.** Route every query through the team-scoped helper. Prefix R2 keys, tag queue messages, and make cron jobs loop over teams.
4. **Settings out of code.** Move the app's team values into its settings schema, with G3's current values as G3's rows.
5. **Isolation test.** Seed teams A and B, call every route as A, and fail if any row of B is read or changed.

### Order and specifics

| Order | App | Tables | Settings to pull out | Notes |
| --- | --- | --- | --- | --- |
| 1 | Skill Tree | 7 | Done early: the trees are a tree set that a team loads from a file and edits in the app. The default set is `workers/skill-tree/content/default-trees.json`, loaded on first use by a stand-in for the seed hook in step 4.3 | **Done.** Smallest app, so it proved the pattern. All its tables are team data, rooted at `tree_sets`, the one table with `team_id` (one set per team, migration `0004`); every other query is kept to the team's set by its id. Students are the team's members less its mentors, from `@g3/auth`'s member list, so the `mentors` table is gone. Its isolation test calls every route as team A's admin, mentor, student and kiosk session with team B's ids |
| 2 | Pit | 5 | Done: the team number comes from the request's team (`frc1648` → 1648) and the event keys are the team's settings (G3's were already stored), so `TEAM_NUMBER` and `EVENT_KEY` left `wrangler.toml`. The Blue Alliance and Nexus API keys are the platform's (`TBA_AUTH_KEY`, `NEXUS_API_KEY`), used for every team and never a team setting | **Done.** `team_id` on its four tables, and `settings` rebuilt keyed by team and name (migration `0011`). Every query kept to the team, including the global "uncheck everything" reset. Isolation test |
| 3 | Orders | 17 | Done: the fiscal-year start month and currency (G3's July and US dollars were in code; now G3's rows, and a new team's defaults) are settings on the Settings page, and so is the sales tax rate a new order starts with (G3's 8.9% was in the Carts page; now G3's row, and 0% for a new team). New York time was in code too; it isn't a setting: dates are the viewer's local time (the app sends the browser's time zone with each call); Share-A-Cart is connected per team; approval DMs use the team's own Slack, so Orders has no Slack token | **Done.** `team_id` on 16 tables (migration `0018`); budget category names, vendor keys, settings, catalog category names, FRCDesign source ids and order-sheet import keys are unique within a team (those tables rebuilt). `lookup_cache` stays shared: vendors' public product pages. **The catalog is copied per team, not shared** (see "What this changed in the plan"): the FRCDesign parts are kept once as a hidden starter (team id `starter`) and a team gets its own copy the first time it opens Orders (`lib/starter.ts`), so its edits and prices are its own. Links in messages and Share-A-Cart's callback use the team's own address. Part lookup from a team without an edge box answers "no edge box" (503) until E.1/E.2. Isolation test, plus tests of settings, the starter copy and Slack per team |
| 4 | Shop | 15 | Done: the Slack channel IDs were already settings rows (G3's stay G3's, and the code's fallback channel is gone: no channel set, no post); each team's Onshape API key, secret, company, webhook signing keys and document are its own settings, the secrets encrypted with the worker's `SECRETS_KEY`. G3 keeps its `ONSHAPE_*` worker secrets until an admin saves its own | **Done.** `team_id` on all 15 tables (migration `0016`); settings, kiosk presence, Onshape release ids and a release's part numbers are unique within a team. Drawings and part files are in R2 under `teams/<team>/`; G3's existing objects are copied there once by `r2:move-to-team` before the migration. Each team's Onshape webhook calls back on its own address, so an event's team is the address it came in on, believed only when signed with that team's keys (this is how "a company maps to a team"). BOM queue messages carry the team. Release and daily summary posts go to the team's own Slack through G3ID (`sendTeamMessage`). Drawing routes now need sign-in; the unauthenticated `/onshape/register` route is gone (saving the Onshape settings registers the webhook). Printing from a team without an edge box answers "no edge box" (503). Isolation test over D1 and R2, plus tests of lists that are only numbers, Onshape keys and webhooks per team, and Slack |
| 5 | Attendance | 4 | Done: the school year's start date and the auto sign-out limit (3 August and 12 hours were in code; now G3's row, with 1 August and 12 hours for a new team), in `attendance_settings`, edited on Attendance's Admin page (on G3ID until 15 October) | **Done** (taken before Pit, Orders and Shop). Its queries moved from raw D1 to Drizzle with `inTeam`/`withTeam`; `team_id` on its three tables (migration `0002`; member ids come from G3ID user ids, so no key needed a rebuild); the leaderboard reads the team's members; the auto sign-out cron goes team by team with each team's limit; isolation test. Its kiosk pages also moved onto the shared colors and fonts (the kiosk display always dark) |
| 6 | Scouting | 27 private tables; 2 public caches | Team-owned forms, libraries, schedules, roles and optional points; shared provider fallbacks like Pit | **Done in this branch.** Migration 0033 preserves existing data and adds composite ownership; Drizzle with inTeam/withTeam on every private query, team R2 paths for new uploads and scoped access to legacy files, team members and Slack notifications, per-team cron, seed/export/deletion hooks, platform binding and every-team availability. Full isolation harness and migration, files, OCR, lifecycle and prediction integrity tests. See [Scouting tenancy](scouting-tenancy.md) |
| 7 | Portal | 0 | Done: the team links were already the team's (Team Appearance); G3's logo, bundled in Portal as the site team's public-site tile, is gone, so G3 enters its logo in Team Appearance like any team | **Done** for Phase 3: no team data, so no isolation test. Its app list is built from the team's subscriptions since Phase 4 (4.7) |
| 8 | Edge | 11 | Done for Phase 3: the data cap is the team's setting (G3's 50 GB stays G3's; a new team starts with none), each box has its own key (made on the Edge Box page, stored hashed) in place of the shared `EDGE_AGENT_KEY`, and days are counted in the box's own time zone, which the agent reports. Which services run on which box is E.5 | **Done: E.1 and E.2** (taken before Scouting and Portal). See "Edge: boxes and the services apps run on them" |
| 9 | Inventory | 9 | None: fields, locations, robots and subsystems are rows a team makes on Settings or loads from a setup file (`workers/inventory/content/starter-setup.json` is the starter) | **Done.** Built for this from the start: all nine tables are team data. `team_id` on each (migration `0003`); `intake_receipts.source_key` is now unique within a team. Its hand-written stock SQL moved to Drizzle with `inTeam`/`withTeam`, keeping its guards (stock never below zero, "only if the row still exists", all-or-nothing batches), with direct tests of those guards; the tenancy lint also checks aliased tables in subqueries. Orders sends deliveries with the member's team (`forwardIdentity`). Isolation test. Settings is for G3ID admins until team roles reach apps |

Core apps must not depend on Edge. Orders part lookup and Shop printing become optional providers: a team whose Edge box is connected gets both from it, and a team without one enters part details by hand and sees no print button. Part lookup now reads REV and Shopify stores (most FRC vendors) straight from the vendor, so only other sites, such as Amazon, McMaster and DigiKey, need the box.

### Shared pieces built once

- **Platform SDK, in `@g3/auth`** (`packages/auth`, which every worker already uses for sign-in, so there's no second package): the team-scoped query helpers (`inTeam`, `withTeam`), the team's members with their roles (`teamMembers`, `activeMembers`, from G3ID's `/api/internal/teams/:id/members`), Slack DMs from the team's own bot (`sendTeamDM`, through G3ID, added with Orders), and `forwardIdentity` for calling another app as the user. It also gives the request's team: it takes the team from the gateway's `X-Team-Id` (the site's team without it, on an app's own port in dev and in tests) and counts a session only on its own team's addresses, so `c.get("teamId")` is always the signed-in user's team. Who is signed in is still confirmed with G3ID, not read from the gateway's user headers alone, so a request that skipped the gateway can't claim to be anyone. Typed team settings come with the first app that has settings (Pit). **Done** for Skill Tree's needs.
- **Tenancy lint in CI** (`pnpm lint:tenancy`, `scripts/tenancy-lint.ts`): in each team-scoped app, rejects a Drizzle query on a team table without `inTeam`, an insert without `withTeam`, a raw `prepare` call, and a `sql` template naming a team table. Each app is added to its list in its own pull request. **Done.**
- **Isolation test harness** (`@g3/testing/isolation`, `checkIsolation`): seeds teams A and B, calls every route the app has as A's admin, mentor, student and kiosk session with B's ids in the path, and fails if an answer contains anything only B has or B's rows change. Test users come per team (`teamUsers`), and `asUser` sends `X-Team-Id` like the gateway. **Done.**
- **One Drizzle:** `drizzle-orm` and `@cloudflare/workers-types` are in the pnpm catalog, like Hono, so `@g3/auth`'s helpers take any worker's tables.

### Decisions (6 October 2026)

| Question | Decision |
| --- | --- |
| How Phase 3 is split | The shared pieces with Skill Tree first, then one pull request per app in the order above |
| A team edits a part in the shared catalog | The edit makes a copy for that team only; other teams keep the original. Prices from a team's own orders stay with that team. Built (7 October) by giving each team its own copy of the starter catalog up front, rather than copying parts as they're edited: see "What this changed in the plan" |
| Where a team's app settings live | In each app's own database, in a team-keyed settings table read through the SDK, as Scouting's engagement settings already are |
| Slack messages from Orders, Shop and Scouting | Each team's own Slack installation, which G3ID stores encrypted; the apps ask G3ID for it over the service binding. A team without Slack connected gets no messages |

**Done when:** isolation tests pass for every app with team data and the lint is required in CI. (G3 already moved to its frcgearbox.com addresses during Phase 2.)

## Phase 4: App library and team dashboard

After Phase 4 a team admin turns apps on and off and edits the team's settings, with no deploy and no help from you.

| Step | Change | Where |
| --- | --- | --- |
| 4.1 | A manifest in each app: slug, name, icon, summary, roles it uses, integrations it needs, settings schema with defaults, optional plugins, who may run it (every team or one named team), its version from package.json, and hooks to seed, export and delete a team's data. **Done:** `workers/<app>/src/manifest.ts` (type in `@g3/auth`) with slug, name, summary, roles, integrations, availability (every team, including Scouting after its Phase 3 work), version, seed/delete/export hooks, its settings (key, label, type, default, who edits it and the page that edits it today) and its plugins (Scouting's engagement modules). Icons stay in Portal | each `workers/<app>` |
| 4.2 | Platform database: `team_apps` (subscriptions) and `team_audit_log`. The registry is the manifests, built into the platform Worker (`src/registry.ts`), so a deploy updates it. Settings and secrets stay in each app (see "What this changed in the plan"). **Done** | `workers/platform` |
| 4.3 | Subscribing runs the app's seed hook: starter budget categories, default skill trees, starter checklists. **Done** for the apps with starter content: Skill Tree's default trees and Orders' starter catalog (`POST /api/internal/teams/:id/seed`; both still load on first use too) | each app's manifest hooks |
| 4.4 | Unsubscribing hides the app at once, keeps its data for a grace period, then deletes it. Export is offered first. **Done:** switching an app off on the Apps page first offers its data as a download (the app's `GET /api/internal/teams/:id/export`, a `gearbox-team-export` JSON file, secrets left out; logged), and every admin is told on Slack; the data is kept 90 days (the privacy draft's), then the platform's daily cron calls the app's `DELETE /api/internal/teams/:id`; switching it on within the 90 days brings everything back | `workers/platform`, each app's hooks |
| 4.5 | Team dashboard at `<number>.frcgearbox.com/admin`: Apps, Branding, Members and roles, Sign-in methods, Integrations, Kiosks, Settings per app (forms generated from each schema), Audit log | Portal's `/admin` pages (Portal serves the team's home). **Done:** Apps (with the team's log of changes, which also shows big settings changes in any app), Appearance (moved from G3ID, whose old page redirects), Sign-in (G3ID's `team_sign_in_methods`: Google, GitHub, Steam and kiosk PINs can be switched off; Slack can't, since members join through it) and Integrations (connects Slack, and shows what each app is connected to, from its `/team-settings`). Storage now shows per-app file allowances and cleanup status with downloads; admins choose automatic deletion or keeping files while blocking uploads at the cap. Threshold warnings reflect that choice, and changing modes or repeatedly rejecting uploads does not restart warnings. Its Export and reset page backs up a selected Scouting game year with actual files, verifies saved archives, and conditionally resets only unchanged backed-up records. **Decided 10 October: no Settings per app here.** A setting that applies to one app stays on that app's own pages (each manifest's `page` says which); the home keeps only what's the whole team's. An App settings page was built and removed before release. Members, roles and kiosks stay on G3ID (decided 8 October) |
| 4.6 | The gateway enforces subscriptions from a cached team snapshot that is refreshed on every change. **Done:** the platform's `GET /teams/:id` lists the apps that are on; the gateway remembers it for a minute and answers an app that's off (its page and its `/<app>/api`) with "not enabled". Sign-in, the home and the platform's API are always on | `workers/gateway` |
| 4.7 | Team home lists the subscribed apps and the team's links. **Done:** Portal shows only the apps that are on (`GET /platform/api/team/apps`), and points an admin of a team with none to the Apps page | replaces the hardcoded list in `apps/portal` |

**Optional Scouting engagement.** Scouting admins can configure the module in the app today. It is off by default; combined picks and team standings require separate opt-ins. The default points name is "Scout Points". Disabling the module pauses new awards, predictions and result processing while keeping balances and history. Disabling predictions alone leaves scouting points available and pauses prediction result processing. Existing combined picks resume processing when predictions are enabled even if new combinations are disabled. Settings, balances, history, uploads and scheduled processing now use explicit team ownership, with cross-team isolation tests. Phase 4 moves these controls into the platform settings schema and dashboard.

**Decisions (15 October 2026).** These replace the 8 October decision about G3ID's admin pages.
- **ID only signs people in.** Choosing a sign-in method and signing in stay on G3ID; nobody should need to visit its address otherwise. The account page (profile, linked sign-ins, kiosk PIN), members and roles, and kiosk devices move to Portal (**done**: Portal's `/account`, `/admin/members` and `/admin/kiosks`; ID's old addresses redirect, and ID is off Portal's grid), and joining a team starts on Portal's signed-out home (it may hand over to G3ID's sign-in pages). **Done:** Portal's home, signed out, is the team's front door with Sign in, Sign up and its public site; every other page goes straight to sign in.
- **Attendance is an app like any other**, on its own address with its own pages: Leaderboard, My Attendance, QR Codes and Admin (its settings). **Done.**
- **Where a setting lives.** A setting stays in its app unless it's about an outside service, applies to the whole team, or connects two or more apps; then it's on Portal. Nothing on Portal depends on which apps are on, apart from the app tiles and settings that connect apps.
- **Portal is the team's hub** for members and admins. If its admin pages outgrow it, they can become an Admin app on its own address, still served by Portal's backend; not planned now.

**Decisions (8 October 2026).** Members and roles, kiosks and Attendance's settings stay on G3ID's admin pages rather than moving to the dashboard (replaced on 15 October, above). Big settings changes in any app go in the team's log: Team Appearance, Slack connected or disconnected, and each app's team settings (the field names, never their values, since some are secrets); apps send them through G3ID (`logTeamChange` in `@g3/auth`), which passes them to the platform. Every team admin gets a Slack DM when an app is switched on or off.

**What "subscribe" means here.** Subscribing is free and switches an app on or off for a team. Gearbox takes no payments.

**Done when:** on staging, unsubscribing Orders makes the team's Orders address show "not enabled" within a minute, and subscribing again brings the data back.

Invited pilot teams can join at this point.

## Phase 5: Live demo

After Phase 5 a visitor clicks "Try the demo" on frcgearbox.com and lands in a working, seeded team without creating an account or a team.

| Step | Change | Where |
| --- | --- | --- |
| 5.1 | A demo team, marked as the demo: a fictional team with a reserved number that no real team can claim, sample branding, every app that is open to all teams subscribed. Addresses follow the normal pattern under its number, and `demo.frcgearbox.com` leads there. **Done:** team 9999 (`site.demo` in site.ts; on The Blue Alliance 9999 is FIRST's own "Off-Season Demo Team", not a real team), named "Gearbox Demo" with the short name DEMO. Sign-up and number reports refuse it. The platform makes its row and switches on every app open to all teams on each reset (no migration holds it), and the gateway redirects `demo.<platform>` to its home | `packages/site-config`, `workers/platform/src/demo.ts`, `workers/gateway` |
| 5.2 | Guest sessions: no sign-up. The visitor picks a role to view as (student, mentor or admin). Guest sessions expire after a few hours and work only on the demo team. **Done:** G3ID's `/demo` page (its sign-in page sends the demo's visitors there) and `POST /auth/demo`, only on the demo team, give a 4-hour session as that role's shared account (`@g3/demo`'s `DEMO_PEOPLE`: 13 members with fixed ids, three of them the visitor accounts). Every other sign-in method is off for the demo team, Slack included. Each page shows a banner saying it's the demo, with Switch role | `workers/g3id/src/routes/demo.ts`, `apps/g3id`, `@g3/ui`'s bar |
| 5.3 | Seed fixtures for every app, loaded through the same seed hook as a real subscription: orders and budgets, Shop parts mid-production, Pit checklists, a past public event in Scouting, attendance history, skill progress. **Done**, through a hook of their own (`demo` in the manifest: `POST /api/internal/teams/:id/demo`, refused for any team but the demo) rather than the seed hook, since sample data isn't what a real team starts with. Each app's `src/demo.ts`: Orders (its starter catalog, budgets, requests for real catalog parts in every status, a placed order on its way, lists), Shop (parts partway through production, two batches, a release waiting on Ingest, and a one-page stand-in PDF for every drawing; Ingest's "Add a sample release" brings another, since the demo has no Onshape webhook), Pit (checklists, open issues, batteries, two archives, a past public event), Attendance (six weeks of meetings, two people in now), Skill Tree (the default trees, students partway through), Inventory (the starter setup and a shop's worth of entries), Schedule (roles and a published two-day event later in the week), Edge (no box, but a month of the network's devices and use), Scouting (an event in progress with a schedule entered by hand, so nothing depends on The Blue Alliance; match and pit reports, a pick list, assignments for the next matches; the other teams have made-up five-digit numbers) | each app's `src/demo.ts`, `@g3/testing/demo` |
| 5.4 | Scheduled reset: delete every row and file that carries the demo team's ID, then seed again. **Done:** the platform's hourly cron resets it at midnight US Eastern (`site.demo.timeZone`, checked each hour so daylight saving doesn't move it), or at once when the demo team doesn't exist yet (a new deploy): every app's delete hook, G3ID's demo reset (its accounts, appearance and sign-in methods, with every session), then every app's demo hook. In local dev, `POST http://localhost:8795/api/internal/demo/reset` runs it | `workers/platform/src/demo.ts` |
| 5.5 | Side-effect guard: one flag makes Slack messages, printing, part lookup, Share-A-Cart, AI schedule scans and Onshape calls return canned results. Uploads are capped and requests are rate-limited per visitor. **Done, differently:** the demo team has nothing connected (no Slack, no edge box, no Onshape or Share-A-Cart keys), so those calls already do nothing or answer "isn't connected"; the gateway refuses the routes that would connect one, or lock visitors out (`DEMO_BLOCKED` in `@g3/demo`), refuses every upload, and allows each visitor 60 changes a minute (Cloudflare's Rate Limiting binding, `DEMO_LIMITER`) | `workers/gateway/src/demo.ts`, `packages/demo/src/guard.ts` |
| 5.6 | Public site: what Gearbox is, a tour of the apps, "Try the demo", "Create your team". **Done:** the home page has "Try the demo" beside "Sign up your team", a Demo section (in its header too) with a card per role that opens the demo as that role (G3ID's `/demo?role=`) and what to know about it, and every app in the app list (Schedule and Edge added) links to itself in the demo. Each demo page's banner links back to the home page | the public site app from 2.7 |
| 5.7 | Safe text: nothing a visitor types leaves their computer. **Done:** every app's text boxes are one `TextField` in `@g3/ui` (`pnpm lint:text-fields` in CI keeps it so). On the demo's pages it can't be typed in: a rotate button picks text from a safe list for its `kind` (`SAFE_TEXT` in `@g3/demo`). Search boxes, which only filter the page, and `typeable` fields (numbers, prices, colors) stay typeable. The gateway checks every change to the demo team: each word in it must be one the demo already has (the safe lists, its people, time zones and each app's sample data, from `GET /api/internal/demo/words`), or the change is refused | `packages/ui`, `packages/demo`, `workers/gateway` |

The demo costs little to add because it reuses Phase 3 and 4 work: the demo is an ordinary team, its data is ordinary team data, and resetting it is a delete by team ID.

**Done when:** the demo works in a private browser window with no account, and nothing a guest does survives a reset or leaves the platform.

Public sign-up can open at this point. A later option is a private sandbox team per visitor, built on the same seeding code, so visitors never see each other's edits.

## Phase 6: Creators' portal

After Phase 6 a team can build its own variant of an app, submit it, and see it in the app library once your team approves it.

### How a variant reaches the library

1. A team admin forks the repo and runs the scaffold command to copy an existing app under a new slug.
2. They build the variant against a local fake team and open a pull request.
3. They register the submission in the portal with the pull request link, a description and screenshots.
4. Automated checks run on the pull request, and a preview is deployed to staging against a throwaway team.
5. Your team reviews it in the console and approves, asks for changes or rejects. Changes go back to step 2.
6. On approval the pull request is merged into main. It goes live with the next release, when main is merged into public and the deploy pipeline publishes the Worker and registers its manifest.
7. The variant appears in the library, and team admins subscribe to it like any other app.

### Work

| Step | Change | Where |
| --- | --- | --- |
| 6.1 | Creator kit: the scaffold command, platform SDK documentation, a local fake team, the written app contract, and contributor terms that place submitted code under the repo license | `scripts/`, `docs/` |
| 6.2 | Variant model: a variant is its own library entry with its own slug and Worker, marked "variant of" a base app with its author team. A frontend-only variant reuses the base app's API and data. A full variant owns its own tables. A single-team app is a variant that only its author team can run, so it need not be configurable for others | `workers/platform` registry |
| 6.3 | Portal at `creators.frcgearbox.com`: new submission form, status timeline, reviewer notes | new portal app |
| 6.4 | Checks on every submission: lint, types, tests, tenancy lint, the two-team isolation test, manifest validation, a changeset, staging preview | `.github/workflows` |
| 6.5 | Review console for your team: queue, checklist (security, data scope, accessibility, named maintainer), approve, request changes, reject | `admin.frcgearbox.com` |
| 6.6 | Publish with the next release after the merge. Every entry is visible to every team. A single-team app is listed with its author and source, but other teams cannot subscribe to it | deploy workflow, registry |
| 6.7 | Upkeep rules: a named maintainer, the SDK version it targets, and what happens to subscribed teams if a variant is deprecated or removed | `docs/` |

**The app contract.** A variant must ship a manifest, keep all team data behind the team-scoped helper, read identity only from the platform SDK, and contain no hardcoded team values. The checks in 6.4 enforce most of this before a person reviews it.

**Single-team apps.** A team can submit an app that is too specific to its own setup to share through settings. It is reviewed, merged and listed like any variant, and it may contain values specific to its team. Other teams cannot subscribe to it. They can read it and build their own variant from it. Teams discuss these apps elsewhere: an entry may carry one link to an outside thread, and Gearbox hosts no forum. For a single-team app the isolation test becomes a check that only its author team can reach it.

**Done when:** one variant from outside your team has gone from fork to published without anyone touching Cloudflare by hand.

## Edge: boxes and the services apps run on them

**The plan is in `docs/roadmap/edge.md`.** In short (decided 30 November 2026): a box starts blank and runs only the Edge agent, a supervisor, and a team pairs as many boxes as it likes. The Edge app is admin-only box management. Services belong to apps: each app lists them in its manifest, and admins choose on the app's Admin page which boxes run them; the box downloads each as its own bundle and runs it as its own process. App workers call a service, never a box, and the edge Worker merges or routes the call across boxes. Edge's network pages, the shop drive and door sounds move to a new Network app.

Steps E.0 to E.8 are done (the box link, team-scoped data, a key per box; many boxes per team, added with one install command, paired with a code and updated from the Boxes page; the agent as a supervisor running each feature as its own service from a small bundle; admins choosing which boxes run each service, with its options; Shop and Orders owning printing and part lookup as their own services; and a Network app with Edge's network pages, data, drive and door sounds, so Edge only manages boxes). E.8 to E.10 are not started: privacy, the setup kit, and custom services.

## Pit log downloader

A tool a team runs on a computer in the pit: when the computer joins the robot's network, it copies the robot's AdvantageKit match logs off the roboRIO and, if the team gives it one, uploads them to the team's Google Drive folder. It used to be its own repository with G3's team number and Drive folder in its code. It's optional, like Edge: Pit must keep working without it.

| Step | Change | Where | Status |
| --- | --- | --- | --- |
| L.1 | Moved in, runnable on Linux, Windows and macOS: settings (team number, Drive folder, key file, data folder) in a `config.env`, a startup check on all three in CI, and its status page rebuilt in React from `@g3/ui` | `devices/pit-log-downloader` | Done (this PR) |
| L.2 | Pairing: the downloader needs no settings file and does nothing until it's paired, which gives it its team; unpaired, it stops until it's paired again. Pit's Logs page shows a team with no downloader how to set one up on Windows, macOS or Linux and gives a mentor or admin a 6-digit code (10 minutes, once, 5 wrong tries), which the downloader's first screen trades, with the team number, on that team's Pit address for a key of its own (only its SHA-256 kept). Mentors and admins remove one; the downloader can unpair itself | `devices/pit-log-downloader`, `workers/pit`, `apps/pit` | Done (this PR) |
| L.3 | Logs in Pit: the paired downloader uploads its match logs to Pit, and Pit's Logs page lists them by event, to download (anyone) or delete (mentors and admins). Logs are gzipped, at most 40 MB each (a bigger one is trimmed on the downloader, with a suggested trim around the enabled time) and 20 per team (the team chooses whether a new one replaces the oldest or waits); Export and delete all downloads them as one zip. Pit's Monitor shows the newest three. Showing them beside the match and its checklist archive is still to do | `devices/pit-log-downloader`, `workers/pit`, `apps/pit` | Done (this PR), except beside the match |
| L.5 | AdvantageScope in Pit: Lite served at `/scope/`, reading the team's match logs, with the team's preferences and layout in Pit's D1 and the team's uploaded assets in R2 (`pit/teams/<team>/scope-assets/`). Live connections stay in the Driver Station's or the desktop app's AdvantageScope | `vendor/advantagescope`, `apps/pit/advantagescope`, `workers/pit`, `apps/pit` | Done (this PR) |
| L.4 | Where logs are kept: on the platform, in R2 (Shop's existing bucket, under `pit/teams/<team>/logs/`; no new product or bucket), decided by the owners in this PR. Google Drive is gone. The privacy draft lists them | `workers/pit`, `docs/legal/` | Done (this PR) |

## Moving G3 in as the first team

G3 never migrates in one jump. Its data is tagged in place during Phases 2 and 3. Its addresses changed first, ahead of Phase 3: G3 is at `1648.frcgearbox.com/<app>`, and its old g3robotics.com app addresses answer 410 Gone.

### What changes for G3 at the cutover

| Item | What changes |
| --- | --- |
| Web addresses | `orders.g3robotics.com` becomes `1648.frcgearbox.com/orders`, and likewise for each app. The old addresses redirect for at least one season |
| Sessions | Everyone signs in once more, because the cookie moves to a new domain |
| Shop kiosks | A kiosk token is kept in the browser per address, so each kiosk is activated again |
| Installed apps | Pit and Shop are reinstalled on phones and tablets from the new address |
| OAuth sign-in | Google, GitHub, Steam and Onshape callback addresses are registered for `id.frcgearbox.com` |
| Slack | Slash command and event URLs are repointed. The workspace is recorded as G3's Slack installation |
| Onshape webhooks | Registered again for the new host |
| Edge box | The worker address in `agent.env` is updated. The shared key stays until step E.3, when G3's box is paired like any other team's |
| Secrets | Slack, Onshape and Share-A-Cart tokens move from Worker secrets into G3's encrypted team integrations |
| Seeded values | The Slack channel IDs, the 50 GB cap, team number 1648 and the event key become G3's settings rows |
| Staging | Moves from frcgearbox.com to g3robotics.com in the same window, keeping the team-app hostname pattern |

### How to run it

- Rehearse on staging with a copy of production data, including every table rebuild.
- Avoid build and competition season, January through April.
- Keep the old hosts and Pages projects deployed until G3 has run a full week on the new addresses. That is the way back if something fails.
- Remove the `g3robotics.com` compatibility path from Phase 2 once the redirects are in place.

### Staging after the cutover

Production is on frcgearbox.com and staging on g3robotics.com, so the two environments never share a domain or a cookie.

- **Addresses.** Staging's are production's with `-dev` on the first part: `1648-dev.g3robotics.com` (its apps at paths there), `id-dev`, `admin-dev`, and the platform at `dev.g3robotics.com`. One level deep, so the free certificate for `*.g3robotics.com` covers them and nothing is purchased.
- **Exclusions.** G3's public site and its retired app addresses (410 Gone) stay production's: the production gateway's routes there are those exact names, and staging's are `*-dev.g3robotics.com` and `dev.g3robotics.com`, so no address matches both.
- **Telling them apart.** Every staging page has a "Staging" banner, so a G3 member who lands there can't mistake it for the real apps. The domain keeps its cookies apart, so the cookie keeps its name.

## Terms and privacy

Each team owns its members' data, and Gearbox only hosts it for that team. Both documents say so in plain language, and the product must be able to keep every promise they make.

This is a product view, not legal advice. You will have both documents reviewed before applications open, and drafting proceeds now.

### Settled

| Item | Decision |
| --- | --- |
| Operator | Georgia Robotics Alliance, Inc., doing business as Midtown Robotics Boosters, a 501(c)(3) nonprofit. It is the party named in both documents |
| Code license | AGPL-3.0-only for the whole repo (MIT until November 2026). Submitted variants are contributed under it |
| Review | Done offline before applications open |
| Teams outside the United States | Open to all, on the conditions set out below |

### Who agrees to what

| Party | Role | What they accept |
| --- | --- | --- |
| Midtown Robotics Boosters | Hosts and secures the data, and uses it for nothing else | The promises in the privacy policy |
| Team owner | An adult mentor or coach who creates the team | The terms, on the team's behalf. They confirm they are 18 or over, that the team number is theirs, and that their members have whatever school or parent permission applies |
| Member | A student or mentor invited by the team | A short privacy notice at first sign-in. Members must be 13 or older |

**Why 13.** The US children's privacy rule, COPPA, covers children under 13 and does not apply to teenagers ([FTC COPPA FAQ](https://www.ftc.gov/business-guidance/resources/complying-coppa-frequently-asked-questions)). FRC is a high-school program, so a minimum age of 13 with no accounts below it is the simplest position.

**Why the team owns the data.** FERPA covers records about a student that a school keeps, or that someone keeps on the school's behalf ([US Department of Education](https://studentprivacy.ed.gov/ferpa)). A school-run team may have to treat records such as attendance that way. That is the school's call to make, which works only if the team, not Gearbox, controls the data.

### Teams outside the United States

You can be open to all. Most of what international teams bring is handled in the documents, because the team already owns its data. Four things need more than wording.

| Consideration | Why it arises | Wording that handles it |
| --- | --- | --- |
| European privacy law reaches Gearbox | GDPR applies to a service outside the EU that offers services to people there, paid or free ([Art. 3](https://gdpr-info.eu/art-3-gdpr/)) | A data processing addendum inside the terms, in force for any team whose law requires one |
| A written processing contract is required | An EU team must have a contract with whoever processes data for it, and the law lists what it must say ([Art. 28](https://gdpr-info.eu/art-28-gdpr/)) | The addendum carries those terms: act only on the team's instructions, confidentiality, security, rules for sub-processors, help with members' requests, deletion at the end, information for audits |
| Data leaves the team's country | Everything is stored in the US on Cloudflare. The EU permits that transfer under its [standard contractual clauses](https://commission.europa.eu/law/law-topic/data-protection/international-dimension-data-protection/standard-contractual-clauses-scc_en) | The addendum adopts the standard clauses, and the policy says plainly that data is held in the US |
| Consent ages differ | Where consent is the legal basis, the EU default is 16, and a country may lower it to 13 ([Art. 8](https://gdpr-info.eu/art-8-gdpr/)) | The owner confirms the team holds the consents its own country requires. Gearbox keeps its floor of 13 |
| Breach deadlines | An EU team has 72 hours to tell its regulator, and its processor must tell the team without undue delay ([Art. 33](https://gdpr-info.eu/art-33-gdpr/)) | A promise to notify team owners without undue delay |
| Every other country's rules | Many countries with FRC teams have their own privacy law | The owner confirms the team may lawfully use a US-hosted service and answers for its own country's rules. The English text governs |

**What wording cannot handle:**

- **Sanctions.** US sanctions bar a US organization from serving some countries and listed parties; the Treasury runs both country-wide and selective programs ([OFAC](https://ofac.treasury.gov/sanctions-programs-and-country-information)). The fix is a country field at sign-up with a blocked list, plus a clause that Gearbox is unavailable where US law forbids it.
- **Promises become product duties.** The addendum is only true if the product can do what it says: export or remove one member on request, delete a team's data when it leaves, publish the list of sub-processors, and notify owners of a breach. Each is in the build list below.
- **An EU representative.** A non-EU service covered by GDPR must name a representative in the EU unless its processing is occasional and low-risk ([Art. 27](https://gdpr-info.eu/art-27-gdpr/)). Whether Gearbox fits that exception is a question for your reviewer.
- **Countries that restrict sending data abroad.** Some require filings, approved contracts or local storage first. That duty sits with the team there and your terms cannot waive it. Ask your reviewer whether to list any country as unsupported.

**Already met by design.** The UK's Children's code expects services used by children to default to high privacy, collect the minimum and avoid nudging ([ICO](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/childrens-information/childrens-code-guidance-and-resources/age-appropriate-design-a-code-of-practice-for-online-services/)). Gearbox has no advertising, profiling or tracking. Network (now Edge's network pages) is the one feature that monitors behavior, and it is opening to every team; step E.8 settles what the policy says about it and whether site tracking is off by default.

**Gaps that are not legal.** Orders' currency is a team setting and its dates are each viewer's local time (Phase 3). The interface is English only, and the parts catalog lists US vendors.

### What the privacy policy should promise

| Topic | Suggested promise |
| --- | --- |
| What is collected | Listed per app: account and linked sign-ins, attendance times, orders and budgets, shop and skill records, scouting notes, uploaded files |
| Use | Only to run the apps for that team |
| Advertising and sale | None. No advertising, no selling or sharing of data, no profiles built for any other purpose |
| Who can see it | Members of the same team, by role. Operators only to fix a problem or handle abuse, with each access logged where the team's admins can see it |
| Where it is stored | In the United States, on Cloudflare |
| Other services | Slack, Google, GitHub, Steam and Onshape receive data only when a team or member connects them |
| Single-team apps | An app run by one team may collect more. That team must tell its members what |
| Retention | A stated period for each kind of data, starting from today's 7-day sessions |
| Export and deletion | A team can export or delete everything it holds. A member is removed through their team admin, and their name is blanked on records the team must keep, such as past orders |
| Incidents | Team owners are told without undue delay if their team's data is exposed |
| Changes | Posted with a date. Owners see material changes at their next sign-in |

### What the terms should cover

- **Free and volunteer-run.** Provided as is, with no uptime promise.
- **Team numbers.** One team per number, and a claim must be truthful. Operators may transfer or delete a team claimed under the wrong number.
- **Acceptable use.** No attempt to reach another team's data, no unlawful or abusive content, no misuse of the demo.
- **Ownership.** A team owns its data and can leave with it. Gearbox gets only the right to host it.
- **Succession.** How ownership passes when a mentor leaves, so a team is never locked out of its own data.
- **Variant and single-team apps.** Submitted code is contributed under the AGPL-3.0 license. The operator may decline, change or remove an app.
- **Other services.** Slack, Onshape and the rest are governed by their own terms.
- **Teams outside the United States.** US hosting, the team's duty to follow its own law, the addendum, and no service where US law forbids it.
- **Suspension and closure.** When a team can be suspended, and how much notice and export time teams get if Gearbox ever shuts down.
- **Liability and governing law.** These two need the reviewer most.

### What this adds to the build

| Addition | Lands in |
| --- | --- |
| Acceptance records: the version and time when an owner accepts the terms and when a member sees the privacy notice | Phase 2 |
| Age confirmation: owner 18 or over, member 13 or over | Phase 2 |
| Country at sign-up, checked against a blocked list | Phase 2 |
| Policy pages and the sub-processor list on the public site, kept as dated files in the repo | Phase 2 |
| Operator access log that each team's admins can read | Phases 2 and 4 |
| Member removal that blanks names on kept records | Phase 3 |
| Retention jobs that enforce the stated periods | Phases 3 and 4 |
| Team export and delete, and export for one member on request | Phase 4 |

**When.** Both documents should be live before the first outside team joins after Phase 4. Pilot teams bring other schools' students, so public sign-up is too late.

**In force.** The [Terms of Service](../legal/terms-of-service.md), with the data processing addendum as Annex A, and the [Privacy Policy](../legal/privacy-policy.md) are in force from 1 November 2026 ([#327](https://github.com/midtownrobotics/Gearbox/pull/327)). New teams accept them at sign-up; owners of teams from before then accept them on their team's home page. No DMCA agent is registered (the owners chose not to pay for it), so the terms take copyright complaints at the contact address without the safe harbor that registration gives.

**One more check.** Read the drafts against [FIRST's Youth Protection Program](https://www.firstinspires.org/resource-library/youth-protection-policy), which applies to mentors and everyone else working with teams.

## Risks and open questions

The risk that matters most is one team seeing another team's data. Most of the safeguards in Phases 0 and 3 exist to prevent it.

### Risks

| Risk | Why it matters | What the roadmap does about it |
| --- | --- | --- |
| Data leaks between teams | One query without a team filter exposes another team's rows. Edge site data is per-student browsing history, and with Edge open to every team it is held for many teams | Team-scoped helper, tenancy lint, an isolation test on every route, and the same checks on every variant. For Edge also a key per box, so one team's box can never reach another team's link (E.2, E.3) |
| All teams are one site to the browser | Every `*.frcgearbox.com` host shares a site, so cookie SameSite rules do not separate teams | The gateway checks Origin on every write and app code never receives the cookie. Listing the domain on the Public Suffix List is a later option |
| Approved variants run as trusted code | Your review is the only boundary | Automated checks before review, identity only through the SDK, code owners on the platform packages |
| Table rebuilds on live data | SQLite cannot change a primary key in place, and several tables need the team added to theirs | Rehearse each rebuild on a staging copy; export before each production run |
| G3 feature work continues meanwhile | Large files such as the Scouting worker will conflict with the refactor | Small phases that each ship to `main`; split Scouting before scoping it |
| Student data | Most members are minors, and other teams will hold their data on your platform | Terms and a privacy policy before the first outside team joins; export and delete per team from Phase 4 |
| Demo abuse | The demo accepts writes from anyone | The demo team has nothing connected, the gateway refuses uploads and routes that reach outside, visitors pick text from safe lists (and the gateway refuses words the demo doesn't have), a rate limit per visitor, and a reset every night. One gap: a single lowercase word passes as a code (like `in-progress`) unless it's on a short blocklist, so a word could show until the next reset |
| Plan limits | Staging doubles the database and Worker counts | Settled: the account is on Workers Paid, and its limits leave room |
| Wrong team-number claims | Anyone can claim a number that no team holds yet, including one that is not theirs | Sign-up warns that a falsely registered team may be permanently deleted with its data; anyone can report a number at `frcgearbox.com/report`, leaving an email to follow up (stored for operators and listed in their console); operators can suspend, delete or transfer a team, or change its program (a wrong number is deleted and signed up again, never renumbered); the terms require a truthful claim; every operator action is logged |
| Supporting other teams' boxes | Edge runs on hardware the platform doesn't control, set up by people who didn't build it | A few supported boards and a setup kit (E.9); the box and its network stay the team's to run; Edge stays optional and core apps work without it |
| Hosting single-team apps | Your organization runs and maintains code that serves only one other team | The same review bar as any variant; you may decline; every entry names a maintainer |

### Open questions

- [ ] Does Gearbox need a representative in the EU? This is a question for your reviewer.
- [ ] Should any country be listed as unsupported, beyond those US sanctions rule out? Also for your reviewer.
- [x] Is Network's per-site tracking off by default for other teams' boxes (E.8)? Yes, for every team: **Record sites** is off until a team's admins switch it on, and switching it off deletes them (decided 1 December 2026). The privacy policy and terms say so.

### Answered

| Question | Answer |
| --- | --- |
| Cloudflare plan | Workers Paid with the Standard usage model |
| Staging address | `<label>-dev.g3robotics.com` (decided 11 October 2026; production moved to frcgearbox.com first) |
| Payment | None. Gearbox is free |
| Who can create a team | Anyone, for a team number that no other team holds. Operators can delete or reassign a team claimed under the wrong number |
| Invitations | Invite links. No email service |
| Variant visibility | Public to every team. Private variants may be considered later and are not on this roadmap |
| Team addresses | The FRC team number (`1648.frcgearbox.com/orders`); teams have no slugs. G3ID keys teams by `frc<number>` |
| Kiosk PINs | Stay at 3 digits, unique within a team |
| Terms and privacy | In force from 1 November 2026, in `docs/legal/`; the Terms and privacy section links them |
| Operator | Georgia Robotics Alliance, Inc., doing business as Midtown Robotics Boosters, a 501(c)(3) nonprofit |
| Teams outside the United States | Open to all where wording can manage it. The conditions are in the Terms and privacy section |
| Code license | AGPL-3.0-only for the whole repo (MIT until November 2026); every source file carries its SPDX line, checked by `pnpm lint:license` |
| Review of the terms | The owners put both documents in force on 1 November 2026 |
| How `public` reaches Cloudflare | GitHub Actions: the release workflow commits the release, then deploys it through `deploy.yml` (migrations, workers, gateway), the same way `staging` deploys staging. Cloudflare's Git integration (Workers Builds) was used until 12 October 2026 |
| Edge | An optional, admin-only app for a team's own boxes (changed 6 October 2026, once the box no longer needed a tunnel); apps run their own services on those boxes (changed 30 November 2026). Its plan is the Edge section, not a phase |
| Single-team apps | A public category: listed for every team, run only by the author team. Teams discuss them off the platform |
| Contact address | contact@frcgearbox.com, and by post G3 Robotics, 931 Monroe Dr NE, Ste A102, Box 102, Atlanta, GA 30308, as written in both documents |
| Internal names | @g3 packages, the G3ID binding, and cookie and database names stay as they are, with no renames in this roadmap. Decided in the repo and recorded in AGENTS.md |
| Teams per account | One. `team_id` on the user row, with no memberships table; roles stay as `is_admin` and `is_mentor` |
