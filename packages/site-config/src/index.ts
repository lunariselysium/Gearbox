// SPDX-License-Identifier: AGPL-3.0-only
import { type HelpPages, helpSlugFor } from "./help.ts";
import { site } from "./site.ts";
import {
  parseExternalAppLabel,
  parseLegacyTeamLabel,
  teamHostLabel,
  teamNumberOf,
  teamOfHostLabel,
  teamProgramOf,
} from "./team-id.ts";

// Everything apps and workers need from site.ts, already put together.

export { site };
export {
  type Hsv,
  contrastRatio,
  hexToHsv,
  hsvToHex,
  isHexColor,
  luminance,
  withHueOf,
} from "./color.ts";
export {
  brandColor,
  builtInBrandColor,
  buttonTextChoices,
  buttonTextColor,
  completeAppOrder,
  customTileKey,
  defaultAppOrder,
  defaultTeamUiSettings,
  fillColor,
  faviconUrl,
  isCustomLinkId,
  isPortalTileKey,
  maxCustomLinks,
  portalAppLabels,
  teamAvatarUrl,
  teamUiDefaults,
  teamUiLinkLabels,
  type ButtonText,
  type CustomLink,
  type CustomTileKey,
  type PortalTileKey,
  type TeamUiColors,
  type TeamUiSettings,
  type TeamUiLinkKey,
} from "./team-ui.ts";

export {
  PROGRAMS,
  type Program,
  externalAppLabel,
  isProgram,
  parseExternalAppLabel,
  parseLegacyTeamLabel,
  parseTeamId,
  programNames,
  teamHostLabel,
  teamIdFor,
  teamLabel,
  teamNumberLabel,
  teamNumberOf,
  teamOfHostLabel,
  teamProgramOf,
} from "./team-id.ts";

export type AppName = keyof typeof site.apps;

/** The Blue Alliance's key for the team ("frc1648"). */
export const teamKey = `frc${site.team.number}`;

declare const __G3_LOCAL_GATEWAY__: string | undefined;
declare const __G3_STAGING__: boolean | undefined;

/**
 * A staging build (roadmap 0.2): set by the siteConfig() Vite plugin when GEARBOX_STAGING=1, and
 * for workers by `define` in their wrangler.toml's [env.staging]. Every address below is then
 * staging's (site.staging).
 */
export const isStaging: boolean = typeof __G3_STAGING__ === "boolean" && __G3_STAGING__;

/** The domain the platform's addresses are on: frcgearbox.com, or staging's. */
export const hostDomain: string = isStaging ? site.staging.domain : site.platformDomain;
const hostSuffix: string = isStaging ? site.staging.suffix : "";

/**
 * A platform address by its label: "1648" → 1648.frcgearbox.com (on staging 1648-dev.g3robotics.com);
 * "" → the platform itself (frcgearbox.com, dev.g3robotics.com).
 */
export function platformHost(label: string): string {
  if (!hostSuffix) return label ? `${label}.${hostDomain}` : hostDomain;
  return `${label ? `${label}${hostSuffix}` : hostSuffix.replace(/^-/, "")}.${hostDomain}`;
}

/** A platform address's label (see platformHost), or null for any other hostname. */
export function platformLabel(hostname: string): string | null {
  if (hostname === platformHost("")) return "";
  if (!hostname.endsWith(`.${hostDomain}`)) return null;
  const first = hostname.slice(0, -hostDomain.length - 1);
  if (first.includes(".")) return null;
  if (!hostSuffix) return first;
  return first.endsWith(hostSuffix) ? first.slice(0, -hostSuffix.length) : null;
}

/**
 * Local dev: the dev gateway (http://localhost:8796, roadmap 2.9), set for pages by the
 * siteConfig() Vite plugin in dev. Every address below then goes through it
 * (http://1648.gearbox.localhost:8796/orders), so links stay on your machine. Undefined in production
 * builds and in workers, which get it as LOCAL_GATEWAY_URL and pass it to teamAppUrlVia.
 */
export const localGateway: string | undefined =
  typeof __G3_LOCAL_GATEWAY__ === "string" ? __G3_LOCAL_GATEWAY__ : undefined;

/**
 * Local dev: the domain that stands for the platform's on the dev gateway. A name under
 * localhost, so it resolves to your machine, but not localhost itself: browsers won't share a
 * cookie for "localhost" across its subdomains, and they do for gearbox.localhost.
 */
export const DEV_DOMAIN = "gearbox.localhost";

/** `host` on the dev gateway: http://<host>.gearbox.localhost:8796 (the domain itself for ""). */
function onGateway(gateway: string, host: string): string {
  const { protocol, port } = new URL(gateway);
  return `${protocol}//${host ? `${host}.` : ""}${DEV_DOMAIN}${port ? `:${port}` : ""}`;
}

/** The platform's address, or given the dev gateway, its address there (http://gearbox.localhost:8796). */
export function platformUrlVia(gateway: string | undefined): string {
  return gateway ? onGateway(gateway, "") : `https://${platformHost("")}`;
}

/**
 * The team the current page is for, from its address (roadmap 2.10): plain localhost is the site
 * team, <number>.<platform domain> (or, in dev, .gearbox.localhost) is team <number>. Outside a
 * browser (workers, builds), the site team.
 */
const pageHost = (globalThis as { location?: { hostname: string } }).location?.hostname;
export const pageTeamId: string = (pageHost ? teamOfHost(pageHost) : null) ?? teamKey;

/** The page's team's number (its FRC or FTC number: see pageTeamProgram). */
export const pageTeamNumber = teamNumberOf(pageTeamId);

/** The page's team's program, FRC or FTC. */
export const pageTeamProgram = teamProgramOf(pageTeamId);

/** The public demo's team (site.demo): its key, "frc9999". */
export const demoTeamId = `frc${site.demo.teamNumber}`;

/** Whether a team is the public demo. */
export function isDemoTeam(teamId: string | null | undefined): boolean {
  return teamId === demoTeamId;
}

/**
 * Whether this page is the public demo's. Its text fields then offer safe text to pick instead of
 * typing (TextField in @g3/ui), and it shows the demo's banner.
 */
export const isDemoPage: boolean = pageHost !== undefined && pageTeamId === demoTeamId;

/** An app's page for the page's team: https://1648.frcgearbox.com/shop (or through the dev gateway). */
export function appUrl(app: AppName): string {
  return teamAppUrlVia(localGateway, pageTeamId, app);
}

/** An app's API (its worker, at /api under the app's path): https://1648.frcgearbox.com/shop/api. */
export function apiUrl(app: AppName): string {
  return `${appUrl(app)}/api`;
}

/**
 * An app's API, called from any page on the team's address: `/<app>/api` (`/api` for Portal). The
 * gateway sends it to that app's worker (Vite's dev proxy does in dev), so the call is
 * same-origin and always for the page's own team. E.g. `${apiPath("id")}/auth/me`. The platform's
 * API for the team is at `/platform/api`.
 */
export function apiPath(app: AppName | "platform"): string {
  const slug = app === "platform" ? PLATFORM_SLUG : appSlug(app);
  return slug ? `/${slug}/api` : "/api";
}

// Teams. Every team has one address on the platform's domain, by its host label (./team-id.ts:
// its number for an FRC team, "ftc<number>" for an FTC team): <label>.<platform domain>. Its home
// (Portal) is the root, and each app a path: /orders, /skill-tree. One origin per team, so a
// team's apps share nothing with another team's. A team's own app on its own server is on a host
// of its own, <slug>-external-<label> (docs/roadmap/connections.md), never a path here. The
// gateway answers them all, and sends the old one-host-per-app form (<label>-<app>) to the
// current one (currentTeamUrl).

/** Each app's path on the team's address (/orders). Portal is the team's home, at the root. */
export const APP_SLUGS = {
  id: "id",
  shop: "shop",
  pit: "pit",
  orders: "orders",
  edge: "edge",
  scouting: "scouting",
  skillTree: "skill-tree",
  attendance: "attendance",
  inventory: "inventory",
  schedule: "schedule",
  network: "network",
} as const satisfies Record<Exclude<AppName, "portal">, string>;

/** The path the platform's API for the team is at (/platform/api): it has no pages there. */
export const PLATFORM_SLUG = "platform";

/** An app's path segment ("skill-tree"), or null for Portal, which is at the root. */
export function appSlug(app: AppName): string | null {
  return app === "portal" ? null : APP_SLUGS[app];
}

const APP_OF_SLUG = new Map<string, Exclude<AppName, "portal">>(
  Object.entries(APP_SLUGS).map(([app, slug]) => [slug, app as Exclude<AppName, "portal">]),
);

/** The app a path segment names ("skill-tree" → skillTree), or null. */
export function appOfSlug(slug: string): Exclude<AppName, "portal"> | null {
  return APP_OF_SLUG.get(slug) ?? null;
}

/**
 * Where a path on a team's address goes: the app (or the platform's API) its first segment names,
 * with the path the app sees (`/orders/requests/4` → orders, `/requests/4`), else Portal with the
 * whole path. `prefix` is what was taken off ("/orders", or "").
 */
export function appOfPath(pathname: string): {
  app: AppName | "platform";
  prefix: string;
  rest: string;
} {
  const match = pathname.match(/^\/([a-z][a-z0-9-]*)(\/.*)?$/);
  const slug = match?.[1];
  const app = slug === PLATFORM_SLUG ? "platform" : slug ? appOfSlug(slug) : null;
  if (!app || !match) return { app: "portal", prefix: "", rest: pathname };
  return { app, prefix: `/${slug}`, rest: match[2] ?? "/" };
}

/** A team's address for an app. */
export function teamAppUrl(teamId: string, app: AppName): string {
  return teamAppUrlVia(localGateway, teamId, app);
}

/**
 * A team's own address, its home: https://1648.frcgearbox.com (https://ftc12345.frcgearbox.com),
 * or, given the local dev gateway (`LOCAL_GATEWAY_URL` in a worker), the same address through it:
 * http://1648.gearbox.localhost:8796.
 */
export function teamOriginVia(gateway: string | undefined, teamId: string): string {
  const label = teamHostLabel(teamId);
  return gateway ? onGateway(gateway, label) : `https://${platformHost(label)}`;
}

/**
 * A team's address for an app (https://1648.frcgearbox.com/orders, Portal's at the root:
 * https://1648.frcgearbox.com), or the same through the dev gateway (see teamOriginVia).
 */
export function teamAppUrlVia(gateway: string | undefined, teamId: string, app: AppName): string {
  const slug = appSlug(app);
  return `${teamOriginVia(gateway, teamId)}${slug ? `/${slug}` : ""}`;
}

/** A hostname's first label on the platform's domain or the dev gateway's, or null. */
function labelOf(hostname: string): string | null {
  return hostname.endsWith(`.${DEV_DOMAIN}`)
    ? hostname.slice(0, -DEV_DOMAIN.length - 1)
    : platformLabel(hostname);
}

/** The team a hostname belongs to (its id, "frc1648" or "ftc12345"), or null for any other hostname. */
export function teamOfHost(hostname: string): string | null {
  // Plain localhost (each app on its own dev port) is the site's team.
  if (hostname === "localhost") return teamKey;
  const label = labelOf(hostname);
  return label ? teamOfHostLabel(label) : null;
}

/**
 * The team and app an address is on (1648.frcgearbox.com/skill-tree/… → frc1648, skillTree; the
 * team's root → portal), on the platform's domain or the dev gateway's; null for any other host.
 * The platform's API path (/platform/api) counts as Portal's: it has no pages.
 */
export function teamAddressOf(url: URL | string): { team: string; app: AppName } | null {
  const { hostname, pathname } = typeof url === "string" ? new URL(url) : url;
  const team = teamOfHost(hostname);
  if (!team) return null;
  const { app } = appOfPath(pathname);
  return { team, app: app === "platform" ? "portal" : app };
}

/** A team's own app's host (<slug>-external-<label>): its team and slug, or null. */
export function externalAppOf(hostname: string): { team: string; slug: string } | null {
  const label = labelOf(hostname);
  return label ? parseExternalAppLabel(label) : null;
}

/**
 * An address in the old form, one host per app (https://1648-orders.frcgearbox.com/requests,
 * staging's 1648-orders-dev.g3robotics.com, the dev gateway's 1648-orders.gearbox.localhost), at
 * the current one (https://1648.frcgearbox.com/orders/requests), or null for any other address.
 * Its /api is the app's (/orders/api), and its /api/~<app> another app's (/<app>/api). On
 * production's, staging's and the dev gateway's domains whatever this build is, so a device set up
 * with an old address (an edge box's EDGE_WORKER_URL) can rewrite it.
 */
export function currentTeamUrl(url: URL | string): string | null {
  const old = new URL(url);
  const dot = old.hostname.indexOf(".");
  if (dot < 1) return null;
  const first = old.hostname.slice(0, dot);
  const domain = old.hostname.slice(dot + 1);
  if (![site.platformDomain, site.staging.domain, DEV_DOMAIN].includes(domain)) return null;
  const { suffix } = site.staging;
  const staged = domain === site.staging.domain && first.endsWith(suffix);
  const found = parseLegacyTeamLabel(staged ? first.slice(0, -suffix.length) : first);
  const app = found ? appOfSlug(found.slug) : null;
  if (!found || !app) return null;
  const moved = new URL(old);
  moved.hostname = `${teamHostLabel(found.team)}${staged ? suffix : ""}.${domain}`;
  const other = old.pathname.match(/^\/api\/~([A-Za-z]+)(\/.*)?$/);
  if (other) {
    const target = other[1];
    const known = target === "platform" || target === "portal" || target in APP_SLUGS;
    if (!known) return null;
    moved.pathname = `${apiPath(target as AppName | "platform")}${other[2] ?? ""}`;
  } else {
    moved.pathname = `/${APP_SLUGS[app]}${old.pathname === "/" ? "" : old.pathname}`;
  }
  return moved.toString();
}

/**
 * What a device keeps in `localStorage` on an app's old address (one host per app) that the
 * notice there carries to the current one (`#g3-carry=`, read by @g3/ui's carry.ts): a kiosk's
 * token and flag, Scouting's unsent match drafts, Schedule's tool settings. Each origin has its
 * own storage, so without this they'd be left behind.
 */
export const CARRIED_STORAGE_KEYS =
  /^(kiosk_token|kiosk_device_id|shop_kiosk_mode|g3-schedule-tools:.+|g3-scouting-draft:.+)$/;

/** The fragment the notice puts the carried storage in, as JSON. */
export const CARRY_FRAGMENT = "g3-carry=";

/** The platform's public site and team sign-up. */
export const platformUrl = platformUrlVia(localGateway);

/**
 * The platform operators' console (roadmap 2.8), served by the platform worker at
 * admin.<platform domain>, where every operator's session cookie is.
 */
export const CONSOLE_HOSTS = [platformHost("admin")] as const;

/** Whether a page's hostname is the console's: its own, or admin.gearbox.localhost in dev. */
export const isConsoleHost = (hostname: string) =>
  (CONSOLE_HOSTS as readonly string[]).includes(hostname) || hostname === `admin.${DEV_DOMAIN}`;

/** The console's address (`teamId`, the operator's team, no longer changes it). */
export function consoleUrl(_teamId?: string): string {
  return consoleUrlVia(localGateway);
}

/**
 * The docs (how to set up and use the platform and each app), served by the platform worker at
 * docs.<platform domain>, for no team (also at /docs on the platform's own host).
 */
export const DOCS_HOSTS = [platformHost("docs")] as const;

/** Whether a page's hostname is the docs': their own, or docs.gearbox.localhost in dev. */
export const isDocsHost = (hostname: string) =>
  (DOCS_HOSTS as readonly string[]).includes(hostname) || hostname === `docs.${DEV_DOMAIN}`;

/** The docs' address, or given the dev gateway, its address there. */
export function docsUrlVia(gateway: string | undefined): string {
  return gateway ? onGateway(gateway, "docs") : `https://${platformHost("docs")}`;
}

/** An app's part of the docs (`skillTree` → /skill-tree), or their front page. */
export function docsUrl(app?: AppName): string {
  const base = docsUrlVia(localGateway);
  return app ? `${base}/${app.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}` : base;
}

declare const __G3_HELP__: HelpPages | null | undefined;

/** This app's docs, from its build (`siteConfig()`); null for an app without a docs folder. */
const helpPages: HelpPages | null = typeof __G3_HELP__ === "object" ? __G3_HELP__ : null;

/**
 * "Need help?": the docs page about the page at `pathname` (see ./help.ts), else the app's front
 * page in the docs, else `app`'s (for a page built without its docs), else the docs' front page.
 */
export function helpUrl(pathname: string, app?: AppName): string {
  if (!helpPages) return docsUrl(app);
  const slug = helpSlugFor(pathname, helpPages.pages);
  return `${docsUrlVia(localGateway)}/${helpPages.section}${slug ? `/${slug}` : ""}`;
}

/**
 * The docs page about the page at `pathname` in this app: its section and slug ("" for the app's
 * front page, which covers every page no doc names). Null for an app built without docs.
 */
export function helpDocFor(pathname: string): { section: string; slug: string } | null {
  if (!helpPages) return null;
  return { section: helpPages.section, slug: helpSlugFor(pathname, helpPages.pages) ?? "" };
}

/** The demo's short address (demo.<platform domain>), which leads to the demo team's home. */
export const DEMO_HOST_LABEL = "demo";

/** The demo's address, or given the dev gateway, its address there. */
export function demoUrlVia(gateway: string | undefined): string {
  return gateway ? onGateway(gateway, DEMO_HOST_LABEL) : `https://${platformHost(DEMO_HOST_LABEL)}`;
}

/** The demo's address ("Try the demo"). */
export const demoUrl = demoUrlVia(localGateway);

/** The console's address, or given the dev gateway, its address there (for workers). */
export function consoleUrlVia(gateway: string | undefined): string {
  return gateway ? onGateway(gateway, "admin") : `https://${platformHost("admin")}`;
}

/**
 * Where sign-in providers (Google, GitHub, Steam) send people back: G3ID's API on the
 * platform's id.<platform domain> host, one address for every team. The team travels in the
 * sign-in's state. (`teamId` no longer changes it.)
 */
export function signInCallbackApiUrl(_teamId?: string): string {
  return `https://${platformHost("id")}/api`;
}

/** The app list every app links back to. */
export const allAppsUrl = appUrl("portal");

/** An app's wordmark: "G3 SHOP". */
export const wordmark = (app: string) => `${site.team.shortName} ${app}`.toUpperCase();

/** An app's name in text: "G3 Shop". */
export const appTitle = (app: string) => `${site.team.shortName} ${app}`;

export { teamLinks, teamLinksFor } from "./team-links.ts";

/** A development machine's hostname: localhost, 127.0.0.1, or a name under localhost. */
export function isLocalHostname(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname.endsWith(".localhost");
}

/**
 * CORS: which browser origins may call the workers with credentials. The platform's addresses
 * (platformHost; staging's on staging) over https. Localhost only when `local`: the request came
 * in on a development machine's address, never in production or on staging. Nothing else (no
 * *.pages.dev previews: anyone can publish one).
 */
export function isAllowedOrigin(origin: string, local = false): boolean {
  if (origin.startsWith("https://") && platformLabel(origin.slice("https://".length)) !== null) {
    return true;
  }
  return local && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

/**
 * For Hono's cors({ origin }): the origin if it's allowed, else none. Localhost is allowed only
 * when the request itself is on a local address (dev servers, the dev gateway).
 */
export const corsOrigin = (
  origin: string | undefined,
  c: { req: { url: string } },
): string | null =>
  origin && isAllowedOrigin(origin, isLocalHostname(new URL(c.req.url).hostname)) ? origin : null;
