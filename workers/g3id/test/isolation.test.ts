// SPDX-License-Identifier: AGPL-3.0-only
import { encryptSecret } from "@g3/auth";
import {
  type Seeded,
  checkIsolation,
  checkTeamDeletion,
  checkTeamExport,
  checkTeamMove,
} from "@g3/testing/isolation";
import { type TeamUsers, cookieFor } from "@g3/testing/users";
import { call } from "@g3/testing/worker";
import { expect, it } from "vitest";
import { app } from "../src/index";
import { newId } from "../src/lib/id";
import { testEnv } from "./helpers";

const TABLES = [
  "team_ui_settings",
  "team_sign_in_methods",
  "team_storage_policy",
  "core_users",
  "core_user_pins",
  "kiosk_devices",
  "kiosk_activation_codes",
  "core_slack_link_codes",
  "email_codes",
  "slack_installations",
  "discord_installations",
  "dingtalk_installations",
  "dingtalk_webhooks",
];

const hashSeed = (tag: string) => `$2b$10$secretHashFor${tag}`;
const accessSeed = (tag: string) => `oauth-access-secret-${tag}`;
const refreshSeed = (tag: string) => `oauth-refresh-secret-${tag}`;
const kioskTokenSeed = (tag: string) => `kiosk-token-secret-${tag}`;

async function seed(team: TeamUsers): Promise<Seeded> {
  const tag = `t${crypto.randomUUID().slice(0, 8)}`;
  const now = Math.floor(Date.now() / 1000);

  await testEnv.DB.prepare(
    "INSERT INTO teams (id, program, team_number, name, created_at, updated_at) VALUES (?1, ?2, ?3, 'Team', ?4, ?4)",
  )
    .bind(team.teamId, team.teamId.slice(0, 3), Number(team.teamId.slice(3)), now)
    .run();

  const members = [team.admin, team.mentor, team.student];
  for (const m of members) {
    await testEnv.DB.prepare(
      `INSERT INTO core_users (id, team_id, email, display_name, username, needs_name, status, is_admin, is_mentor, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?4, 0, 'active', ?5, ?6, ?7, ?7)`,
    )
      .bind(
        m.id,
        team.teamId,
        `${m.id}-${tag}@test.g3`,
        `${m.displayName} ${tag}`,
        m.isAdmin ? 1 : 0,
        m.isMentor ? 1 : 0,
        now,
      )
      .run();
    const sessionId = cookieFor(m).slice("g3_session=".length);
    await testEnv.SESSIONS.put(`session:${sessionId}`, m.id);
  }

  // Kiosk PIN session for team.kioskAdmin (shares user id with team.admin, marked sessionType: pin).
  const kioskSessionId = cookieFor(team.kioskAdmin).slice("g3_session=".length);
  await testEnv.SESSIONS.put(`session:${kioskSessionId}`, team.admin.id);
  await testEnv.SESSIONS.put(
    `session:${kioskSessionId}:meta`,
    JSON.stringify({ sessionType: "pin", kioskDeviceId: 1 }),
  );

  // Identities with sensitive fields (passwordHash, accessToken, refreshToken) to test export redaction.
  const localIdentityId = newId();
  const googleIdentityId = newId();
  const dingtalkIdentityId = newId();
  await testEnv.DB.batch([
    testEnv.DB.prepare(
      `INSERT INTO core_user_identities (id, user_id, provider, provider_id, provider_email, password_hash, created_at, updated_at)
       VALUES (?1, ?2, 'local', NULL, ?3, ?4, ?5, ?5)`,
    ).bind(localIdentityId, team.admin.id, `admin-${tag}@test.g3`, hashSeed(tag), now),
    testEnv.DB.prepare(
      `INSERT INTO core_user_identities (id, user_id, provider, provider_id, provider_email, access_token, refresh_token, created_at, updated_at)
       VALUES (?1, ?2, 'google', ?3, ?4, ?5, ?6, ?7, ?7)`,
    ).bind(
      googleIdentityId,
      team.mentor.id,
      `g-${tag}`,
      `mentor-${tag}@test.g3`,
      accessSeed(tag),
      refreshSeed(tag),
      now,
    ),
    testEnv.DB.prepare(
      `INSERT INTO core_user_identities (id, user_id, provider, provider_id, provider_email, provider_org_user_id, created_at, updated_at)
       VALUES (?1, ?2, 'dingtalk', ?3, ?4, ?5, ?6, ?6)`,
    ).bind(
      dingtalkIdentityId,
      team.student.id,
      `dt-union-${tag}`,
      `Student ${tag}`,
      `staff-${tag}`,
      now,
    ),
  ]);

  // Team settings, kiosk device, DingTalk installation & encrypted webhook.
  const webhookId = newId();
  const rawWebhookUrl = `https://oapi.dingtalk.com/robot/send?access_token=tok-${tag}`;
  const rawSigningSecret = `SECsecret-${tag}`;
  const webhookUrlEncrypted = await encryptSecret(rawWebhookUrl, testEnv.SECRETS_KEY);
  const signingSecretEncrypted = await encryptSecret(rawSigningSecret, testEnv.SECRETS_KEY);
  const kioskToken = kioskTokenSeed(tag);

  await testEnv.DB.batch([
    testEnv.DB.prepare(
      "INSERT INTO team_ui_settings (team_id, settings_json, updated_at) VALUES (?1, ?2, ?3)",
    ).bind(team.teamId, JSON.stringify({ name: `Name ${tag}` }), now),
    testEnv.DB.prepare(
      "INSERT INTO team_sign_in_methods (team_id, google, github, steam, kiosk_pin, updated_at) VALUES (?1, 1, 1, 1, 1, ?2)",
    ).bind(team.teamId, now),
    testEnv.DB.prepare(
      "INSERT INTO team_storage_policy (team_id, automatic_deletion, updated_at) VALUES (?1, 1, ?2)",
    ).bind(team.teamId, now),
    testEnv.DB.prepare(
      "INSERT INTO kiosk_devices (team_id, name, token, created_by, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
    ).bind(team.teamId, `Kiosk ${tag}`, kioskToken, team.admin.id, now),
    testEnv.DB.prepare(
      "INSERT INTO dingtalk_installations (team_id, corp_id, org_name, installed_by, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?5)",
    ).bind(team.teamId, `corp-${tag}`, `Org ${tag}`, team.admin.id, now),
    testEnv.DB.prepare(
      "INSERT INTO dingtalk_webhooks (id, team_id, name, webhook_url_encrypted, signing_secret_encrypted, created_by, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)",
    ).bind(
      webhookId,
      team.teamId,
      `Webhook ${tag}`,
      webhookUrlEncrypted,
      signingSecretEncrypted,
      team.admin.id,
      now,
    ),
  ]);

  const kioskRow = await testEnv.DB.prepare("SELECT id FROM kiosk_devices WHERE token = ?")
    .bind(kioskToken)
    .first<{ id: number }>();

  return {
    params: (path, name) => {
      if (path.startsWith("/admin/dingtalk/webhooks/")) return webhookId;
      if (path.startsWith("/admin/kiosk/devices/")) return String(kioskRow?.id ?? "1");
      if (path.startsWith("/auth/identities/")) return googleIdentityId;
      if (name === "teamId" || path.startsWith("/teams/")) return team.teamId;
      if (name === "pin") return "999";
      return team.student.id;
    },
    markers: [tag],
    data: {
      rawWebhookUrl,
      rawSigningSecret,
      webhookUrlEncrypted,
      signingSecretEncrypted,
      passwordHash: hashSeed(tag),
      accessToken: accessSeed(tag),
      refreshToken: refreshSeed(tag),
      kioskToken,
    },
  };
}

async function snapshot(teamId: string) {
  const queries = [
    testEnv.DB.prepare("SELECT id, team_number, name, created_at FROM teams WHERE id = ?").bind(
      teamId,
    ),
    ...TABLES.map((table) => {
      const order =
        table.endsWith("_settings") ||
        table.endsWith("_policy") ||
        table.endsWith("_methods") ||
        table.endsWith("_installations")
          ? "team_id"
          : "id";
      return testEnv.DB.prepare(`SELECT * FROM ${table} WHERE team_id = ? ORDER BY ${order}`).bind(
        teamId,
      );
    }),
    testEnv.DB.prepare(
      "SELECT * FROM core_user_identities WHERE user_id IN (SELECT id FROM core_users WHERE team_id = ?) ORDER BY id",
    ).bind(teamId),
  ];
  const results = await testEnv.DB.batch(queries);
  const out: Record<string, unknown> = { teams: results[0].results };
  for (let i = 0; i < TABLES.length; i++) {
    out[TABLES[i]] = results[i + 1].results;
  }
  out.core_user_identities = results[TABLES.length + 1].results;
  return out;
}

it("keeps every team's accounts, kiosks, settings, and DingTalk data isolated", async () => {
  const { problems, requests } = await checkIsolation({
    app,
    seed,
    snapshot,
    skip: [
      // Logs out the caller's own session cookie, which would invalidate subsequent calls in the loop.
      "POST /auth/logout",
      // Public endpoint returning team metadata by id for the gateway and team picker.
      "GET /teams/:id",
    ],
    writesOnGet: [
      // Updates the caller's own lastSeenAt timestamp (at most once per minute).
      "GET /auth/me",
      // Generates a short-lived Slack sign-in or link code for the caller's own team.
      "GET /auth/slack/initiate",
      "GET /auth/slack/link",
    ],
    bodies: () => ({
      "PUT /admin/team/sign-in": { google: true, github: true, steam: true, pin: true },
      "PUT /admin/team/storage-policy": { automaticDeletion: true },
      "PUT /admin/team/ui": {
        name: "Mine",
        shortName: "MINE",
        brandColor: "#a32035",
      },
      "POST /admin/dingtalk": { orgName: "Mine" },
      "POST /admin/dingtalk/webhooks": {
        name: "Mine",
        webhookUrl: "https://oapi.dingtalk.com/robot/send?access_token=mine",
        signingSecret: "SECmine123456",
      },
    }),
  });
  expect(problems).toEqual([]);
  expect(requests).toBeGreaterThan(100);
}, 120_000);

it("deletes a team's data including DingTalk installations and webhooks without touching another team", async () => {
  const problems = await checkTeamDeletion({
    seed,
    snapshot,
    remove: (teamId) => call(`/internal/teams/${teamId}`, { method: "DELETE" }),
  });
  expect(problems).toEqual([]);
}, 60_000);

it("exports a team's data without leaking raw or encrypted secrets", async () => {
  const problems = await checkTeamExport({
    seed,
    exportOf: (teamId) => call(`/internal/teams/${teamId}/export`),
    secrets: (s) => {
      const d = s.data as Record<string, string>;
      return [
        d.rawWebhookUrl,
        d.rawSigningSecret,
        d.webhookUrlEncrypted,
        d.signingSecretEncrypted,
        d.passwordHash,
        d.accessToken,
        d.refreshToken,
        d.kioskToken,
      ];
    },
  });
  expect(problems).toEqual([]);

  // Also verify Slack's bot_token_encrypted is omitted from exports.
  const slackTeam = `frc${900000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 90000)}`;
  const now = Math.floor(Date.now() / 1000);
  const botTokenEncrypted = await encryptSecret("xoxb-super-secret-token", testEnv.SECRETS_KEY);
  await testEnv.DB.batch([
    testEnv.DB.prepare(
      "INSERT INTO teams (id, program, team_number, name, created_at, updated_at) VALUES (?1, 'frc', ?2, 'Slack Export Team', ?3, ?3)",
    ).bind(slackTeam, Number(slackTeam.slice(3)), now),
    testEnv.DB.prepare(
      "INSERT INTO slack_installations (team_id, slack_team_id, slack_team_name, bot_token_encrypted, created_at, updated_at) VALUES (?1, ?2, 'Slack WS', ?3, ?4, ?4)",
    ).bind(slackTeam, `T${slackTeam}`, botTokenEncrypted, now),
  ]);
  const res = await call(`/internal/teams/${slackTeam}/export`);
  expect(res.status).toBe(200);
  const text = await res.text();
  expect(text).toContain(`T${slackTeam}`);
  expect(text).not.toContain(botTokenEncrypted);
  expect(text).not.toContain("xoxb-super-secret-token");
}, 60_000);

it("moves a team's data including DingTalk installations and webhooks to its new program id", async () => {
  const problems = await checkTeamMove({ seed, snapshot });
  expect(problems).toEqual([]);
}, 60_000);
