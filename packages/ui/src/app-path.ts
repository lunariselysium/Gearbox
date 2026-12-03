// SPDX-License-Identifier: AGPL-3.0-only
import { type AppName, appOfPath } from "@g3/site-config";

// Each app is a path on its team's address (1648.<platform>/orders; Portal at the root), set as
// the build's `base` by siteConfig() in @g3/site-config/vite. React Router takes it as its
// basename; code outside the router (raw links, window.location) uses these.

/** This app's path on the team's address: "/orders", or "" for Portal and the platform's pages. */
export const appBase: string = (import.meta.env?.BASE_URL ?? "/").replace(/\/$/, "");

/** A path in this app ("/board") as an address on the page's host ("/shop/board"). */
export function appHref(path: string): string {
  return `${appBase}${path.startsWith("/") ? path : `/${path}`}`;
}

/** The page's path within its app (/shop/board → /board): what its routes and docs name. */
export function pagePathname(): string {
  const { pathname } = window.location;
  if (!appBase) return pathname;
  if (pathname === appBase) return "/";
  return pathname.startsWith(`${appBase}/`) ? pathname.slice(appBase.length) : pathname;
}

/** The app the page is in, from its address (Portal for the team's root). */
export function pageApp(): AppName | "platform" {
  return appOfPath(window.location.pathname).app;
}
