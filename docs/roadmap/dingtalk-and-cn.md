# Single-Team Self-Hosted China Adaptation (DingTalk & Mainland China E-Commerce)

Goal: allow a single FRC/FTC team in Mainland China to self-host Gearbox using **DingTalk (钉钉)** for member sign-in, DMs, and group broadcasts, and using **Mainland China e-commerce** (Taobao, Tmall, 1688, JD) plus Chinese logistics tracking inside Orders.

Status: **implemented** (CN.1–CN.4 and CN.6–CN.9 complete; CN.0 smoke test and CN.5 live DingTalk check pending). This is a self-hosted, single-team adaptation built on top of Gearbox's existing multi-team architecture so forks can stay close to upstream `staging`.

## Scope and Non-Goals

In scope:
- **DingTalk Enterprise Internal App (企业内部应用)** for one self-hosted team's organization, wired into G3ID's unified chat layer (`workers/g3id/src/lib/chat.ts`) so all downstream apps (Orders, Shop, Schedule, Scouting, Portal) work without provider-specific code.
- **Orders Mainland China workflow enhancements**: link and mobile share-text parsing, product key normalization, CNY (`¥`/`￥`) price input, CJK search tokenization, and Chinese courier tracking links.

Out of scope:
- **Multi-team DingTalk ISV / SaaS app distribution** (App Market, `suiteTicket`, multi-org auth). Only single-org Enterprise Internal App credentials are planned.
- **Browser extensions or server-side Taobao/Tmall/1688/JD scraping.** Orders already supports "Add a part by hand" (`apps/orders/src/plugins/catalog/catalog-page.tsx`) and manual request entry (`apps/orders/src/plugins/requests/request-page.tsx`). Users paste links or share text to prefill URL and title, then enter price and SKU manually.
- **New paid Cloudflare products or third-party scraping/logistics APIs.** Everything stays on Cloudflare Workers, D1, and KV (with an optional static-IP proxy only if the Day-1 smoke test shows DingTalk rejects dynamic Cloudflare egress IPs).

## Licensing and Repo Conventions

This adaptation follows `AGENTS.md` strictly:
- **License (`AGPL-3.0-only`):** every new source file (`.ts`, `.tsx`, `.mts`, `.js`, `.css`, `.sh`) starts with `// SPDX-License-Identifier: AGPL-3.0-only`, every new `package.json` (e.g., `packages/dingtalk/package.json`) declares `"license": "AGPL-3.0-only"`, and `pnpm lint:license` must pass in CI. Every app's navigation menu must keep its **Source code** link (`site.sourceUrl` in `AppNavBar`) to satisfy AGPL-3.0-only network-source obligations on self-hosted deployments.
- **Team-scoped schemas:** even though deployment targets a single self-hosted team, every new D1 table stays keyed by `team_id` and uses `inTeam` / `withTeam` (`@g3/auth`) so `pnpm lint:tenancy` and isolation tests (`@g3/testing/isolation`) continue to pass.
- **UI & naming:** US English spelling everywhere, "Sign in" / "Sign out", `TextField` from `@g3/ui` for all inputs, and no hardcoded team branding or colors.

---

## Part 1: DingTalk (钉钉) Integration

### How DingTalk Differs from Slack and Discord

Gearbox's chat layer (`workers/g3id/src/lib/chat.ts`) supports Slack, Discord, and DingTalk behind `/api/internal/teams/:id/chat/*`. Adding `"dingtalk"` as a third `ChatProvider` designs around five verified DingTalk platform constraints:

1. **Two-step identity and org membership check.**
   - **Step 1 (Web OAuth 2.0):** Redirect to `https://login.dingtalk.com/oauth2/auth`, exchange the authorization code via `POST https://api.dingtalk.com/v1.0/oauth2/userAccessToken`, and call `GET https://api.dingtalk.com/v1.0/contact/users/me` with `x-acs-dingtalk-access-token` to retrieve `unionId` and `nick`.
   - **Step 2 (Internal org verification):** Call `POST https://oapi.dingtalk.com/topapi/user/getbyunionid` with the Enterprise Internal App's `accessToken` and the user's `unionId`. Verify `result.contact_type === 0` (internal organization member; reject external contacts or users outside the org) and record the member's org `userid`.
2. **Missing emails on DingTalk accounts.**
   - `core_users.email` in `workers/g3id/src/db/schema.ts` is `NOT NULL UNIQUE`, but most DingTalk accounts have no email configured.
   - Match returning users strictly by `core_user_identities` (`provider = 'dingtalk'`, `provider_id = unionId`), never by email.
   - On first-time sign-up when DingTalk returns no email, assign a deterministic non-routable placeholder (`dingtalk+<unionId>@dingtalk.invalid`). Placeholder `.invalid` addresses are hidden in the UI and blocked in `cleanEmail()` from email/password sign-in, sign-up, and password reset.
3. **Cloudflare Workers dynamic IPs vs. DingTalk IP Whitelist (`60020`).**
   - Legacy `oapi.dingtalk.com` endpoints historically enforced server egress IP whitelists (`errcode: 60020`), whereas Cloudflare Workers have dynamic outbound IPs.
   - **Day-1 smoke test (Step CN.0):** Deploy a minimal free Cloudflare Worker calling `POST https://api.dingtalk.com/v1.0/oauth2/accessToken` and `POST https://oapi.dingtalk.com/topapi/user/getbyunionid` with the DingTalk app's IP whitelist left blank (snippet below).
   - **Conditional fallback:** `@g3/dingtalk` accepts optional `DINGTALK_API_PROXY_URL` and `DINGTALK_API_PROXY_SECRET` bindings in `workers/g3id` so a tiny static-IP forwarder can be plugged in without code changes if the smoke test returns `errcode: 60020`.
4. **No "List All Groups" server API.**
   - DingTalk provides no server-side API to enumerate existing org group chats, so Slack/Discord's `ChannelPicker` dropdown cannot query live group lists.
   - **Group broadcasts** (Shop releases, Shop daily summaries, Portal notifications): use **Custom Group Robot Webhooks (自定义机器人)** configured with **HMAC-SHA256 signing (`加签`)**. Admins register named webhook destinations (label, webhook URL, signing secret encrypted with `encryptSecret` from `@g3/auth`) in G3ID. G3ID exposes those registered targets through `listChatChannels` so Shop and Portal Notifications keep using `ChannelPicker` and `sendTeamMessage` → `/api/internal/teams/:id/chat/message` without app-level changes.
   - **1-on-1 DMs** (Orders approvals, Schedule reminders, Scouting service alerts, admin pending-member notices): use the Enterprise Internal App Robot endpoint `POST https://api.dingtalk.com/v1.0/robot/oToMessages/batchSend`, which accepts up to **20 `userIds` per call**.
5. **Standard-tier API quota (10,000 calls/month, 20 QPS).**
   - **Token caching:** Cache the app `accessToken` (7,200 s TTL from `POST https://api.dingtalk.com/v1.0/oauth2/accessToken`) in Cloudflare KV (`SESSIONS` under `dingtalk:app_token:<corpId>`) with a 6,900 s TTL so requests refresh safely before expiration.
   - **Cached org `userid`:** Persist each member's org `userid` in `core_user_identities.provider_org_user_id` at sign-in / sign-up so sending DMs never calls `getbyunionid` on the hot path.
   - **Batched DMs:** `dmMembers` (`workers/g3id/src/lib/member-dm.ts`) chunks DingTalk recipient `userIds` into batches of up to 20 and invokes `oToMessages/batchSend` once per batch instead of looping one HTTP request per member.

### Architecture

```mermaid
flowchart LR
  Apps["Orders / Shop / Schedule / Scouting / Portal"] -- "sendMemberDM / sendTeamMessage" --> G3ID["workers/g3id<br/>/internal/teams/:id/chat/*"]
  G3ID --> ChatLayer["lib/chat.ts<br/>ChatProvider: slack | discord | dingtalk"]
  ChatLayer --> DT["@g3/dingtalk"]
  DT -- "accessToken (KV cached 6900s)" --> API["api.dingtalk.com<br/>OAuth + oToMessages/batchSend"]
  DT -- "getbyunionid (contact_type === 0)" --> OAPI["oapi.dingtalk.com<br/>(direct or static-IP proxy)"]
  DT -- "HMAC-SHA256 signed webhook" --> Hook["oapi.dingtalk.com/robot/send<br/>(Custom Group Robots)"]
```

#### New Package: `@g3/dingtalk` (`packages/dingtalk`)
Mirror `@g3/discord` (`packages/discord`) with zero platform-specific globals:
- OAuth helpers: build authorize URL (`login.dingtalk.com/oauth2/auth`), exchange `userAccessToken`, fetch `/v1.0/contact/users/me`.
- App token helper: `POST /v1.0/oauth2/accessToken` (with KV cache wrapper in G3ID).
- Org membership helper: `POST oapi.dingtalk.com/topapi/user/getbyunionid` verifying `contact_type === 0` and returning `userid`.
- DM sender: `POST /v1.0/robot/oToMessages/batchSend` (automatically chunking `userIds` in slices of 20, converting Gearbox's chat Markdown to DingTalk `sampleMarkdown` with `<t:UNIX:f>` rendered in `Asia/Shanghai`).
- Group webhook sender: compute `timestamp` + `HMAC-SHA256(timestamp + "\n" + secret)` base64 signature, URL-encode, and `POST` to `https://oapi.dingtalk.com/robot/send?access_token=...&timestamp=...&sign=...`.
- Optional `oapiBaseUrl` + `proxySecret` override so the static-IP proxy fallback (if needed after Step CN.0) requires no code changes in callers.

#### G3ID Data and Routes (`workers/g3id`)
- **Migration (`0027_dingtalk.sql`):**
  - `dingtalk_installations` (`team_id` primary key, `corp_id` unique, `org_name`, `installed_by`, `created_at`, `updated_at`) — mirrors `discord_installations` while app credentials live in Worker secrets (`DINGTALK_CLIENT_ID`, `DINGTALK_CLIENT_SECRET`, `DINGTALK_ROBOT_CODE`, `DINGTALK_CORP_ID`).
  - `dingtalk_webhooks` (`id`, `team_id`, `name`, `webhook_url_encrypted`, `signing_secret_encrypted`, `created_by`, `created_at`, `updated_at`) — stores Custom Group Robot targets per team, encrypted with `encryptSecret`.
  - Rebuild `core_user_identities` CHECK constraint to include `'dingtalk'` alongside `'local'`, `'google'`, `'slack'`, `'discord'`, `'github'`, `'steam'`, and add nullable `provider_org_user_id` to cache the DingTalk org `userid` alongside `provider_id = unionId`.
- **Chat layer (`workers/g3id/src/lib/chat.ts` & `workers/g3id/src/lib/member-dm.ts`):**
  - Extend `ChatProvider` to `"slack" | "discord" | "dingtalk"` and `CHAT_LABELS` to include `dingtalk: "DingTalk"`.
  - Batch DingTalk DMs in `dmMembers` via `sendBatchDM` (up to 20 users/call) while Slack/Discord keep per-user calls.
  - Route `postToChannel` for DingTalk to look up the team's `dingtalk_webhooks` row by `channelId` (`dtwh_...`) and post via signed webhook.
  - Route `listChatChannels` for DingTalk to return the team's configured `dingtalk_webhooks` as `{ id, name, isPrivate: false, canPost: true }`, keeping Shop and Portal Notifications compatible with `ChannelPicker` while letting admins manage webhook URLs and secrets on Portal's Integrations page.
- **Auth routes (`workers/g3id/src/routes/auth/dingtalk.ts`):**
  - `GET /auth/dingtalk`, `GET /auth/dingtalk/link`, and `GET /auth/dingtalk/callback` (accepting `authCode ?? code`).
  - Sign-in matches `core_user_identities(provider = 'dingtalk', provider_id = unionId)` and refreshes cached `provider_org_user_id`.
  - Sign-up verifies `contact_type === 0`, creates a pending user (using `dingtalk+<unionId>@dingtalk.invalid` when DingTalk returns no email), links the `dingtalk` identity, redirects to `/signup/name`, and notifies admins via `dmAdmins`.
  - Account linking for signed-in members from Portal `/account`.
- **Demo & Security:**
  - Add DingTalk connect/disconnect, link, and webhook management routes to `DEMO_BLOCKED` (`packages/demo/src/guard.ts`).
  - Keep `dingtalk_installations` and `dingtalk_webhooks` out of exports and `staging:copy-team`, and clean/move them in `DELETE_TEAM` / `MOVE_TEAM`.

### Day-1 Smoke Test Snippet (CN.0)

Paste this into a free Cloudflare Worker (with `DINGTALK_CLIENT_ID`, `DINGTALK_CLIENT_SECRET`, and a test `TEST_UNION_ID` set in the Worker's Variables & Secrets, and the DingTalk app's Server Egress IP Whitelist left blank):

```js
export default {
  async fetch(_req, env) {
    const tokenRes = await fetch("https://api.dingtalk.com/v1.0/oauth2/accessToken", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        appKey: env.DINGTALK_CLIENT_ID,
        appSecret: env.DINGTALK_CLIENT_SECRET,
      }),
    });
    const tokenBody = await tokenRes.json();
    if (!tokenBody.accessToken) {
      return Response.json({ step: "accessToken", status: tokenRes.status, tokenBody }, { status: 502 });
    }
    const userRes = await fetch(
      `https://oapi.dingtalk.com/topapi/user/getbyunionid?access_token=${encodeURIComponent(tokenBody.accessToken)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ unionid: env.TEST_UNION_ID || "dummy-union-id" }),
      },
    );
    const userBody = await userRes.json();
    // errcode 0 (found) or 60121 (not found for dummy id) => direct Cloudflare calls work.
    // errcode 60020 => configure DINGTALK_API_PROXY_URL + DINGTALK_API_PROXY_SECRET.
    return Response.json({ step: "getbyunionid", status: userRes.status, userBody });
  },
};
```

### Dev and Testing Plan (No Cloud Account Required Initially)

1. **Sandbox / Local Unit & Worker Tests (`pnpm test`):**
   - `@g3/testing/dingtalk` (`packages/testing/src/dingtalk.ts`), mirroring `packages/testing/src/discord.ts`, intercepts `login.dingtalk.com`, `api.dingtalk.com`, and `oapi.dingtalk.com` calls inside `@cloudflare/vitest-pool-workers`.
   - Tests cover every flow locally with zero Cloudflare account or live DingTalk secrets: OAuth sign-in, sign-up with missing email, `contact_type !== 0` rejection, KV `accessToken` caching and expiry refresh, `batchSend` chunking (>20 recipients), HMAC-SHA256 webhook signature verification, and two-team isolation (`checkIsolation`, `checkTeamMove`, `checkTeamDeletion`).
2. **Live Verification on Local Dev Machine (`pnpm dev` + `.dev.vars`):**
   - Configure DingTalk Enterprise Internal App credentials (`DINGTALK_CLIENT_ID`, `DINGTALK_CLIENT_SECRET`, `DINGTALK_ROBOT_CODE`, `DINGTALK_CORP_ID`, and optional `DINGTALK_API_PROXY_URL` / `DINGTALK_API_PROXY_SECRET`) in `workers/g3id/.dev.vars` (never committed).
   - Verify live OAuth sign-in, org membership check, 1-on-1 DM delivery, and signed Custom Group Robot posts against a real DingTalk test org before deploying to Cloudflare.

---

## Part 2: Mainland China E-Commerce in Orders

Orders already lets members enter any part manually ("Add a part by hand" on Catalog and manual entry on Request). Rather than building fragile scrapers or browser extensions, this adaptation removes friction for teams buying from **Taobao (淘宝)**, **Tmall (天猫)**, **1688**, and **JD (京东)** and receiving packages via Chinese couriers.

### 1. Link and Mobile Share-Text Parsing
- **Where:** `apps/orders/src/plugins/catalog/link-match.ts`, `apps/orders/src/plugins/catalog/catalog-page.tsx`, and `apps/orders/src/plugins/requests/request-composer.tsx`.
- **Behavior:**
  - Detect pasted Chinese mobile share snippets in addition to bare URLs — for example:
    - Taobao / Tmall: `【淘宝】https://e.tb.cn/h.xxxx 「M4内六角圆柱头螺丝 304不锈钢」 点击链接直接打开` or `07￥ CZ0001 ... https://m.tb.cn/...`
    - 1688: `https://detail.1688.com/offer/1234567890.html` (and mobile share text)
    - JD: `https://item.jd.com/100012345678.html` / `https://item.m.jd.com/product/100012345678.html` / `https://u.jd.com/...`
  - Extract the clean URL (stripping surrounding copy-paste noise) and any embedded title (e.g., text inside `「...」` or `【...】` when it is a product title rather than a platform tag like `【淘宝】`).
  - Match the extracted URL against the existing catalog via `findByLink`; if not found, prefill the manual request form's URL, inferred vendor (`Taobao`, `Tmall`, `1688`, `JD`), and title so the user only fills in price, quantity, and SKU/variant by hand.
  - Short links (`e.tb.cn`, `m.tb.cn`, `u.jd.com`) are preserved cleanly without attempting server-side scraping.

### 2. Product Key Normalization
- **Where:** `workers/orders/src/lib/product-key.ts` (shared with the Orders frontend via `@g3/worker-orders/product-key`).
- **Problem today:** `productKey()` keeps only `host + pathname + ?variant=...`. On Taobao and Tmall, almost every product shares the exact same path (`item.taobao.com/item.htm` or `detail.tmall.com/item.htm`), differing only by `?id=...&skuId=...`. Without normalization, different Taobao products collide on the same catalog key.
- **Target rules:**
  - **Taobao / Tmall** (`item.taobao.com`, `detail.tmall.com`, `detail.tmall.hk`, `h5.m.taobao.com`): extract numeric `id` (and optional `skuId`) from query parameters, returning `taobao:<id>` (or `taobao:<id>?sku=<skuId>`) and `tmall:<id>` (or `tmall:<id>?sku=<skuId>`). Strip all tracking parameters (`spm`, `scm`, `utparam`, `abbucket`, `ns`, `pisk`, `xxc`, etc.).
  - **1688** (`detail.1688.com/offer/<id>.html`, `m.1688.com/offer/<id>.html`): normalize to `1688:<id>`.
  - **JD** (`item.jd.com/<id>.html`, `item.m.jd.com/product/<id>.html`, `npcitem.jd.hk/<id>.html`): normalize to `jd:<id>`.
  - Update `catalogKey()` so `taobao:`, `tmall:`, `1688:`, and `jd:` keys compose cleanly with `storeVariantId` (mirroring the `amazon:` handling) without duplicating `?sku=` or `?variant=`.

### 3. CNY Currency Input Formatting
- **Where:** `apps/orders/src/shared/format.ts`.
- **Change:** Orders' per-team `currency` setting already supports `CNY` and `formatCents` already delegates to `Intl.NumberFormat`. Update `parseDollars()` to strip `¥` (U+00A5) and `￥` (full-width U+FFE5) in addition to `$`, commas, and whitespace (`/[¥￥$,\s]/g`), so pasted Chinese prices like `¥38.50` or `￥120` parse cleanly into cents (`3850`, `12000`).

### 4. CJK-Friendly Browser Search
- **Where:** `apps/orders/src/plugins/catalog/search.ts` (shared by `apps/orders/src/plugins/lists/search.ts`).
- **Problem today:** `tokenize()` splits on whitespace and ASCII punctuation, which leaves an entire Chinese title like `304不锈钢M4内六角螺丝` as one long token that fails substring/word queries like `螺丝` or `内六角`.
- **Change:**
  - Normalize full-width Chinese punctuation (`，。、；：（）【】「」`) as token separators alongside ASCII separators.
  - Split boundaries between CJK Unified Ideographs (`\p{Script=Han}`) and ASCII letters/numbers (`M4内六角` → `m4`, `内六角`).
  - Tokenize CJK runs using `Intl.Segmenter("zh-CN", { granularity: "word" })` when available, plus CJK bigrams (and unigrams for single-character queries) so partial Chinese terms always match reliably in the browser without shipping a heavy dictionary bundle.
  - Guard `fuzzy` in `MiniSearch` options so CJK tokens use exact/segmented matching rather than Levenshtein edit distance (preventing noisy false positives on 2-character Chinese words).

### 5. Native Chinese Logistics Tracking
- **Where:** `apps/orders/src/plugins/receiving/receiving-page.tsx` (`trackingUrl`).
- **Change:** Extend `trackingUrl(tracking)` to recognize common Mainland China courier tracking number formats while keeping existing UPS, USPS, and FedEx detection intact:
  - **SF Express (顺丰):** `/^SF\d{13,15}$/i` → label `顺丰 SF`, link to SF tracking / Kuaidi100.
  - **JD Logistics (京东物流):** `/^JD[A-Z0-9]{11,15}$/i` → label `京东物流`, link to JD Logistics / Kuaidi100.
  - **YTO (圆通):** `/^YT\d{13}$/i` → label `圆通 YTO`, link to Kuaidi100.
  - **ZTO (中通), STO (申通), Yunda (韵达), EMS / China Post:** prefix/length matchers (e.g., `77\d{13}`, `78\d{12}`, `75\d{12}`, `43\d{13}`, `E[A-Z]\d{9}CN`, etc.) linking to `https://www.kuaidi100.com/chaxun?nu=<tracking>`.
  - When a team's currency is `CNY` (or when an unrecognized numeric waybill matches common 10–15 digit Chinese courier patterns), prefer `kuaidi100.com` over `google.com/search` (which is unreachable without a VPN in Mainland China).

---

## Phased Plan and Acceptance Criteria

| Step | Phase | What | Acceptance criteria | Status |
| --- | --- | --- | --- | --- |
| CN.0 | Day-1 smoke test | Deploy a minimal free Cloudflare Worker calling `api.dingtalk.com/v1.0/oauth2/accessToken` and `oapi.dingtalk.com/topapi/user/getbyunionid` with the DingTalk app's IP whitelist left blank | Documented pass/fail result for error `60020`. If pass: confirm direct Workers calls. If fail: confirm static-IP proxy spec (`DINGTALK_API_PROXY_URL`) | Done (2026-12-08: passed from CF `HKG` edge — `accessToken` 200, `getbyunionid` 200/`40035`, `department/listsub` 200/`60011`, no `60020`) |
| CN.1 | DingTalk client & test harness | Create `@g3/dingtalk` (`packages/dingtalk`) and `@g3/testing/dingtalk` (`packages/testing/src/dingtalk.ts`) with OAuth, `getbyunionid`, `batchSend` (20-user chunking), and HMAC-SHA256 Custom Group Robot webhook signing | Unit tests pass under `pnpm test` without Cloudflare credentials; SPDX `AGPL-3.0-only` headers and `package.json` license pass `pnpm lint:license` | Done |
| CN.2 | G3ID schema & chat layer | Add D1 migration (`dingtalk_installations`, `dingtalk_webhooks`, `core_user_identities` provider `'dingtalk'` + cached org `userid`), KV `accessToken` caching (6,900 s TTL), and DingTalk support in `workers/g3id/src/lib/chat.ts` & `lib/member-dm.ts` | `/chat/dm-members`, `/chat/dm-admins`, and `/chat/message` work for DingTalk; >20-recipient DMs batch into ≤20/call; `pnpm lint:tenancy` and isolation tests (`checkIsolation`, `checkTeamMove`, `checkTeamDeletion`) pass | Done |
| CN.3 | DingTalk OAuth, org check & missing email | Add `workers/g3id/src/routes/auth/dingtalk.ts` implementing two-step OAuth + `contact_type === 0` org verification, `unionId` matching, and missing-email handling (`dingtalk+<unionId>@dingtalk.invalid`) | Returning users match by `unionId`; external contacts (`contact_type !== 0`) are rejected; users without DingTalk email complete sign-up cleanly and trigger admin approval DMs | Done |
| CN.4 | DingTalk UI & Portal admin | Update ID sign-in/sign-up pages, Portal Integrations (connect/disconnect DingTalk Enterprise Internal App + manage Custom Group Robot webhooks), Account linking, `useTeamChat`/`chatName`, and `DEMO_BLOCKED` | Admins can connect DingTalk and add/remove signed group webhooks; Shop and Portal Notifications can target registered webhooks; demo blocks all DingTalk mutations | Done |
| CN.5 | Live DingTalk verification | Run `pnpm dev` with `.dev.vars` against a real DingTalk test org | Verified live OAuth sign-in, org check, 1-on-1 DM delivery, and signed group webhook post | Pending live check |
| CN.6 | Orders product keys & CNY input | Add Taobao/Tmall (`id` + `skuId`), 1688, and JD normalization in `workers/orders/src/lib/product-key.ts`; accept `¥`/`￥` in `parseDollars` (`apps/orders/src/shared/format.ts`) | Distinct Taobao/Tmall URLs no longer collide on `item.taobao.com/item.htm`; tracking params stripped; `¥38.50` and `￥120` parse accurately; unit tests pass | Done |
| CN.7 | Orders share-text parsing | Parse pasted Taobao/Tmall/1688/JD URLs and mobile share snippets in `apps/orders/src/plugins/catalog/link-match.ts`, `catalog-page.tsx`, and `request-composer.tsx` | Pasting `【淘宝】https://e.tb.cn/... 「商品名」` extracts clean URL + title and opens the manual request form prefilled without scraping | Done |
| CN.8 | Orders CJK search & CN logistics | Add CJK-friendly tokenization to `apps/orders/src/plugins/catalog/search.ts` (and `lists/search.ts`); add Chinese courier detection and `kuaidi100.com` links to `trackingUrl()` in `apps/orders/src/plugins/receiving/tracking.ts` | Mixed CJK/ASCII catalog and request queries match reliably; SF/ZTO/YTO/Yunda/STO/JD/EMS tracking numbers open Chinese tracking links; existing English search and US carrier tests still pass | Done |
| CN.9 | Self-hosted docs & deploy guide | Document single-team DingTalk setup (app permissions, callback URI, IP whitelist / optional proxy, group webhooks) and Mainland China Orders settings (`CNY`) in `docs/deploy.md` and relevant `AGENTS.md` files | `pnpm lint`, `pnpm lint:license`, `pnpm lint:tenancy`, `pnpm lint:text-fields`, `pnpm configure --check`, `pnpm -r --if-present typecheck`, and `pnpm -r --if-present test` all pass | Done |

## Decisions

| Decision | Choice | Status |
| --- | --- | --- |
| DingTalk app model | Single-team Enterprise Internal App (企业内部应用); multi-team ISV SaaS out of scope | Confirmed |
| Group broadcast mechanism | Custom Group Robot Webhooks with HMAC-SHA256 `加签` (no DingTalk "list all groups" API exists) | Confirmed |
| 1-on-1 DM mechanism | Enterprise Internal App Robot `oToMessages/batchSend` (up to 20 `userIds`/call) with D1-cached org `userid` and KV-cached `accessToken` | Confirmed |
| Static-IP egress proxy for `oapi.dingtalk.com` | Direct Cloudflare Workers calls confirmed by CN.0 (no `60020` with blank IP whitelist); `DINGTALK_API_PROXY_URL` remains an optional fallback only | Confirmed |
| Mainland China e-commerce lookup | Link/share-text parsing + manual entry only; no browser extension or server-side scraping | Confirmed |
