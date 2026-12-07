// SPDX-License-Identifier: AGPL-3.0-only
import { decryptSecret, encryptSecret, inTeam, withTeam } from "@g3/auth";
import { type DingTalkAppConfig, getAppAccessToken } from "@g3/dingtalk";
import { asc, eq } from "drizzle-orm";
import { createDb } from "../db";
import {
  dingtalkInstallations,
  dingtalkWebhooks,
  discordInstallations,
  slackInstallations,
} from "../db/schema";
import type { AppEnv } from "../types";
import { newId } from "./id";

// Each team's DingTalk Enterprise Internal App connection and Custom Group Robot webhooks.
// App credentials live in Worker secrets; a team connects Slack, Discord, or DingTalk, one at a time.

type Env = AppEnv["Bindings"];

export type TeamDingTalk = {
  corpId: string;
  orgName: string | null;
};

export type DingTalkWebhookSummary = {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
};

export type DingTalkWebhookSecret = {
  id: string;
  name: string;
  webhookUrl: string;
  signingSecret: string;
};

const appTokenKey = (teamId: string) => `dingtalk:app_token:${teamId}`;

/**
 * Returns the deployment's DingTalk Enterprise Internal App config, or null when any required
 * Worker secret (`DINGTALK_CLIENT_ID`, `DINGTALK_CLIENT_SECRET`, `DINGTALK_ROBOT_CODE`,
 * `DINGTALK_CORP_ID`) is unset.
 */
export function dingTalkConfig(env: Env): DingTalkAppConfig | null {
  const clientId = env.DINGTALK_CLIENT_ID?.trim();
  const clientSecret = env.DINGTALK_CLIENT_SECRET?.trim();
  const robotCode = env.DINGTALK_ROBOT_CODE?.trim();
  const corpId = env.DINGTALK_CORP_ID?.trim();
  if (!clientId || !clientSecret || !robotCode || !corpId) return null;
  const oapiBaseUrl = env.DINGTALK_API_PROXY_URL?.trim() || undefined;
  const proxySecret = env.DINGTALK_API_PROXY_SECRET?.trim() || undefined;
  return {
    clientId,
    clientSecret,
    robotCode,
    corpId,
    ...(oapiBaseUrl ? { oapiBaseUrl } : {}),
    ...(proxySecret ? { proxySecret } : {}),
  };
}

/** A team's DingTalk connection, or null if it hasn't connected one. */
export async function dingtalkForTeam(env: Env, teamId: string): Promise<TeamDingTalk | null> {
  const row = await createDb(env.DB)
    .select({ corpId: dingtalkInstallations.corpId, orgName: dingtalkInstallations.orgName })
    .from(dingtalkInstallations)
    .where(eq(dingtalkInstallations.teamId, teamId))
    .get();
  return row ? { corpId: row.corpId, orgName: row.orgName } : null;
}

/** The team a DingTalk organization (`corpId`) belongs to, or null if unconnected. */
export async function teamForCorp(env: Env, corpId: string): Promise<string | null> {
  if (!corpId) return null;
  const row = await createDb(env.DB)
    .select({ teamId: dingtalkInstallations.teamId })
    .from(dingtalkInstallations)
    .where(eq(dingtalkInstallations.corpId, corpId))
    .get();
  return row?.teamId ?? null;
}

/**
 * Saves (or replaces) a team's DingTalk connection. Returns `"taken"` if another team uses that
 * `corpId`, `"slack"` or `"discord"` if the team has another chat connected first, else `"saved"`.
 */
export async function saveDingTalkInstallation(
  env: Env,
  install: {
    teamId: string;
    corpId: string;
    orgName: string | null;
    installedBy: string | null;
  },
): Promise<"saved" | "taken" | "slack" | "discord"> {
  const db = createDb(env.DB);
  const owner = await teamForCorp(env, install.corpId);
  if (owner && owner !== install.teamId) return "taken";
  const [slack, discord] = await Promise.all([
    db
      .select({ teamId: slackInstallations.teamId })
      .from(slackInstallations)
      .where(eq(slackInstallations.teamId, install.teamId))
      .get(),
    db
      .select({ teamId: discordInstallations.teamId })
      .from(discordInstallations)
      .where(eq(discordInstallations.teamId, install.teamId))
      .get(),
  ]);
  if (slack) return "slack";
  if (discord) return "discord";
  const now = Math.floor(Date.now() / 1000);
  const values = {
    corpId: install.corpId,
    orgName: install.orgName,
    installedBy: install.installedBy,
    updatedAt: now,
  };
  await db
    .insert(dingtalkInstallations)
    .values({ teamId: install.teamId, createdAt: now, ...values })
    .onConflictDoUpdate({ target: dingtalkInstallations.teamId, set: values });
  return "saved";
}

/** Disconnects DingTalk for a team and clears its cached app access token in KV. */
export async function removeDingTalkInstallation(env: Env, teamId: string): Promise<void> {
  await Promise.all([
    createDb(env.DB).delete(dingtalkInstallations).where(eq(dingtalkInstallations.teamId, teamId)),
    env.SESSIONS.delete(appTokenKey(teamId)),
  ]);
}

/**
 * Returns the team's DingTalk app `accessToken`, caching it in `env.SESSIONS` for up to 6,900
 * seconds (`Math.min(6900, Math.max(60, expireIn - 300))`) so it refreshes before DingTalk's
 * 7,200 s expiry.
 */
export async function getDingTalkAppToken(env: Env, teamId: string): Promise<string> {
  const config = dingTalkConfig(env);
  if (!config) throw new Error("DingTalk is not configured on this server.");
  const key = appTokenKey(teamId);
  const cached = await env.SESSIONS.get(key);
  if (cached) return cached;
  const { accessToken, expireIn } = await getAppAccessToken(config);
  const expirationTtl = Math.min(6900, Math.max(60, expireIn - 300));
  await env.SESSIONS.put(key, accessToken, { expirationTtl });
  return accessToken;
}

/** Lists a team's registered Custom Group Robot webhooks (never returning encrypted secrets). */
export async function listDingTalkWebhooks(
  env: Env,
  teamId: string,
): Promise<DingTalkWebhookSummary[]> {
  return createDb(env.DB)
    .select({
      id: dingtalkWebhooks.id,
      name: dingtalkWebhooks.name,
      createdAt: dingtalkWebhooks.createdAt,
      updatedAt: dingtalkWebhooks.updatedAt,
    })
    .from(dingtalkWebhooks)
    .where(inTeam(dingtalkWebhooks, teamId))
    .orderBy(asc(dingtalkWebhooks.createdAt))
    .all();
}

/** Encrypts and stores a new DingTalk Custom Group Robot webhook for a team. */
export async function addDingTalkWebhook(
  env: Env,
  input: {
    teamId: string;
    name: string;
    webhookUrl: string;
    signingSecret: string;
    createdBy: string | null;
  },
): Promise<DingTalkWebhookSummary> {
  const [webhookUrlEncrypted, signingSecretEncrypted] = await Promise.all([
    encryptSecret(input.webhookUrl, env.SECRETS_KEY),
    encryptSecret(input.signingSecret, env.SECRETS_KEY),
  ]);
  const now = Math.floor(Date.now() / 1000);
  const id = newId();
  await createDb(env.DB)
    .insert(dingtalkWebhooks)
    .values(
      withTeam(input.teamId, {
        id,
        name: input.name,
        webhookUrlEncrypted,
        signingSecretEncrypted,
        createdBy: input.createdBy,
        createdAt: now,
        updatedAt: now,
      }),
    );
  return { id, name: input.name, createdAt: now, updatedAt: now };
}

/** Fetches and decrypts a single team-owned DingTalk webhook, or returns null if not found. */
export async function getDingTalkWebhook(
  env: Env,
  teamId: string,
  id: string,
): Promise<DingTalkWebhookSecret | null> {
  const row = await createDb(env.DB)
    .select({
      id: dingtalkWebhooks.id,
      name: dingtalkWebhooks.name,
      webhookUrlEncrypted: dingtalkWebhooks.webhookUrlEncrypted,
      signingSecretEncrypted: dingtalkWebhooks.signingSecretEncrypted,
    })
    .from(dingtalkWebhooks)
    .where(inTeam(dingtalkWebhooks, teamId, eq(dingtalkWebhooks.id, id)))
    .get();
  if (!row) return null;
  const [webhookUrl, signingSecret] = await Promise.all([
    decryptSecret(row.webhookUrlEncrypted, env.SECRETS_KEY),
    decryptSecret(row.signingSecretEncrypted, env.SECRETS_KEY),
  ]);
  return { id: row.id, name: row.name, webhookUrl, signingSecret };
}

/** Deletes a team-owned DingTalk webhook; returns true when a row was deleted. */
export async function removeDingTalkWebhook(
  env: Env,
  teamId: string,
  id: string,
): Promise<boolean> {
  const deleted = await createDb(env.DB)
    .delete(dingtalkWebhooks)
    .where(inTeam(dingtalkWebhooks, teamId, eq(dingtalkWebhooks.id, id)))
    .returning({ id: dingtalkWebhooks.id });
  return deleted.length > 0;
}
