// SPDX-License-Identifier: AGPL-3.0-only
import { defineManifest } from "@g3/auth";
import packageJson from "../package.json";

// What this app tells the platform about itself (roadmap 4.1; the type is in @g3/auth).
// Always on: every team has it, so it's never in the app library.
export const manifest = defineManifest({
  slug: "id",
  name: "ID",
  summary:
    "Sign-in for the team's members: accounts, roles, kiosk PINs and the team's Slack, Discord, or DingTalk.",
  roles: ["admin", "mentor", "member", "kiosk"],
  integrations: ["slack or discord"],
  availability: "every team",
  alwaysOn: true,
  version: packageJson.version,
  hooks: { seed: false, delete: false, move: false, export: false, demo: false, storage: false },
  // Team Appearance and Slack are edited on the team's home (Portal's /admin); members, kiosks
  // and roles stay here.
  settings: [
    {
      key: "storageAutomaticDeletion",
      label: "Automatically delete oldest files",
      type: "boolean",
      default: true,
      editedBy: "admin",
      page: "portal:/admin/storage",
    },
    {
      key: "open_signup",
      label: "Sign-up without chat",
      type: "boolean",
      default: false,
      help: "People can sign up with Google or GitHub, after a Turnstile check; admins approve each",
      editedBy: "admin",
      page: "portal:/admin/sign-in",
    },
  ],
  plugins: [],
});
