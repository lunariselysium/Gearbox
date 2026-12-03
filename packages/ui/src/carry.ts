// SPDX-License-Identifier: AGPL-3.0-only
import { CARRIED_STORAGE_KEYS, CARRY_FRAGMENT, currentTeamUrl, teamOfHost } from "@g3/site-config";

// Each app used to have a host of its own (1648-orders.<platform>); now it's a path on the team's
// (1648.<platform>/orders), another origin, with its own storage. The gateway's notice on an old
// address carries what a device kept there (CARRIED_STORAGE_KEYS: a kiosk's token, unsent match
// drafts) to the new one in the address's fragment, and this keeps it, before any page reads it.
// Only from the same team's old address: a link from anywhere else can't put anything here.

function carryFromOldAddress() {
  if (typeof window === "undefined") return;
  const { hash, pathname, search, hostname } = window.location;
  if (!hash.startsWith(`#${CARRY_FRAGMENT}`)) return;
  window.history.replaceState(window.history.state, "", `${pathname}${search}`);
  try {
    const from = document.referrer ? currentTeamUrl(document.referrer) : null;
    if (!from || teamOfHost(new URL(from).hostname) !== teamOfHost(hostname)) return;
    const values = JSON.parse(decodeURIComponent(hash.slice(CARRY_FRAGMENT.length + 1)));
    if (typeof values !== "object" || values === null) return;
    for (const [key, value] of Object.entries(values)) {
      if (!CARRIED_STORAGE_KEYS.test(key) || typeof value !== "string") continue;
      if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
    }
  } catch {
    // Nothing carried: the device sets up again (a kiosk) or the draft is gone.
  }
}

carryFromOldAddress();
