// SPDX-License-Identifier: AGPL-3.0-only
import * as dingtalk from "@g3/dingtalk";
import * as discord from "@g3/discord";
import * as slack from "@g3/slack";
import type { AppEnv } from "../types";
import {
  type TeamDingTalk,
  dingTalkConfig,
  dingtalkForTeam,
  getDingTalkAppToken,
  getDingTalkWebhook,
  listDingTalkWebhooks,
} from "./dingtalk-install";
import { type TeamDiscord, discordForTeam, removeDiscordInstallation } from "./discord-install";
import { type TeamSlack, slackForTeam } from "./slack-install";

// A team's chat: Slack, Discord, or DingTalk, whichever it connected (never more than one).
// Everything G3ID sends to a team's members or channels goes through here, so apps never know
// which one a team uses. Messages come in Gearbox's chat format (`**bold**`, `[label](url)`,
// Unicode emoji); Discord reads it as it is, Slack gets mrkdwn (`toSlack`), and DingTalk gets
// DingTalk Markdown (`toDingTalkMarkdown` in @g3/dingtalk).

type Env = AppEnv["Bindings"];

export type ChatProvider = "slack" | "discord" | "dingtalk";

export const CHAT_LABELS: Record<ChatProvider, string> = {
  slack: "Slack",
  discord: "Discord",
  dingtalk: "DingTalk",
};

export type TeamChat =
  | ({ provider: "slack" } & TeamSlack)
  | ({ provider: "discord"; bot: { DISCORD_BOT_TOKEN: string } } & TeamDiscord)
  | ({ provider: "dingtalk"; teamId: string; config: dingtalk.DingTalkAppConfig } & TeamDingTalk);

/** The team's chat, or null when it has none. */
export async function chatForTeam(env: Env, teamId: string): Promise<TeamChat | null> {
  const teamDiscord = await discordForTeam(env, teamId);
  if (teamDiscord) {
    return {
      provider: "discord",
      bot: { DISCORD_BOT_TOKEN: env.DISCORD_BOT_TOKEN },
      ...teamDiscord,
    };
  }
  const teamDingTalk = await dingtalkForTeam(env, teamId);
  if (teamDingTalk) {
    const config = dingTalkConfig(env);
    if (config) {
      return {
        provider: "dingtalk",
        teamId,
        config,
        ...teamDingTalk,
      };
    }
  }
  const teamSlack = await slackForTeam(env, teamId);
  return teamSlack ? { provider: "slack", ...teamSlack } : null;
}

/** Which service a team uses for chat, if any (for pages and sign-in methods). */
export async function chatProvider(env: Env, teamId: string): Promise<ChatProvider | null> {
  return (await chatForTeam(env, teamId))?.provider ?? null;
}

/** Whether an id is a user on the team's chat (Slack U…/W…, Discord snowflake, or DingTalk id). */
export function isChatUserId(provider: ChatProvider, id: string): boolean {
  if (provider === "slack") return /^[UW][A-Z0-9]+$/.test(id);
  if (provider === "discord") return discord.isDiscordId(id);
  return id.trim().length > 0 && !/\s/.test(id.trim());
}

/** Whether an id is a channel on the team's chat (Slack C…/G…, Discord snowflake, or DingTalk webhook id). */
export function isChatChannelId(provider: ChatProvider, id: string): boolean {
  if (provider === "slack") return /^[CG][A-Z0-9]+$/.test(id);
  if (provider === "discord") return discord.isDiscordId(id);
  return /^[A-Za-z0-9_-]{1,64}$/.test(id);
}

/**
 * After Discord refused a send: if the bot is no longer in the team's server, the team's
 * Discord is forgotten, so its pages show it disconnected instead of failing quietly.
 */
async function checkDiscordStillThere(env: Env, teamId: string, chat: TeamChat, err: unknown) {
  if (chat.provider !== "discord" || !(err instanceof discord.DiscordApiError)) return;
  const guild = await discord.getGuild(chat.bot, chat.guildId).catch(() => undefined);
  if (guild === null) {
    console.error("[discord] the bot is no longer in the team's server", teamId);
    await removeDiscordInstallation(env, teamId);
  }
}

/** A DM from the team's bot to one person on its chat. Throws when it isn't sent. */
export async function sendChatDM(
  env: Env,
  teamId: string,
  chat: TeamChat,
  userId: string,
  text: string,
): Promise<void> {
  try {
    if (chat.provider === "slack") await slack.sendDM(userId, slack.toSlack(text), chat.slack);
    else if (chat.provider === "discord") await discord.sendDM(chat.bot, userId, text);
    else {
      const token = await getDingTalkAppToken(env, teamId);
      await dingtalk.sendBatchDM(chat.config, token, [userId], text);
    }
  } catch (err) {
    await checkDiscordStillThere(env, teamId, chat, err);
    throw err;
  }
}

/** A post from the team's bot in one of its channels. Throws when it isn't posted. */
export async function postToChannel(
  env: Env,
  teamId: string,
  chat: TeamChat,
  channelId: string,
  text: string,
): Promise<void> {
  try {
    if (chat.provider === "slack") {
      await slack.sendMessage(channelId, slack.toSlack(text), chat.slack);
    } else if (chat.provider === "discord") {
      await discord.sendMessage(chat.bot, channelId, text);
    } else {
      const webhook = await getDingTalkWebhook(env, teamId, channelId);
      if (!webhook) {
        throw new dingtalk.DingTalkApiError("channel_not_found", "DingTalk webhook not found.");
      }
      await dingtalk.sendGroupWebhook(webhook.webhookUrl, webhook.signingSecret, text);
    }
  } catch (err) {
    await checkDiscordStillThere(env, teamId, chat, err);
    throw err;
  }
}

/** Why a post was refused, in a word apps can show ("not_in_channel", "missing_permissions"). */
export function postError(err: unknown): string {
  if (err instanceof discord.DiscordApiError) {
    if (err.code === discord.DISCORD_ERRORS.missingAccess) return "not_in_channel";
    if (err.code === discord.DISCORD_ERRORS.missingPermissions) return "missing_permissions";
    if (err.code === discord.DISCORD_ERRORS.unknownChannel) return "channel_not_found";
    return err.message;
  }
  if (err instanceof dingtalk.DingTalkApiError) {
    if (err.errcode === "channel_not_found") return "channel_not_found";
    return err.message;
  }
  const message = err instanceof Error ? err.message : String(err);
  // @g3/slack's errors read "Slack API error: <code>".
  return message.replace(/^Slack API error: /, "");
}

export type ChatChannel = {
  id: string;
  name: string;
  isPrivate: boolean;
  /** The bot can post there (Slack: it's in the channel). */
  canPost: boolean;
};

/** The team's channels, by name, for admins choosing one. Throws when the service refuses. */
export async function listChatChannels(env: Env, chat: TeamChat): Promise<ChatChannel[]> {
  if (chat.provider === "discord") return discord.listChannels(chat.bot, chat.guildId);
  if (chat.provider === "dingtalk") {
    const webhooks = await listDingTalkWebhooks(env, chat.teamId);
    return webhooks.map((w) => ({
      id: w.id,
      name: w.name,
      isPrivate: false,
      canPost: true,
    }));
  }
  const channels = await slack.listChannels(chat.slack);
  return channels.map(({ id, name, isPrivate, isMember }) => ({
    id,
    name,
    isPrivate,
    canPost: isMember,
  }));
}
