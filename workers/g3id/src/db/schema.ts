// SPDX-License-Identifier: AGPL-3.0-only
import { sql } from "drizzle-orm";
import {
  type AnySQLiteColumn,
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  unique,
} from "drizzle-orm/sqlite-core";

// Teams (migration 0013). Every account belongs to exactly one team; there is no memberships
// table, and roles stay on the user (isAdmin, isMentor, status).
export const teams = sqliteTable(
  "teams",
  {
    /** The team's key, its program and number: "frc1648", "ftc12345" (migration 0025). */
    id: text("id").primaryKey(),
    program: text("program", { enum: ["frc", "ftc"] })
      .notNull()
      .default("frc"),
    teamNumber: integer("team_number").notNull(),
    name: text("name").notNull(),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (t) => [unique().on(t.program, t.teamNumber)],
);

/** Team-wide file cleanup choice; an absent row keeps the existing automatic-cleanup default. */
export const teamStoragePolicy = sqliteTable("team_storage_policy", {
  teamId: text("team_id")
    .primaryKey()
    .references(() => teams.id, { onDelete: "cascade" }),
  automaticDeletion: integer("automatic_deletion", { mode: "boolean" }).notNull().default(true),
  updatedAt: integer("updated_at").notNull(),
});

/** One presentation record per team; the current deployment reads only its configured team key. */
export const teamUiSettings = sqliteTable("team_ui_settings", {
  teamId: text("team_id").primaryKey(),
  settingsJson: text("settings_json").notNull(),
  updatedAt: integer("updated_at").notNull(),
  updatedBy: text("updated_by").references(() => coreUsers.id, { onDelete: "set null" }),
});

/**
 * The sign-in methods a team allows (migration 0016); no row: all of them. The team's chat (Slack
 * or Discord) is always on.
 */
export const teamSignInMethods = sqliteTable("team_sign_in_methods", {
  teamId: text("team_id").primaryKey(),
  google: integer("google").notNull().default(1),
  github: integer("github").notNull().default(1),
  steam: integer("steam").notNull().default(1),
  kioskPin: integer("kiosk_pin").notNull().default(1),
  /** People can sign up with Google or GitHub, not only the team's chat (migration 0023). */
  openSignup: integer("open_signup").notNull().default(0),
  /** Email and password sign-in, off by default (migration 0026, lib/email-sign-in.ts). */
  emailPassword: integer("email_password").notNull().default(0),
  updatedAt: integer("updated_at").notNull(),
  updatedBy: text("updated_by").references((): AnySQLiteColumn => coreUsers.id, {
    onDelete: "set null",
  }),
});

export const coreUsers = sqliteTable(
  "core_users",
  {
    id: text("id").primaryKey(),
    teamId: text("team_id")
      .notNull()
      .references((): AnySQLiteColumn => teams.id),
    email: text("email").notNull().unique(),
    /** Their full name: entered when they sign up, changed by an admin (migration 0020). */
    displayName: text("display_name").notNull(),
    /**
     * The name on the chat account they signed up with (Slack or Discord), never edited. For
     * accounts from before 0020, the name they had then.
     */
    username: text("username"),
    /** 1 until someone new enters their name; their team's admins hear of them after that. */
    needsName: integer("needs_name").notNull().default(0),
    status: text("status").notNull(),
    isAdmin: integer("is_admin").notNull().default(0),
    isMentor: integer("is_mentor").notNull().default(0),
    mergedIntoUserId: text("merged_into_user_id").references((): AnySQLiteColumn => coreUsers.id),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
    lastLoginAt: integer("last_login_at"),
    /** When they last used any app (/auth/me), at most a minute out (migration 0022). */
    lastSeenAt: integer("last_seen_at"),
    deletedAt: integer("deleted_at"),
  },
  (table) => [
    check(
      "core_users_status_check",
      sql`${table.status} IN ('pending', 'active', 'rejected', 'merged')`,
    ),
    index("core_users_team_id_idx").on(table.teamId),
  ],
);

export const coreUserIdentities = sqliteTable(
  "core_user_identities",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => coreUsers.id),
    provider: text("provider").notNull(),
    providerId: text("provider_id"),
    providerEmail: text("provider_email"), // email or username from provider
    /** DingTalk org staff userid (migration 0027), cached after verifying contact_type === 0. */
    providerOrgUserId: text("provider_org_user_id"),
    passwordHash: text("password_hash"), // Argon2 hash — implementation pending
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    tokenExpiresAt: integer("token_expires_at"),
    tokenScopes: text("token_scopes"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    check(
      "core_user_identities_provider_check",
      sql`${table.provider} IN ('local', 'google', 'slack', 'discord', 'dingtalk', 'github', 'steam')`,
    ),
    unique("core_user_identities_provider_provider_id_uniq").on(table.provider, table.providerId),
    index("core_user_identities_user_id_idx").on(table.userId),
  ],
);

export const coreSessions = sqliteTable("core_sessions", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => coreUsers.id),
  expiresAt: integer("expires_at").notNull(),
  createdAt: integer("created_at").notNull(),
});

export const coreSlackLinkCodes = sqliteTable(
  "core_slack_link_codes",
  {
    id: text("id").primaryKey(),
    teamId: text("team_id")
      .notNull()
      .references(() => teams.id),
    userId: text("user_id").references(() => coreUsers.id), // null for signin codes
    /** 4 digits, unique within the team (migration 0015); expired codes are deleted after a day. */
    code: text("code").notNull(),
    type: text("type").notNull(),
    pollingToken: text("polling_token"),
    redirectUrl: text("redirect_url"), // where to redirect after successful auth
    expiresAt: integer("expires_at").notNull(),
    used: integer("used").notNull().default(0),
    status: text("status").notNull().default("pending"), // pending, success, failed, linked, signup_pending
    statusMessage: text("status_message"), // error message if status is 'failed'
    sessionId: text("session_id"), // session ID if status is 'success'
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    unique().on(table.teamId, table.code),
    check("core_slack_link_codes_type_check", sql`${table.type} IN ('signin', 'link')`),
    check(
      "core_slack_link_codes_status_check",
      sql`${table.status} IN ('pending', 'success', 'failed', 'linked', 'signup_pending')`,
    ),
  ],
);

/** Kiosk PINs, unique within a team. */
export const coreUserPins = sqliteTable(
  "core_user_pins",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    teamId: text("team_id")
      .notNull()
      .references(() => teams.id),
    userId: text("user_id")
      .notNull()
      .unique()
      .references(() => coreUsers.id),
    pin: text("pin").notNull(),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [unique().on(table.teamId, table.pin)],
);

export const kioskDevices = sqliteTable("kiosk_devices", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  teamId: text("team_id")
    .notNull()
    .references(() => teams.id),
  name: text("name").notNull(),
  token: text("token").notNull().unique(),
  createdBy: text("created_by")
    .notNull()
    .references(() => coreUsers.id),
  createdAt: integer("created_at").notNull(),
  lastUsedAt: integer("last_used_at"),
  revokedAt: integer("revoked_at"),
});

export const kioskActivationCodes = sqliteTable("kiosk_activation_codes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  teamId: text("team_id")
    .notNull()
    .references(() => teams.id),
  code: text("code").notNull().unique(),
  createdBy: text("created_by")
    .notNull()
    .references(() => coreUsers.id),
  deviceName: text("device_name").notNull(),
  expiresAt: integer("expires_at").notNull(),
  used: integer("used").notNull().default(0),
  createdAt: integer("created_at").notNull(),
});

/** Each team's Slack workspace (migration 0014). */
export const slackInstallations = sqliteTable("slack_installations", {
  teamId: text("team_id")
    .primaryKey()
    .references(() => teams.id),
  /** The workspace's ID (T...), which slash commands and events arrive with. */
  slackTeamId: text("slack_team_id").notNull().unique(),
  slackTeamName: text("slack_team_name"),
  botUserId: text("bot_user_id"),
  /** Encrypted with SECRETS_KEY (`encryptSecret` in @g3/auth). */
  botTokenEncrypted: text("bot_token_encrypted").notNull(),
  installedBy: text("installed_by").references(() => coreUsers.id),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

/**
 * Each team's Discord server (migration 0019). One Discord app and bot token serve every team, so
 * this holds no secret. A team has this or a Slack installation, not both.
 */
export const discordInstallations = sqliteTable("discord_installations", {
  teamId: text("team_id")
    .primaryKey()
    .references(() => teams.id),
  guildId: text("guild_id").notNull().unique(),
  guildName: text("guild_name"),
  installedBy: text("installed_by").references(() => coreUsers.id),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

/**
 * Each team's DingTalk Enterprise Internal App connection (migration 0027). App credentials live
 * in Worker secrets; a team connects Slack, Discord, or DingTalk, one at a time.
 */
export const dingtalkInstallations = sqliteTable("dingtalk_installations", {
  teamId: text("team_id")
    .primaryKey()
    .references(() => teams.id),
  corpId: text("corp_id").notNull().unique(),
  orgName: text("org_name"),
  installedBy: text("installed_by").references(() => coreUsers.id),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

/**
 * Named DingTalk Custom Group Robot webhooks per team (migration 0027). Webhook URLs and HMAC
 * signing secrets are encrypted with SECRETS_KEY (`encryptSecret` in @g3/auth).
 */
export const dingtalkWebhooks = sqliteTable(
  "dingtalk_webhooks",
  {
    id: text("id").primaryKey(),
    teamId: text("team_id")
      .notNull()
      .references(() => teams.id),
    name: text("name").notNull(),
    webhookUrlEncrypted: text("webhook_url_encrypted").notNull(),
    signingSecretEncrypted: text("signing_secret_encrypted").notNull(),
    createdBy: text("created_by").references(() => coreUsers.id),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [index("dingtalk_webhooks_team_id_idx").on(table.teamId)],
);

/**
 * Codes emailed to check an address (migration 0026, lib/email-sign-in.ts): only their hash, and
 * the new password's hash until the code is used. Deleted a day after they're made.
 */
export const emailCodes = sqliteTable(
  "email_codes",
  {
    id: text("id").primaryKey(),
    teamId: text("team_id")
      .notNull()
      .references(() => teams.id),
    purpose: text("purpose", { enum: ["add-password", "signup", "reset"] }).notNull(),
    email: text("email").notNull(),
    userId: text("user_id").references(() => coreUsers.id, { onDelete: "cascade" }),
    codeHash: text("code_hash").notNull(),
    passwordHash: text("password_hash"),
    attempts: integer("attempts").notNull().default(0),
    usedAt: integer("used_at"),
    expiresAt: integer("expires_at").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    index("email_codes_address").on(t.teamId, t.email, t.createdAt),
    index("email_codes_created").on(t.createdAt),
  ],
);

/** Emails sent, by UTC day (YYYY-MM-DD), team and kind; never the address (lib/email.ts). */
export const emailSends = sqliteTable(
  "email_sends",
  {
    day: text("day").notNull(),
    teamId: text("team_id").notNull(),
    kind: text("kind").notNull(),
    count: integer("count").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.day, t.teamId, t.kind] })],
);
