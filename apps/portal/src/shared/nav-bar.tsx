// SPDX-License-Identifier: AGPL-3.0-only
import { wordmark } from "@g3/site-config";
import { versionLabel } from "@g3/site-config/versions";
import { AppNavBar, activePath, linkWith, useAppOn } from "@g3/ui";
import { Link, useLocation } from "react-router-dom";
import { useMe } from "./me";
import type { PluginNavItem } from "./plugin-types";

const routerLink = linkWith(Link);

/** The shared top bar with Portal's pages. */
export function NavBar({ items }: { items: PluginNavItem[] }) {
  const me = useMe();
  const { pathname } = useLocation();
  const edgeOn = useAppOn("edge");
  const shown = items.filter(
    (item) =>
      (!item.requiresAuth || me) &&
      (!item.requiresAdmin || me?.isAdmin) &&
      // A page for an app the team has off (Boxes, while edge boxes are off) is left out.
      (item.needsApp !== "edge" || edgeOn === true),
  );
  const active = activePath(
    pathname,
    shown.map((item) => item.to),
  );
  return (
    <AppNavBar
      version={versionLabel("Portal")}
      title={wordmark("Gearbox")}
      icon={`${import.meta.env.BASE_URL}favicon.svg`}
      link={routerLink}
      items={shown.map((item) => ({
        key: item.to,
        label: item.label,
        href: item.to,
        active: item.to === active,
        group: item.group,
      }))}
    />
  );
}
