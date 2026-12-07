// SPDX-License-Identifier: AGPL-3.0-only
export type AppEnv = {
  Bindings: {
    DB: D1Database;
    SESSIONS: KVNamespace;
    RATE_LIMIT: KVNamespace;
    GOOGLE_CLIENT_ID: string;
    GOOGLE_CLIENT_SECRET: string;
    GOOGLE_REDIRECT_URI: string;
    GITHUB_CLIENT_ID: string;
    GITHUB_CLIENT_SECRET: string;
    GITHUB_REDIRECT_URI: string;
    SLACK_BOT_TOKEN: string;
    SLACK_SIGNING_SECRET: string;
    SLACK_TEAM_ID: string;
    SLACK_APP_ID: string;
    /** The Slack app's OAuth credentials, for installing it into a team's workspace. */
    SLACK_CLIENT_ID?: string;
    SLACK_CLIENT_SECRET?: string;
    /**
     * The Discord app (one for every team): its OAuth credentials, its bot's token (secrets) and,
     * for the site's team, where Discord calls back (localhost in dev). Always set: every team can
     * choose Discord.
     */
    DISCORD_CLIENT_ID: string;
    DISCORD_CLIENT_SECRET: string;
    DISCORD_BOT_TOKEN: string;
    DISCORD_REDIRECT_URI?: string;
    /**
     * DingTalk Enterprise Internal App (one app per deployment, optional): credentials and
     * optional static-IP proxy override (`oapiBaseUrl`, `proxySecret`).
     */
    DINGTALK_CLIENT_ID?: string;
    DINGTALK_CLIENT_SECRET?: string;
    DINGTALK_ROBOT_CODE?: string;
    DINGTALK_CORP_ID?: string;
    DINGTALK_REDIRECT_URI?: string;
    DINGTALK_API_PROXY_URL?: string;
    DINGTALK_API_PROXY_SECRET?: string;
    /** Encrypts secrets stored in D1, like each team's Slack bot token (`encryptSecret` in @g3/auth). */
    SECRETS_KEY?: string;
    /**
     * Turnstile, for signing up without the team's chat (lib/open-signup.ts): the widget's site
     * key (public; the sign-up page shows it) and its secret. Without both, nobody signs up that way.
     */
    TURNSTILE_SITE_KEY?: string;
    TURNSTILE_SECRET_KEY?: string;
    /**
     * Cloudflare Email Service, for email sign-in's codes (lib/email.ts; docs/deploy.md, "Email"),
     * and how many emails it may send in any 31 days. Without both, nothing is emailed and email
     * sign-in can't be switched on.
     */
    EMAIL?: SendEmail;
    EMAIL_LIMIT?: string;
    STEAM_API_KEY: string;
    STEAM_REDIRECT_URI: string;
    FRONTEND_URL: string;
    /**
     * The platform, for the team's log (`lib/team-log.ts`): G3ID's own big changes and the ones
     * other apps send it. Optional: a missing log line never stops a change.
     */
    PLATFORM?: Fetcher;
    /** Local dev only: the dev gateway (http://localhost:8796), for other teams' addresses. */
    LOCAL_GATEWAY_URL?: string;
    ENVIRONMENT?: string;
  };
  Variables: {
    userId?: string;
    kioskDeviceId?: number;
    /** The team of the kiosk the request came from (requireKioskToken). */
    kioskTeamId?: string;
    /** The signed-in admin's team, on /admin routes: they only see and change its records. */
    adminTeamId?: string;
  };
};
