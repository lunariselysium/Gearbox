// SPDX-License-Identifier: AGPL-3.0-only
import type { AppName } from "@g3/site-config";

// What each app tells the platform about itself (roadmap 4.1). Every app has one, in
// `workers/<app>/src/manifest.ts` (exported as `@g3/worker-<app>/manifest`); the platform
// builds its app library from them (workers/platform/src/registry.ts), so a deploy is what changes
// the library. It also says what the team can set (`settings`), which optional parts it has
// (`plugins`) and which of the platform's hooks it answers. A setting for one app is edited on
// that app's own pages (`page`), never on the team's home; the team's log names it by `label`.

/** The roles an app gives a meaning to. */
export type AppRole = "admin" | "mentor" | "member" | "kiosk";

/** Something outside the app that it uses when the team has it. */
export type AppIntegration =
  | "slack or discord"
  | "edge box"
  | "onshape"
  | "share-a-cart"
  | "the blue alliance";

/** One of a team's settings for an app, as it stores it (roadmap 4.1). */
export type AppSetting = {
  /** The app's own name for it (its settings row or field). */
  key: string;
  label: string;
  /**
   * How the form shows it and what it accepts: a `month` is 1–12, a `day of year` "MM-DD", a
   * `url` an https link, `bytes` a whole number of bytes (shown in GB).
   */
  type:
    | "text"
    | "number"
    | "boolean"
    | "choice"
    | "month"
    | "day of year"
    | "url"
    | "bytes"
    | "secret";
  /** What a team that never set it gets. Null: nothing (a secret, a link it must enter). */
  default: string | number | boolean | null;
  /** For a `number`: the smallest and largest it takes. */
  min?: number;
  max?: number;
  /** For a `choice`: the values it takes. */
  choices?: { value: string; label: string }[];
  /** A unit or a short note ("hours", "0 means no cap"). */
  help?: string;
  /** Who may change it. */
  editedBy: "admin" | "mentor";
  /**
   * The page that edits it: its path in the app, or `<app>:<path>` for a page in another app
   * (`portal:/admin/integrations`).
   */
  page: string;
  /**
   * Part of connecting this integration (keys, a box key): set up on `page`, where saving does more
   * than store it (registering a webhook, making a key). The team's Integrations page says
   * whether it's connected.
   */
  integration?: AppIntegration;
};

/** An optional part of an app a team switches on inside it (Scouting's engagement modules). */
export type AppPlugin = {
  key: string;
  name: string;
  summary: string;
  /** On for a team that never chose. */
  default: boolean;
  /** Plugins it needs on too. */
  requires?: string[];
};

/** What a box must have for a service; boxes without it are flagged when an admin chooses. */
export type ServiceNeed = "two network ports" | "cups" | "gpio" | "audio";

/** A setting of a service on one box, passed to it as an environment variable. */
export type AppServiceOption = {
  key: string;
  label: string;
  help?: string;
  /** The variable the service reads it from (devices/edge-agent/src/core/config.ts). */
  env: string;
  /** Empty: the service's own default. */
  default: string;
};

/**
 * Something an app runs on the team's edge boxes (docs/roadmap/edge.md, E.5). Admins choose which
 * boxes run it, on `page`; the box downloads its bundle and runs it, and the edge worker sends the
 * app's calls to it. Its id is `<app>:<name>`.
 */
export type AppService = {
  name: string;
  label: string;
  /** One sentence: what it does for the team. */
  summary: string;
  /** The agent bundle that runs it (devices/edge-agent/src/services/<bundle>.ts). */
  bundle: string;
  /** "one": one box at a time; "many": any number, and a call goes to any one that's connected. */
  boxes: "one" | "many";
  needs: ServiceNeed[];
  options: AppServiceOption[];
  /** The page where admins choose its boxes: a path in the app, or `<app>:<path>`. */
  page: string;
};

export type AppManifest = {
  /** The app's name in site.ts: its address (<app>-<number>) and its key everywhere. */
  slug: AppName;
  name: string;
  /** One sentence for the app library. */
  summary: string;
  roles: AppRole[];
  integrations: AppIntegration[];
  /**
   * Who may switch it on: every team, or only the site's own team (an app whose data isn't kept
   * per team yet).
   */
  availability: "every team" | "site team";
  /**
   * Not ready for other teams yet: a warning shown with the app in the library (Manage Apps).
   * Teams can still switch it on.
   */
  preview?: string;
  /** Always on, for every team (sign-in, the team's home): never in the library. */
  alwaysOn?: true;
  /**
   * Switched on and off on the team's Integrations page (Portal's admin), not Manage Apps: an app
   * with no pages of its own that other apps use (Edge: the team's boxes, managed on Portal's admin
   * Boxes page). It's left out of Manage Apps, Portal's grid and the All Apps menu.
   */
  switchedOn?: "integrations";
  /** The app's version, from its worker's package.json. */
  version: string;
  /**
   * The app's internal routes the platform calls, over its service binding:
   * - `seed`: `POST /api/internal/teams/:id/seed` when the team switches it on. It must be safe to
   *   run again (a team switching it off and on again keeps what it had).
   * - `delete`: `DELETE /api/internal/teams/:id` when a team switched off for its grace period is
   *   cleared, or the team is deleted. Without it, the app's data is kept.
   * - `export`: `GET /api/internal/teams/:id/export`, the team's data as a `TeamExport` (JSON,
   *   secrets left out), offered to the team's admins before they switch the app off.
   * - `demo`: `POST /api/internal/teams/:id/demo`, the public demo's sample data, loaded after
   *   the nightly reset deleted the demo team's data (`delete`); and `GET /api/internal/demo/words`,
   *   the words in it, which the gateway lets demo visitors send back (@g3/demo).
   * - `move`: `POST /api/internal/teams/:id/move { to }` when the team changes program and so its
   *   id ("frc12345" → "ftc12345"): every row and file the team has moves to the new id. It answers
   *   `{ done: false }` while there's more to move (files go a few hundred at a time), and the
   *   platform calls it again; it must be safe to run again after it finished. Every app with a
   *   `delete` hook has one.
   * - `storage`: `GET /api/internal/storage`, how much it keeps in R2 for every team (a
   *   `StorageByTeam`: bytes and file counts by team id), for the operators' console.
   */
  hooks: {
    seed: boolean;
    delete: boolean;
    move: boolean;
    export: boolean;
    demo: boolean;
    storage: boolean;
  };
  /** The team's settings for this app (none for an app without any). */
  settings: AppSetting[];
  /** Its optional parts, each switched on and off inside the app. */
  plugins: AppPlugin[];
  /** What it runs on the team's edge boxes, if anything. */
  services?: AppService[];
};

export function defineManifest(manifest: AppManifest): AppManifest {
  return manifest;
}
