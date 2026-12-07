// SPDX-License-Identifier: AGPL-3.0-only
import { DINGTALK_BATCH_DM_LIMIT, sendBatchDM } from "@g3/dingtalk";
import { type SQL, and, eq } from "drizzle-orm";
import { createDb } from "../db";
import { coreUserIdentities, coreUsers } from "../db/schema";
import type { AppEnv } from "../types";
import { chatForTeam, sendChatDM } from "./chat";
import { getDingTalkAppToken } from "./dingtalk-install";

/**
 * DMs the team's active members matching `which` that have the team's chat (Slack, Discord, or
 * DingTalk) linked, from the team's own bot. `text` is in Gearbox's chat format (lib/chat.ts).
 * Null when the team has no chat. Never throws for one DM that fails.
 */
export async function dmMembers(env: AppEnv["Bindings"], teamId: string, text: string, which: SQL) {
  const chat = await chatForTeam(env, teamId);
  if (!chat) return null;
  const rows = await createDb(env.DB)
    .select({
      chatId: coreUserIdentities.providerId,
      orgUserId: coreUserIdentities.providerOrgUserId,
    })
    .from(coreUsers)
    .innerJoin(coreUserIdentities, eq(coreUserIdentities.userId, coreUsers.id))
    .where(
      and(
        eq(coreUsers.teamId, teamId),
        eq(coreUsers.status, "active"),
        eq(coreUserIdentities.provider, chat.provider),
        which,
      ),
    )
    .all();

  if (chat.provider === "dingtalk") {
    const ids = [
      ...new Set(rows.map((r) => r.orgUserId?.trim()).filter((id): id is string => !!id)),
    ];
    if (ids.length === 0) return { sent: 0, members: 0 };
    let token: string;
    try {
      token = await getDingTalkAppToken(env, teamId);
    } catch (err) {
      console.error("[dingtalk] app access token fetch failed", err);
      return { sent: 0, members: ids.length };
    }
    let sent = 0;
    for (let i = 0; i < ids.length; i += DINGTALK_BATCH_DM_LIMIT) {
      const chunk = ids.slice(i, i + DINGTALK_BATCH_DM_LIMIT);
      try {
        await sendBatchDM(chat.config, token, chunk, text);
        sent += chunk.length;
      } catch (err) {
        console.error("[dingtalk] batch DM failed", chunk, err);
      }
    }
    return { sent, members: ids.length };
  }

  const ids = [...new Set(rows.map((r) => r.chatId).filter((id): id is string => !!id))];
  let sent = 0;
  for (const id of ids) {
    try {
      await sendChatDM(env, teamId, chat, id, text);
      sent++;
    } catch (err) {
      console.error(`[${chat.provider}] member DM failed`, id, err);
    }
  }
  return { sent, members: ids.length };
}

/** DMs every active admin of the team with its chat linked (see dmMembers). */
export const dmAdmins = (env: AppEnv["Bindings"], teamId: string, text: string) =>
  dmMembers(env, teamId, text, eq(coreUsers.isAdmin, 1));

/** DMs one member by their G3ID id, if they have the team's chat linked. False when not sent. */
export const dmMember = async (
  env: AppEnv["Bindings"],
  teamId: string,
  userId: string,
  text: string,
) => ((await dmMembers(env, teamId, text, eq(coreUsers.id, userId)))?.sent ?? 0) > 0;
