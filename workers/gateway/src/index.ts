// SPDX-License-Identifier: AGPL-3.0-only
import {
  type AppName,
  CARRIED_STORAGE_KEYS,
  CARRY_FRAGMENT,
  CONSOLE_HOSTS,
  DEMO_HOST_LABEL,
  DEV_DOMAIN,
  DOCS_HOSTS,
  appOfPath,
  currentTeamUrl,
  demoTeamId,
  externalAppOf,
  isAllowedOrigin,
  isStaging,
  platformHost,
  platformLabel,
  portalAppLabels,
  site,
  teamAppUrl,
  teamAppUrlVia,
  teamHostLabel,
  teamKey,
  teamOfHost,
  teamOriginVia,
} from "@g3/site-config";
import devPorts from "../../../.dev-ports.json";
import { limitRequestBody } from "./body-limit";
import { type DemoEnv, checkDemoRequest } from "./demo";
import { teamIcon } from "./icons";
import { type RateLimitEnv, checkRateLimit } from "./rate-limit";

// The one worker on the platform's domain (and *.<domain>, the site team's own, for its retired
// addresses): works out the team from the hostname and the app from the path, and sends the
// request to that app's worker, without the app's path (/orders/requests → /requests). Each app's
// worker serves the app's page and its API at /api (see @g3/site-config/worker). <platform> is
// site.ts's `platformDomain`, where every team's apps are, G3's included; <domain> its `domain`,
// G3's own (its public website).
//   <platform>/, www.<platform>/   → the platform worker: public site and team sign-up
//   admin.<platform>/              → the platform worker: the operators' console
//   docs.<platform>/               → the platform worker: the docs (setting up and using each app)
//   <number>.<platform>/<app>/...  → the app, for FRC team <number> (its API at /<app>/api)
//   <number>.<platform>/platform/api/...
//                                  → the platform's API, for the team
//   <number>.<platform>/...        → anything else: that team's home (Portal)
//   ftc<number>.<platform>/...     → the same, for FTC team <number>
//   <number>-<app>.<platform>/...  → the old form, one host per app: a page saying the address
//                                    changed, with Continue to <number>.<platform>/<app>; anything
//                                    else a 308 there (/api/~<other> to /<other>/api). A WebSocket
//                                    upgrade, which can't follow a redirect, is answered as if it
//                                    came to the new address: an edge box's link, until its agent
//                                    rewrites its address
//   <slug>-external-<number>.<platform>
//                                  → a team's own app on its own server (planned:
//                                    docs/roadmap/connections.md), never a path on the team's
//                                    address; "No such app" for now
//   demo.<platform>/               → redirected to the public demo team's home (roadmap Phase 5)
//   id.<platform>/                 → G3ID, for no team: where sign-in providers call back
//                                    (`signInCallbackApiUrl`); the team is in the sign-in's state
//   <app>.<domain>, api.<app>.<domain>, id.<domain>, admin.<domain>
//                                  → 410 Gone, naming the new address: G3's old addresses, retired
//   any other <x>.<platform>       → the platform's not-found page (JSON 404 for API calls)
//   anything else                  → passed on to wherever its DNS points (www)
// /api/internal/... is for workers only (over service bindings) and never answered here.
//
// Local dev (roadmap 2.9; `LOCAL_DEV` in wrangler.toml's dev settings, `pnpm dev`): the gateway
// runs on one port (8796), with gearbox.localhost standing for the platform's domain:
// gearbox.localhost:8796 is the platform, 9999.gearbox.localhost:8796/orders team 9999's Orders.
// /api goes to each app's local worker, pages to its Vite dev server (.dev-ports.json), whole:
// each app's Vite server serves it under its path.
//
// Staging (roadmap 0.2, `define` in wrangler.toml's [env.staging]): the same, with every platform
// address staging's (`platformHost` in @g3/site-config): 1648-dev.g3robotics.com/orders, the
// platform at dev.g3robotics.com. Its routes are only those names, and G3's retired addresses stay
// production's.
//
// On the way it keeps teams apart (roadmap step 2.3):
// - A team moved to another id (it changed program: the platform's src/moves.ts) is "moving" while
//   its data moves: its pages get a short page saying so, its API 503, except the platform's own
//   (the admin's page that started it). Once it's moved, its old addresses send pages to the same
//   page at the new ones and pass API calls on to the team (devices and webhooks set up with the
//   old address keep working), until another team signs up with the old id.
// - A team-number host only answers for a team the platform has (signed up and active), and an
//   app (its path on the team's address) only for an app the team has switched on (roadmap 4.6):
//   any other answers "not enabled". Sign-in, the team's home and the platform's API are always on.
//   What the platform says is remembered for a minute, so a change shows within one.
// - A session belonging to another team's member is dropped: the app sees a signed-out request.
// - An /api request from another team's page (its Origin) is refused. Every app's CORS allows the
//   whole domain, so without this one team's page could call another team's API with a member's
//   cookie.
// - The public demo team's API (site.demo) is checked first (./demo.ts): blocked routes, a rate
//   limit on changes, no uploads, and only text the demo already has.
// - The app gets the team and the signed-in user as headers (IDENTITY_HEADERS); copies a client
//   sent are removed first. Apps don't rely on them yet; production app workers have no
//   workers.dev address, so these headers can only come from here.

/** An app, or the platform itself. */
type Worker = AppName | "platform";

export type Env = Record<(typeof BINDINGS)[Worker], Fetcher> &
  DemoEnv &
  RateLimitEnv & {
    /** "true" in local dev (see above). */
    LOCAL_DEV?: string;
  };

/** The service binding for each worker (wrangler.toml). */
const BINDINGS = {
  platform: "PLATFORM",
  id: "G3ID",
  portal: "PORTAL",
  shop: "SHOP",
  pit: "PIT",
  orders: "ORDERS",
  edge: "EDGE",
  scouting: "SCOUTING",
  skillTree: "SKILL_TREE",
  attendance: "ATTENDANCE",
  inventory: "INVENTORY",
  schedule: "SCHEDULE",
  network: "NETWORK",
} as const satisfies Record<Worker, string>;

/** Headers only the gateway sets. */
export const IDENTITY_HEADERS = {
  /** The team the hostname is for: its id, "frc1648" or "ftc12345". */
  team: "X-Team-Id",
  /** The signed-in user, when their session belongs to that team. */
  user: "X-User-Id",
  /** "oauth", or "pin" on a shop kiosk. */
  sessionType: "X-Session-Type",
  /** Comma-separated: "admin", "mentor" (never on a kiosk PIN session). */
  roles: "X-User-Roles",
} as const;

/** `team` is null on platform hosts, which serve every team. */
type Route = { app: Worker; team: string | null };

/** Platform hosts: the same for every team. */
const PLATFORM_ROUTES = new Map<string, Route>([
  [platformHost(""), { app: "platform", team: null }],
  [platformHost("www"), { app: "platform", team: null }],
  ...CONSOLE_HOSTS.map((host): [string, Route] => [host, { app: "platform", team: null }]),
  ...DOCS_HOSTS.map((host): [string, Route] => [host, { app: "platform", team: null }]),
  [platformHost("id"), { app: "id", team: null }],
]);

/**
 * G3's old addresses on its own domain, retired when it moved to the platform's: each app's
 * (<web>.<domain>) and its older API address (api.<web>.<domain>), and the sign-in callback and
 * console hosts. Each maps to the address to use instead.
 */
const RETIRED_HOSTS = new Map<string, string>(
  // Staging has none: they're production's.
  isStaging
    ? []
    : [
        ...(Object.keys(site.apps) as AppName[]).flatMap((app): [string, string][] => {
          const { web } = site.apps[app];
          // An app made since the move never had an address there.
          if (web === null) return [];
          return [
            [`${web}.${site.domain}`, teamAppUrl(teamKey, app)],
            [`api.${web}.${site.domain}`, `${teamAppUrl(teamKey, app)}/api`],
          ];
        }),
        [`id.${site.domain}`, `https://${platformHost("id")}`],
        [`admin.${site.domain}`, `https://${platformHost("admin")}`],
      ],
);

/** A retired address's replacement (see RETIRED_HOSTS), or null. */
export function retiredHost(hostname: string): string | null {
  return RETIRED_HOSTS.get(hostname) ?? null;
}

/** 410 Gone for a retired address: a short page naming the new one (JSON for API calls). */
function gone(request: Request, moved: string): Response {
  const accept = request.headers.get("Accept") ?? "";
  if (!accept.includes("text/html")) {
    return Response.json(
      { error: `This address was retired. Use ${moved} instead.`, use: moved },
      { status: 410 },
    );
  }
  const page = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>This address has moved</title><body style="font-family:system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1rem;line-height:1.5"><h1>This address has moved</h1><p>It no longer works. Use <a href="${moved}">${moved}</a> instead, and update your bookmarks.</p></body>`;
  return new Response(page, {
    status: 410,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}

/**
 * Where a request goes: the app (or the platform), its team (null on platform hosts, which serve
 * every team), the path the app sees (`rest`: /orders/requests → /requests), and what was taken off
 * it (`prefix`: "/orders"; "" for Portal and platform hosts).
 */
type Target = Route & { prefix: string; rest: string };

/**
 * The app and team an address is for; "unknown app" for a team's own app (not served yet:
 * docs/roadmap/connections.md); null for a hostname that isn't an app at all. On a team's address
 * the first path segment names the app (appOfPath); anything else is Portal's.
 */
export function route(hostname: string, pathname = "/"): Target | "unknown app" | null {
  const known = PLATFORM_ROUTES.get(hostname);
  if (known) return { ...known, prefix: "", rest: pathname };
  const team = teamOfHost(hostname);
  if (team === null) return externalAppOf(hostname) ? "unknown app" : null;
  return { team, ...appOfPath(pathname) };
}

/**
 * Whether a page at `origin` may call a team's API: one of the team's own pages, or a page of no
 * team (www, the platform's hosts; localhost in local dev). A platform host's API takes any of the
 * domain's but a team's own app's.
 */
function originAllowed(origin: string, team: string | null, local: boolean): boolean {
  // A page on the dev gateway is checked as the platform address it stands for.
  const stands = local ? fromLocalHost(new URL(origin).hostname) : null;
  const checked = stands ? `https://${stands}` : origin;
  if (!isAllowedOrigin(checked, local)) return false;
  const host = new URL(checked).hostname;
  if (externalAppOf(host) || currentTeamUrl(checked)) return false;
  const from = teamOfHost(host);
  return team === null || from === null || from === team;
}

// Lookups through the platform and G3ID, remembered for a minute in this isolate: a team never disappears in a
// minute, and a session's team never changes (an account belongs to one team). A session signed
// out in that minute still gets identity headers; apps still check the session with G3ID
// themselves, and must not trust the headers alone until that's handled (roadmap Phase 3).
const TTL_MS = 60_000;
const MAX_ENTRIES = 1000;

function memo<T>() {
  const entries = new Map<string, { value: T; until: number }>();
  return async (key: string, load: () => Promise<T>): Promise<T> => {
    const hit = entries.get(key);
    if (hit && hit.until > Date.now()) return hit.value;
    const value = await load();
    if (entries.size >= MAX_ENTRIES) entries.clear();
    entries.set(key, { value, until: Date.now() + TTL_MS });
    return value;
  };
}

/**
 * A team's apps that are on (null: no such team; "all": the platform didn't say), or where it's
 * moved to, or that it's moving.
 */
type TeamApps = readonly string[] | "all" | null | { movedTo: string } | "moving";
const teamApps = memo<TeamApps>();

/** Always on for every team: sign-in, the team's home, and the platform's own API. */
const ALWAYS_ON = new Set<Worker>(["id", "portal", "platform"]);

async function loadTeamApps(env: Env, team: string): Promise<TeamApps> {
  let res: Response;
  try {
    res = await env.PLATFORM.fetch(`http://platform/api/teams/${team}`);
  } catch (err) {
    // The site's own team keeps working while the platform is down.
    if (team === teamKey) return "all";
    throw err;
  }
  if (res.status === 404) {
    const { movedTo } = (await res.json().catch(() => ({}))) as { movedTo?: unknown };
    return typeof movedTo === "string" && movedTo !== team ? { movedTo } : null;
  }
  if (!res.ok) {
    if (team === teamKey) return "all";
    throw new Error(`platform /teams: ${res.status}`);
  }
  const { apps, moving } = (await res.json()) as { apps?: string[]; moving?: boolean };
  if (moving) return "moving";
  // A platform from before the app library: every app.
  return apps ?? "all";
}

/** The apps of a team that's here: what the platform said, its moves aside. */
type OnApps = readonly string[] | "all";

const appEnabled = (apps: OnApps, app: Worker) =>
  ALWAYS_ON.has(app) || apps === "all" || apps.includes(app);

/** The same page at the team's new address (a team that moved: see above). */
function movedPage(url: URL, to: string, local: boolean): Response {
  const moved = new URL(
    `${url.pathname}${url.search}`,
    teamOriginVia(local ? url.origin : undefined, to),
  );
  return Response.redirect(moved.toString(), 302);
}

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);

/**
 * Carries what the device kept on the old address (CARRIED_STORAGE_KEYS) to the new one, in the
 * Continue link's fragment, which @g3/ui reads (carry.ts). Each origin has its own storage. At
 * most CARRY_LIMIT characters: an address can't be much longer.
 */
const CARRY_LIMIT = 60_000;
const carryScript = `(function(){try{var keep=${CARRIED_STORAGE_KEYS.toString()},out={},size=0,any=false;for(var i=0;i<localStorage.length;i++){var k=localStorage.key(i);if(!k||!keep.test(k))continue;var v=localStorage.getItem(k);if(v===null||size+k.length+v.length>${CARRY_LIMIT})continue;size+=k.length+v.length;out[k]=v;any=true}if(any){var a=document.querySelector("a.continue");a.href=a.href.split("#")[0]+"#${CARRY_FRAGMENT}"+encodeURIComponent(JSON.stringify(out))}}catch(e){}})();`;

/** An old one-host-per-app address (see above): a page saying so, with Continue to the new one. */
function addressChanged(to: string): Response {
  const href = escapeHtml(to);
  const body = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="origin"><title>This address has changed</title><style>body{font-family:system-ui,sans-serif;margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f4f6f7;color:#1a1a1a}main{max-width:30rem;padding:1.5rem}p{line-height:1.5}code{word-break:break-all}a.continue{display:inline-block;margin-top:.5rem;padding:.6rem 1.4rem;border-radius:.5rem;background:#1a1a1a;color:#fff;text-decoration:none;font-weight:600}@media (prefers-color-scheme:dark){body{background:#171717;color:#ededed}a.continue{background:#ededed;color:#171717}}</style></head><body><main><h1>This address has changed</h1><p>Each team's Gearbox apps are now on one address, with the app's name after the team's. Update your bookmarks and anything else that saved this address. The new one is:</p><p><code>${href}</code></p><a class="continue" href="${href}">Continue</a></main><script>${carryScript}</script></body></html>`;
  return new Response(body, {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}

/**
 * An installed app's service worker on an old address (Pit's and Shop's, `sw.js`): one that
 * removes itself and reloads its pages, which then get the notice above. Without it, the old one
 * would keep showing the app it saved and never reach the new address.
 */
const SERVICE_WORKER = "/sw.js";
function retireServiceWorker(): Response {
  const script = `self.addEventListener("install",function(){self.skipWaiting()});self.addEventListener("activate",function(e){e.waitUntil(self.registration.unregister().then(function(){return caches.keys()}).then(function(keys){return Promise.all(keys.map(function(k){return caches.delete(k)}))}).then(function(){return self.clients.matchAll({type:"window"})}).then(function(clients){clients.forEach(function(c){c.navigate(c.url)})}))});`;
  return new Response(script, {
    headers: { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" },
  });
}

/** A team whose data is moving to its new id (see above): a short page, or 503 for an API call. */
function moving(request: Request): Response {
  const message = "This team's Gearbox is moving to its new address.";
  if (!(request.headers.get("Accept") ?? "").includes("text/html")) {
    return Response.json({ error: `${message} Try again in a minute.` }, { status: 503 });
  }
  const body = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="30"><title>Moving</title><style>body{font-family:system-ui,sans-serif;margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f4f6f7;color:#1a1a1a}@media (prefers-color-scheme:dark){body{background:#171717;color:#ededed}}main{max-width:28rem;padding:1.5rem;text-align:center}</style></head><body><main><h1>${message}</h1><p>This takes a minute or two. The page reloads by itself.</p></main></body></html>`;
  return new Response(body, {
    status: 503,
    headers: { "Content-Type": "text/html; charset=utf-8", "Retry-After": "30" },
  });
}

/**
 * A team-number address for a team the platform doesn't have: a page goes to the platform's
 * team-not-found page (another number, or sign it up); an API call gets JSON.
 */
function noSuchTeam(request: Request, url: URL, team: string, local: boolean): Response {
  if (!wantsPage(request, url)) return json(404, "No such team.");
  const label = teamHostLabel(team);
  return Response.redirect(`${platformOrigin(url, local)}/team-not-found?team=${label}`, 302);
}

/**
 * An address on the platform's domain that's nothing (no app, no team pattern): a page goes to
 * the platform's not-found page, naming the address; anything else gets JSON.
 */
function nothingHere(request: Request, url: URL, local: boolean, error: string): Response {
  if (!wantsPage(request, url)) return json(404, error);
  const host = encodeURIComponent(url.hostname);
  return Response.redirect(`${platformOrigin(url, local)}/not-found?host=${host}`, 302);
}

/** A browser asking for a page (not an API call). */
function wantsPage(request: Request, url: URL): boolean {
  const { rest } = appOfPath(url.pathname);
  const isApi = rest === "/api" || rest.startsWith("/api/");
  return !isApi && (request.headers.get("Accept") ?? "").includes("text/html");
}

/** The platform's own site: https://<platform>, or in dev the gateway's gearbox.localhost. */
function platformOrigin(url: URL, local: boolean): string {
  if (!local) return `https://${platformHost("")}`;
  return `${url.protocol}//${DEV_DOMAIN}${url.port ? `:${url.port}` : ""}`;
}

/** The team's home (its address's root), or the platform's for a platform host. */
function homeOf(url: URL, team: string | null, local: boolean): string {
  if (team === null) return platformOrigin(url, local);
  return teamOriginVia(local ? url.origin : undefined, team);
}

/** An app the team hasn't switched on: a short page (JSON for API calls). */
function notEnabled(request: Request, app: Worker, home: string): Response {
  const name = app in portalAppLabels ? portalAppLabels[app as keyof typeof portalAppLabels] : app;
  const message = `${name} isn't switched on for this team.`;
  const accept = request.headers.get("Accept") ?? "";
  if (!accept.includes("text/html")) {
    return Response.json({ error: message, code: "app_not_enabled" }, { status: 404 });
  }
  const body = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${name} isn't on</title><style>body{font-family:system-ui,sans-serif;margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f4f6f7;color:#1a1a1a}@media (prefers-color-scheme:dark){body{background:#171717;color:#ededed}}main{max-width:28rem;padding:1.5rem;text-align:center}a{color:inherit}</style></head><body><main><h1>${message}</h1><p>A team admin can switch it on on the team's <a href="${home}/admin/apps">Manage Apps</a> page.</p><p><a href="${home}/">Back to the team's home</a></p></main></body></html>`;
  return new Response(body, {
    status: 404,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}
const sessionIdentity = memo<Identity | null>();

type Identity = {
  id: string;
  teamId: string;
  sessionType?: "oauth" | "pin";
  isAdmin?: boolean;
  isMentor?: boolean;
};

async function loadIdentity(env: Env, sessionCookie: string): Promise<Identity | null> {
  const res = await env.G3ID.fetch(
    new Request("http://g3id/api/auth/me?includeIdentities=false", {
      headers: { Cookie: sessionCookie },
    }),
  );
  return res.ok ? ((await res.json()) as Identity) : null;
}

const SESSION_COOKIE = /(?:^|;\s*)g3_session=([^;]*)/;

function withoutSessionCookie(cookie: string): string {
  return cookie
    .split(/;\s*/)
    .filter((part) => !part.startsWith("g3_session="))
    .join("; ");
}

/**
 * Every app is https only. A page opened over http would send an http Origin, which no app's API
 * accepts, so an http request goes to https first (308 keeps the method and body). Null for https.
 */
export function toHttps(url: URL): Response | null {
  if (url.protocol !== "http:") return null;
  const secure = new URL(url);
  secure.protocol = "https:";
  return Response.redirect(secure.toString(), 308);
}

const json = (status: number, error: string) => Response.json({ error }, { status });

/**
 * Local dev: the platform address a dev hostname stands for, or null. gearbox.localhost stands for
 * the platform's domain (and so does plain localhost).
 */
export function fromLocalHost(hostname: string): string | null {
  if (hostname === DEV_DOMAIN || hostname === "localhost") return platformHost("");
  if (hostname.endsWith(`.${DEV_DOMAIN}`)) {
    return platformHost(hostname.slice(0, -DEV_DOMAIN.length - 1));
  }
  return null;
}

/** Local dev: each app's Vite dev server, which serves its pages (.dev-ports.json). */
/** Each app's Vite dev server (Edge has no pages: the gateway sends them to Portal's Boxes). */
const DEV_APPS: Record<Exclude<Worker, "edge">, keyof typeof devPorts.apps> = {
  platform: "platform",
  id: "g3id",
  portal: "portal",
  shop: "shop",
  pit: "pit",
  orders: "orders",
  scouting: "scouting",
  skillTree: "skill-tree",
  attendance: "attendance",
  inventory: "inventory",
  schedule: "schedule",
  network: "network",
};

function devPage(request: Request, url: URL, app: Worker): Promise<Response> {
  if (app === "edge") return Promise.resolve(json(404, "Edge has no pages."));
  const page = new URL(`${url.pathname}${url.search}`, devPorts.apps[DEV_APPS[app]].url);
  return fetch(new Request(page.toString(), request));
}

export default {
  async fetch(incoming: Request, env: Env): Promise<Response> {
    let request = incoming;
    const url = new URL(request.url);
    const localHost = env.LOCAL_DEV === "true" ? fromLocalHost(url.hostname) : null;
    const local = localHost !== null;
    const host = localHost ?? url.hostname;
    // Before routing, team/icon/session lookups, or any service-binding fetch.
    if (!local) {
      const limited = await checkRateLimit(request, env);
      if (limited) return limited;
    }
    const bodyChecked = await limitRequestBody(request);
    if (bodyChecked instanceof Response) return bodyChecked;
    request = bodyChecked;
    if (platformLabel(host) === DEMO_HOST_LABEL) {
      const home = teamAppUrlVia(local ? url.origin : undefined, demoTeamId, "portal");
      return Response.redirect(`${home}/`, 302);
    }
    // The old form, one host per app (1648-orders): a page says the address changed, with
    // Continue to the same page at the current one (1648.<platform>/orders); anything else is
    // redirected there (308 keeps an API call's method and body). A WebSocket upgrade can't follow
    // a redirect, so an edge box's link on its old address is answered as if it came to the new
    // one, until its agent rewrites the address itself.
    const current = currentTeamUrl(url);
    let routed = url;
    if (current) {
      if (url.pathname === SERVICE_WORKER) return retireServiceWorker();
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
        if (wantsPage(request, url)) return addressChanged(current);
        return Response.redirect(current, 308);
      }
      routed = new URL(current);
    }
    const routedHost = local
      ? (fromLocalHost(routed.hostname) ?? routed.hostname)
      : routed.hostname;
    const target = route(routedHost, routed.pathname);
    // Any other name on the platform's domain is nothing: the platform's not-found page.
    if (target === null && platformLabel(host) !== null) {
      return nothingHere(request, url, local, "Nothing is here.");
    }
    if (target === null) {
      const moved = retiredHost(url.hostname);
      if (moved) return gone(request, moved);
      // Not an app: let the request go where its DNS record points (a worker's own route doesn't
      // run again for its subrequests). If nothing is behind it, Cloudflare answers with an error.
      try {
        return await fetch(request);
      } catch {
        return new Response("Nothing is here.", { status: 502 });
      }
    }
    if (target === "unknown app") return nothingHere(request, url, local, "No such app.");

    const insecure = local ? null : toHttps(url);
    if (insecure) return insecure;

    let { team } = target;
    // The path the app sees: its own (/requests, /api/requests), without its path on the team's
    // address (/orders).
    const path = target.rest;
    const isApi = path === "/api" || path.startsWith("/api/");
    let apps: OnApps = "all";
    if (team !== null) {
      const lookup = (id: string) => teamApps(id, () => loadTeamApps(env, id));
      let found: TeamApps;
      try {
        found = await lookup(team);
        // A team that moved: its pages go to its new address, its API calls on to it.
        if (found !== null && typeof found === "object" && "movedTo" in found) {
          if (!isApi) return movedPage(routed, found.movedTo, local);
          team = found.movedTo;
          found = await lookup(team);
        }
      } catch (err) {
        console.error("[gateway] team lookup", err);
        return json(503, "Please try again in a minute.");
      }
      if (found === null || (typeof found === "object" && "movedTo" in found)) {
        return noSuchTeam(request, url, team, local);
      }
      // While it's moving only the platform's own API answers (the page that started the move).
      if (found === "moving") {
        if (target.app !== "platform") return moving(request);
        apps = "all";
      } else apps = found;
    }
    const home = homeOf(routed, team, local);
    // Edge has no pages (docs/roadmap/edge.md): its address is only for boxes' API calls, and its
    // Boxes page is in the team's home's admin. The platform has no pages on a team's address.
    if (!isApi && target.app === "edge") return Response.redirect(`${home}/admin/boxes`, 302);
    if (!isApi && target.app === "platform" && team !== null) {
      return Response.redirect(`${home}/`, 302);
    }
    if (!appEnabled(apps, target.app)) return notEnabled(request, target.app, home);

    // The request as the app's worker sees it: its own path (production; in dev, pages keep the
    // whole path, which the app's Vite server is set up for).
    const forward = new URL(routed);
    forward.pathname = path;
    // An installed app's icons, in the team's color (./icons.ts).
    if (team !== null && !isApi) {
      const original = (file: string) => {
        const fileUrl = new URL(local ? `${target.prefix}${file}` : file, routed);
        const plain = new Request(fileUrl.toString(), {
          headers: { [IDENTITY_HEADERS.team]: team },
        });
        return local ? devPage(plain, fileUrl, target.app) : env[BINDINGS[target.app]].fetch(plain);
      };
      const icon = await teamIcon(request, forward, target.prefix, team, env.G3ID, original);
      if (icon) return icon;
    }
    const headers = new Headers(request.headers);
    for (const name of Object.values(IDENTITY_HEADERS)) headers.delete(name);
    if (team !== null) headers.set(IDENTITY_HEADERS.team, team);

    if (isApi) {
      const origin = request.headers.get("Origin");
      if (origin && !originAllowed(origin, team, local)) {
        return json(
          403,
          isAllowedOrigin(origin, local)
            ? "Requests from another team's pages aren't allowed."
            : "Requests from this page aren't allowed.",
        );
      }

      const cookie = request.headers.get("Cookie") ?? "";
      const session = cookie.match(SESSION_COOKIE)?.[1];
      if (session && team !== null) {
        const user = await sessionIdentity(session, () =>
          loadIdentity(env, `g3_session=${session}`),
        );
        if (user && user.teamId === team) {
          headers.set(IDENTITY_HEADERS.user, user.id);
          headers.set(IDENTITY_HEADERS.sessionType, user.sessionType ?? "oauth");
          const roles = [user.isAdmin && "admin", user.isMentor && "mentor"].filter(Boolean);
          headers.set(IDENTITY_HEADERS.roles, roles.join(","));
        } else if (user) {
          // Another team's member: to this team's apps they aren't signed in.
          headers.set("Cookie", withoutSessionCookie(cookie));
        }
      }
    }

    // Local dev: pages come from the app's Vite dev server (workers only serve them in production),
    // which serves an app only under its path with a slash (/orders/): /orders goes there.
    if (local && !isApi && target.prefix && routed.pathname === target.prefix) {
      return Response.redirect(`${routed.origin}${target.prefix}/${routed.search}`, 302);
    }
    if (local && !isApi) return devPage(request, routed, target.app);

    if (path === "/api/internal" || path.startsWith("/api/internal/")) {
      return json(404, "Not found.");
    }
    if (isApi && team === demoTeamId) {
      const refused = await checkDemoRequest(
        request,
        env,
        target.app,
        path.slice("/api".length) || "/",
        url.searchParams,
      );
      if (refused) return refused;
    }
    return env[BINDINGS[target.app]].fetch(
      new Request(forward.toString(), new Request(request, { headers })),
    );
  },
};
