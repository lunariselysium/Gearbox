// SPDX-License-Identifier: AGPL-3.0-only
import { type HelpPages, helpSlugFor } from "./help.ts";
import { site } from "./site.ts";
import {
  type TeamAddressLabel,
  parseTeamAddressLabel,
  teamAddressLabel,
  teamNumberOf,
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
  isProgram,
  parseTeamAddressLabel,
  parseTeamId,
  programNames,
  type TeamAddressLabel,
  teamAddressLabel,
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
 * A platform address by its label: "orders-1648" → orders-1648.frcgearbox.com (on staging
 * orders-1648-dev.g3robotics.com); "" → the platform itself (frcgearbox.com, dev.g3robotics.com).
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
 * (http://orders-1648.gearbox.localhost:8796), so links stay on your machine. Undefined in production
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
 * The team the current page is for, from its address (roadmap 2.10): the site team's own addresses
 * and plain localhost are the site team, <app>-<number>.<platform domain> (or, in dev,
 * .gearbox.localhost) is team <number>. Outside a browser (workers, builds), the site team.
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

/** An app's page for the page's team, e.g. https://shop.g3robotics.com (or through the dev gateway). */
export function appUrl(app: AppName): string {
  return teamAppUrlVia(localGateway, pageTeamId, app);
}

/** An app's API (its worker, at /api on the app's own address), e.g. https://shop.g3robotics.com/api. */
export function apiUrl(app: AppName): string {
  return `${appUrl(app)}/api`;
}

/**
 * Another app's API, called from an app's page: `/api/~<app>` on the page's own address. The
 * gateway sends it to that app (Vite's dev proxy does in dev), so the call is same-origin and
 * always for the page's own team. E.g. `${apiPath("id")}/auth/me`.
 */
export function apiPath(app: AppName | "platform"): string {
  return `/api/~${app}`;
}

// Teams. Every team has its addresses on the platform's domain, by its host label (./team-id.ts:
// its number for an FRC team, "ftc<number>" for an FTC team): <app>-<label>.<platform domain> for
// an app, <label>.<platform domain> for its home (Portal), and <slug>-external-<label> for a team's
// own app on its own server (docs/roadmap/connections.md). The gateway answers them all, and
// redirects the old team-first form (<label>-<app>) to the current one (currentTeamHost).

/** Each app's name in team addresses. Portal is the team's home, at <number>.<domain>. */
export const TEAM_HOST_APPS = {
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

/** A team's address for an app. The site's own team keeps the app addresses above. */
export function teamAppUrl(teamId: string, app: AppName): string {
  return teamAppUrlVia(localGateway, teamId, app);
}

/**
 * A team's address for an app on the platform's domain (https://orders-1648.frcgearbox.com,
 * https://orders-ftc12345.frcgearbox.com), or, given the local dev gateway (`LOCAL_GATEWAY_URL` in
 * a worker), the same address through it: http://orders-1648.gearbox.localhost:8796.
 */
export function teamAppUrlVia(gateway: string | undefined, teamId: string, app: AppName): string {
  const host = teamAddressLabel(teamId, app === "portal" ? null : TEAM_HOST_APPS[app]);
  if (gateway) return onGateway(gateway, host);
  return `https://${platformHost(host)}`;
}

/**
 * What a team address names (its team, app, and whether it's a team's own app or the old form), on
 * the platform's domain or the dev gateway's (gearbox.localhost); null for any other hostname.
 */
export function teamAddressOf(hostname: string): TeamAddressLabel | null {
  const label = hostname.endsWith(`.${DEV_DOMAIN}`)
    ? hostname.slice(0, -DEV_DOMAIN.length - 1)
    : platformLabel(hostname);
  return label ? parseTeamAddressLabel(label) : null;
}

/** The team a hostname belongs to (its id, "frc1648" or "ftc12345"), or null for any other hostname. */
export function teamOfHost(hostname: string): string | null {
  // Plain localhost (each app on its own dev port) is the site's team.
  if (hostname === "localhost") return teamKey;
  return teamAddressOf(hostname)?.team ?? null;
}

/**
 * A team address in the old, team-first form (1648-orders.frcgearbox.com, staging's
 * 1648-orders-dev.g3robotics.com, the dev gateway's 1648-orders.gearbox.localhost) in the current
 * one (orders-1648.…), or null for any other hostname. On production's, staging's and the dev
 * gateway's domains whatever this build is, so a device set up with an old address (an edge box's
 * EDGE_WORKER_URL) can rewrite it.
 */
export function currentTeamHost(hostname: string): string | null {
  const dot = hostname.indexOf(".");
  if (dot < 1) return null;
  const first = hostname.slice(0, dot);
  const domain = hostname.slice(dot + 1);
  if (![site.platformDomain, site.staging.domain, DEV_DOMAIN].includes(domain)) return null;
  const { suffix } = site.staging;
  const staged = domain === site.staging.domain && first.endsWith(suffix);
  const bare = staged ? first.slice(0, -suffix.length) : first;
  const found = parseTeamAddressLabel(bare);
  if (!found?.legacy) return null;
  return `${teamAddressLabel(found.team, found.app)}${staged ? suffix : ""}.${domain}`;
}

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
