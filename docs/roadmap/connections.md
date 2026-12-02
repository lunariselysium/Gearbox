# External apps

Goal: a team builds its own app, runs it on its own server, and plugs it into Gearbox so it feels like one of the built-in apps. The app gets the team's address, sign-in through ID, the team's members and roles, its Slack or Discord bot, and the services on its edge boxes, without its code being merged into this repo.

Status: **planned** (1 December 2026); nothing is built yet, and C.1 comes first. Its address form, app first (`orders-1648`), is [#370](https://github.com/midtownrobotics/Gearbox/pull/370). Decisions below are from 1 December 2026 unless dated otherwise.

## How it differs from what exists

| | Built-in app | Variant (roadmap Phase 6) | Custom link (Team Appearance) | **External app** |
| --- | --- | --- | --- | --- |
| Code lives | This repo | This repo, merged after review | Anywhere | The team's own repo |
| Runs on | Gearbox's Workers | Gearbox's Workers | Anywhere | **The team's own server** |
| Reviewed by Gearbox | Yes | Yes | No | **No** |
| Address | `<app>-<number>.<platform>` | `<slug>-<number>.<platform>` | Its own | **`<slug>-external-<number>.<platform>`, proxied by the gateway** |
| Knows who's signed in | Gateway + `@g3/auth` | Same | No | **ID as an OpenID Connect provider** |
| Platform services | Everything in `@g3/auth` | Same | None | **Members and roles, chat, edge box, through scoped tokens** |
| Who can use it | Any team that turns it on | Any team (or its author team) | The team | **Only the team that registered it** (for now) |

An external app is untrusted code. Everything below follows from that: it never sees a Gearbox session, a secret it wasn't given, or another team's data, and it can't act as a member beyond what that member let it.

## Decisions

| Question | Decision |
| --- | --- |
| Where it runs | The team's own server only, at a public https address the team gives. Edge boxes don't host it; their services are something the app can call (below). Gearbox hosting external apps is a later question |
| How members reach it | Through the gateway, at `<slug>-external-<number>.<platform>` (`stats-external-1648`, `stats-external-ftc12345`): the gateway forwards to the team's server with `fetch`, so the app sits on the team's own addresses, in the app grid and the All Apps drawer. `external` in the address tells members (and our code) it isn't a built-in app |
| Address order | Every app's address puts the app first and the team last (`orders-1648`, decided 1 December 2026, replacing `1648-orders`); done in its own pull request, see the roadmap's "Hosting and stack decisions" |
| How it learns who's signed in | ID as an OpenID Connect (OIDC) provider. Each external app is a client with its own id and secret; any language's standard OIDC library works |
| What else it can use | The team's members and roles, sending chat messages through the team's bot, and built-in apps' services on the team's edge boxes (Shop's printing, Orders' part lookup: `docs/roadmap/edge.md`). Never the built-in apps' data (Orders, Inventory, Attendance, Scouting…): an external app keeps its own |
| Who registers one | A team admin, for their own team only. Another team can run the same app only by deploying its own copy and registering that |
| Name in the pages | **External apps**, matching the address (`stats-external-1648`) |
| Domain | The platform's own (`*.<platform>`), for good: no second domain for external apps. Origin hardening (C.1) lands before the first one goes live |
| Traffic | 600 requests a minute per app on top of the gateway's per-visitor limits, and a size cap on each response (25 MB to start): a bigger file is served from the app's own address or storage, not through the gateway |
| Tokens | An app token (the app's server alone) can do everything the admin granted the app, the same as a member token, DMs to any member included. Approving a box service's permissions always needs an admin |
| Box services | In the first version: an external app can bring its own services for the team's edge boxes, like a built-in app ("Box services" below) |
| Where its bundles come from | The team's server: the app lists its services, and each bundle's address and SHA-256, at a fixed path on its server; the edge Worker fetches them and passes them to the boxes. Nothing is stored on Gearbox |
| What its services may do | Anything a built-in service may (GPIO, audio, USB, CUPS, `nftables`, …), each permission approved by a team admin. The box is the team's own |
| New versions | Reach the boxes automatically, like built-in bundles; a version that keeps failing is rolled back. A version that asks for a permission not yet approved waits for an admin |
| Choosing its boxes | On the app's own Admin page (served by the app, through the platform API) and on the team's Boxes page (Portal) |

## Design

### Registering an external app

A team admin adds one on Portal's Apps page ("Add an external app"):

- **Name, slug** (its address part: `<slug>-external-1648.<platform>`; lowercase letters, digits and hyphens, not ending in `-external`), **summary**, optional icon.
- **Server address**: an https URL the gateway forwards to (`https://robot-stats.example.org`).
- **Who can open it**: everyone, mentors and admins, or admins only.
- **What it may use** (scopes, below), each shown to the admin in plain words.

Saving makes an OIDC client in ID and shows its **client secret once**, plus a **gateway secret** the server uses to tell that a request really came through the gateway (below). Both can be rotated; a rotation logs in the team's log (`logTeamChange`). Removing the app deletes the client and revokes every token it holds.

Where it's kept: the registration in the platform's database (`team_connections`, with `team_id`), next to `team_apps`; the OIDC client, its hashed secrets, grants and tokens in G3ID (with `team_id`). Both follow Phase 3's rules: tenancy lint, isolation test, `delete` and `move` hooks.

### The gateway in front of it

For `<slug>-external-<number>`, the gateway looks up the team's external apps (cached with the team snapshot it already keeps, 4.6) and forwards the request to the server address. On the way:

- **Strips `g3_session`** and every other Gearbox cookie from the request (it already removes the session cookie for built-in apps; here nothing of ours may pass).
- **Strips the `X-Team-Id` / `X-User-*` headers** a client sent, and sets its own: the team, the host, and `X-Gearbox-Gateway: <gateway secret>`. No user headers: the app learns the user from OIDC, so a request sent straight to its server can't claim to be anyone.
- **Filters `Set-Cookie`** on the response: a cookie with a `Domain` attribute is dropped, so the app can only set host-only cookies on its own address and can't plant or overwrite a cookie on the platform's domain (a fake `g3_session`, a `g3_theme`).
- **Refuses** a server address that is an IP literal, a private or local name, or any platform host (no loops), and follows no redirects to one.
- **Shows a notice first:** the first time a member opens an external app's page, the gateway answers with its own page instead: "<app name> is an app <team> made and runs itself. Gearbox doesn't check it. Never enter your Gearbox password here." with **Continue** and **Back to <team>'s home**, and a link to report it (the platform's reports). Continue sets a host-only `__Host-` cookie on that app's address (an app on another address, or another team's, can't set it for this one) and the notice comes back after 30 days. API calls never get it.
- The usual rate limits (`workers/gateway/RATE_LIMITS.md`) and body limits apply, plus a **per-app limit of 600 requests a minute**, a request time limit and a **25 MB cap on each response** (checked from `Content-Length`, and counted while streaming when there's none: past the cap the response is cut off). A down server gets a Gearbox error page saying the team's app isn't answering.

Paths under `/.well-known/gearbox/` on an external app's host are kept by the gateway (the app can't answer them), in case we need them.

### Keeping it away from the built-in apps

An external app's pages share the platform's domain with every built-in app, so they are **same-site**: `SameSite=Lax` cookies don't stop a request from them, and today `corsOrigin` and the gateway's `originAllowed` accept any of the team's hosts. Before the first external app goes live:

- `isAllowedOrigin` / `corsOrigin` and the gateway's Origin check refuse an external app's host. Its page can't call `/api` or `/api/~<app>` of any built-in app with the member's session.
- The gateway refuses `/api/~<app>` on an external app's host.
- Every built-in API that changes something already needs an allowed Origin (the gateway checks it); the isolation tests gain a case calling as an external app's origin.
- **Duplicate session cookies are refused.** An app's page script can still set a cookie for the whole platform domain (`document.cookie`, which the gateway can't filter). It can't read or overwrite the real `g3_session` (it's `httpOnly`), but it could add a second one with a narrower path, which browsers send first, and sign a visiting member (of any team) into an account it controls. The gateway treats a request carrying more than one `g3_session` as signed out and answers with a `Set-Cookie` that clears the extra one for the paths it can, and G3ID does the same before trusting a session.

This is the main risk of serving untrusted pages on our domain, and C.1 is how it's handled: external apps stay on the platform's domain (decided 1 December 2026), not a second one.

What one domain still leaves, and how it's limited:
- **Look-alike pages:** an app could pretend to be Gearbox's sign-in on a `frcgearbox.com` address and send the link to other teams' members. The notice (above) says to never enter a Gearbox password there, and an operator can switch the app off (below).
- **The domain's reputation:** phishing or malware on one team's app could get `frcgearbox.com` flagged by Safe Browsing or school filters, which would hit every team. The same switch takes it down fast; reports from the notice's link reach operators.

### Operators can switch one off

The operators' console (`admin.<platform>`, the team's page) has **Switch off** for each of a team's external apps, for an app that's reported or abusive. The gateway then answers its address with a short page saying Gearbox switched it off; its OIDC client stops signing anyone in, its tokens are revoked and its box services drop off the team's boxes. The team's admins are told on chat, with the reason; the action goes in `operator_actions` like any other. Only an operator can switch it back on. It takes effect within the minute the gateway keeps its team snapshot.

### Sign-in: ID as an OpenID Connect provider

- **Authorization code flow with PKCE**, confidential clients (the client secret stays on the team's server). Scopes: `openid`, `profile`, `email`, plus Gearbox scopes below.
- **One issuer for the platform**, `https://id.<platform>` (where OAuth callbacks already land), with discovery at `/.well-known/openid-configuration` and keys at `/jwks`. Not one issuer per team: a team that changes program (`frc` → `ftc`) changes hosts, and its apps' sign-in must keep working.
- **ID token claims**: `sub` (the G3ID user id, stable), `name`, `email` (with `email`), `team` (`frc1648`), `roles` (`admin`, `mentor`, or none), `session_type`. A kiosk PIN session never gets a token for an external app.
- **Only the team's members sign in**: the authorize page runs on the team's sign-in (`id-<number>.<platform>`), uses whichever methods the team allows, and refuses anyone not an active member of the client's team. The redirect URI must be on the app's own Gearbox address (`https://<slug>-external-<number>.<platform>/...`), so a stolen client id can't send codes elsewhere.
- **Consent**: the first time a member opens the app, ID shows what it will get (name, email, role, what it may do as them). The admin who registered it chose the scopes; a member can decline. Members can see and revoke apps on Portal's Account page.
- **Signing keys** are a G3ID secret (rotated with an overlap: two keys in `/jwks`).
- **Sign-out**: the app clears its own cookie. RP-initiated logout (`end_session_endpoint`) can come later.

### Box services

An external app can run its own code on the team's edge boxes, the way Shop runs `shop:print` (`docs/roadmap/edge.md`). The difference is that nobody at Gearbox has reviewed that code, so the team's admins approve what it may do, and Gearbox never stores it.

- **Naming:** `external:<slug>:<name>` (`external:stats:scale`), so it can't collide with a built-in app's services or another external app's.
- **The app's service list** is at `<server>/.well-known/gearbox/services.json` on its own server (fetched by the edge Worker with the gateway secret): for each service, its name, version, bundle address (on the same server) and SHA-256, the agent API version it was built for, what hardware it needs (`requires`), its OS permissions and its options, in the shape of a built-in manifest's `services`. The edge Worker reads it when a box asks for its list (`GET /agent/services`), at most every few minutes per app.
- **Bundles:** a box downloads a bundle through the edge Worker, as it does a built-in one; the Worker fetches it from the team's server, checks its size and SHA-256 while streaming, and passes it on. Nothing is kept on Gearbox. While the team's server is down, a box keeps running the bundle it has (the supervisor already keeps its list for a reboot offline) and can't take a new one.
- **Permissions:** an admin approves each OS permission a service asks for, when choosing its boxes, with a warning in plain words for the ones that reach the whole box (`nftables`: it can change the shop's network). The supervisor runs it like a built-in service: its own process, its own user, only the approved permissions. A new version asking for one that isn't approved yet isn't sent to the boxes until an admin approves it.
- **Updates** are automatic: a new version in the service list goes to the boxes running it; the supervisor rolls back one that keeps failing, as it does for built-in bundles.
- **Choosing boxes:** on the team's **Boxes** page (each box lists the external apps' services it runs, beside the built-in ones), and on the app's own Admin page: the platform API's `edge:boxes` lets an admin's member token list the team's boxes (name, status, hardware) and set which of them run *that app's* services and with which options, never another app's. The app draws its own page; `EdgeServices` from `@g3/ui` is the reference.
- **Calls in:** the app's server calls its own services through the platform API (`edge:own`), which goes through the edge Worker's service routing like `edgeService()`: the app names its service, never a box.
- **Calls out:** a service sending to its app (readings from a sensor) calls Edge at `/agent/services/<service>/out/…` like a built-in one; Edge checks the box runs it and forwards the call to the app's server at `<server>/gearbox/edge/<name>/…`, with the team, the box and the gateway secret. The team's server never sees box keys.
- **Removing the app** stops its services on every box (they drop out of each box's list) and forgets its approvals.

### Platform API for external apps

A small public API on ID's address, called by the team's server with an access token:

| Scope | What it allows | Built on |
| --- | --- | --- |
| `members:read` | The team's active members: id, name, role | `teamMembers` |
| `chat:dm` | DM members by user id, through the team's Slack or Discord bot | `sendMemberDM` |
| `chat:post` | Post to a channel the admin picked when registering | `sendTeamMessage` |
| `edge:shop:print` | List printers and send a print job, through Shop's `shop:print` service on whichever boxes run it | `edgeService()` (`@g3/auth`), Edge's `/internal/teams/:id/services/:service/call/*` |
| `edge:orders:lookup` | Look up a part through Orders' `orders:lookup` service | same |
| `edge:own` | Call the app's own box services (above) | same, with `external:<slug>:*` services |
| `edge:boxes` | List the team's boxes and choose which run the app's own services (with a member token, only an admin's) | Edge's box and assignment routes, limited to the app's services |

- **Two kinds of token.** A *member token* (from the OIDC sign-in) acts as that member: edge printing is then submitted as them, as Shop's is, and `edge:boxes` with it needs an admin. An *app token* (client credentials) acts as the app itself, for background jobs, and carries every scope the admin granted the app: it can DM any member, post to its channel, print, and choose boxes for its own services. Approving a service's OS permissions is never done with a token: an admin does it on the Boxes page or the app's page in Portal.
- Tokens are short-lived (an hour), opaque, stored hashed in G3ID with their team, and checked on every call; refresh tokens for member tokens only.
- Every call is limited per app (a DM flood is the obvious abuse), and messages carry the app's name, so members can tell who sent them.
- Edge calls go through the edge Worker's service routing, like a built-in app's (`edgeService`): the app names a service, never a box. A scope is per service, and only for services the team has put on a box. Network's `network:router` (who's online, sites, usage) is never offered: that's per-student browsing data (`docs/roadmap/edge.md`).
- A team without chat or without a box gets a clear "isn't connected" answer, as built-in apps do.

## Steps

| Step | Change | Where | Status |
| --- | --- | --- | --- |
| C.1 | **Origin hardening first**: built-in APIs and the gateway's Origin check refuse a host that isn't a built-in app or platform address, and a request with more than one `g3_session` counts as signed out (gateway and G3ID), with tests. Worth doing before anything else lands, since it's the one change that protects members from external apps' pages | `packages/site-config`, `workers/gateway`, `@g3/testing/isolation` | Not started |
| C.2 | Registry: `team_connections` in the platform (slug, server address, roles, scopes, gateway secret hash), the team snapshot carrying them, `delete`/`move`/`export` coverage | `workers/platform` | Not started |
| C.3 | Gateway forwarding: slug lookup, cookie and header stripping, `Set-Cookie` filtering, address checks, gateway secret, the first-visit notice, error page | `workers/gateway` | Not started |
| C.4 | ID as an OIDC provider: discovery, JWKS, authorize (with consent), token, userinfo; clients per team; kiosk sessions refused | `workers/g3id`, `apps/g3id` | Not started |
| C.5 | Portal: "Add an external app" on the Apps page, secrets shown once and rotated, tiles in the grid and All Apps drawer, Account page's list of apps a member allowed | `apps/portal`, `workers/platform`, `packages/ui` | Not started |
| C.6 | Platform API: tokens, scopes, `members:read`, `chat:*`, `edge:*`, per-app limits | `workers/g3id`, `workers/edge`, `packages/auth` | Not started |
| C.7 | Creator kit: a written contract, a small example app (Node or Bun with an OIDC library) and how to run it against the dev gateway (`<slug>-external-<number>.gearbox.localhost:8796`) | `docs/`, `examples/` | Not started |
| C.8 | Box services: `external:<slug>:<name>` services from the app's `services.json`, bundles fetched through the edge Worker with size and hash checks, permission approval (and new permissions waiting for it), the Boxes page listing them, `edge:own`, `edge:boxes` and calls out to the app's server | `workers/edge`, `devices/edge-agent`, `apps/portal`, `workers/g3id` | Not started |
| C.9 | Operators' **Switch off** for an external app: console action, gateway page, OIDC client and tokens stopped, box services dropped, admins told, `operator_actions` | `workers/platform`, `apps/platform/src/console`, `workers/gateway`, `workers/g3id`, `workers/edge` | Not started |
| C.10 | Admin docs (Portal's docs: connecting an app), the public demo blocks registering one (`DEMO_BLOCKED`), terms and privacy | `apps/portal/docs`, `packages/demo`, `docs/legal/` | Not started |

## Terms and privacy

An external app sends the team's member data (names, emails, roles) to a server Gearbox doesn't run, and its box services can run anything an admin approves on the team's boxes, including reading the shop's network traffic. The terms must say the team is responsible for its external apps, what they do with that data and what their box services do, and the privacy policy must say member data reaches a team's own apps at the team's direction, with the member's consent on first sign-in. Needs a decision before C.4 ships; update `docs/legal/` in that PR.

## Not planned

- **Writing or reading built-in apps' data** (Orders, Inventory, Attendance, Scouting…): an external app keeps its own data.
- **Running the app itself on an edge box**: an external app always runs on the team's own server. Its box services are the only code it puts on a box.
- **Sharing with other teams**: an external app is its own team's. Another team that wants it deploys its own copy and registers it. Later, Gearbox may host chosen apps that any team can install; that would be its own plan, next to Phase 6's variants.

## Open questions

None. Settled on 1 December 2026: one domain (the platform's), slug clashes (by `-external-` in the address), traffic (600 a minute, 25 MB), token scopes, box services, the name, sharing, built-in data and hosting on a box (see "Decisions" and "Not planned").
