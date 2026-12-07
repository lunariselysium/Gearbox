// SPDX-License-Identifier: AGPL-3.0-only
// DingTalk Enterprise Internal App REST API client, for G3ID (the only worker that talks to
// DingTalk). Uses plain fetch and Web Crypto so it runs directly inside Cloudflare Workers with
// zero external dependencies.

const LOGIN_BASE = "https://login.dingtalk.com";
const API_BASE = "https://api.dingtalk.com";
const DEFAULT_OAPI_BASE = "https://oapi.dingtalk.com";

/** Maximum recipients accepted per DingTalk `oToMessages/batchSend` call. */
export const DINGTALK_BATCH_DM_LIMIT = 20;

/** DingTalk TopAPI error codes this package checks for. */
export const DINGTALK_ERRORS = {
  userNotFound: 60121,
  ipNotInWhitelist: 60020,
} as const;

export type DingTalkAppConfig = {
  clientId: string;
  clientSecret: string;
  robotCode: string;
  corpId?: string;
  oapiBaseUrl?: string;
  proxySecret?: string;
};

export type DingTalkUser = {
  unionId: string;
  openId: string;
  nick: string;
  email?: string;
};

export type DingTalkAppToken = {
  accessToken: string;
  expireIn: number;
};

export type DingTalkOrgUser = {
  userId: string;
  contactType: number;
};

/** Typed error thrown when DingTalk returns a non-zero `errcode` or an HTTP error response. */
export class DingTalkApiError extends Error {
  readonly errcode: number | string;
  readonly errmsg: string;
  readonly status?: number;

  constructor(errcode: number | string, errmsg: string, status?: number) {
    super(`DingTalk API error ${errcode}: ${errmsg}`);
    this.name = "DingTalkApiError";
    this.errcode = errcode;
    this.errmsg = errmsg;
    this.status = status;
  }
}

function oapiBase(config: Pick<DingTalkAppConfig, "oapiBaseUrl">): string {
  const raw = config.oapiBaseUrl?.trim() || DEFAULT_OAPI_BASE;
  return raw.replace(/\/+$/, "");
}

function proxyHeaders(config: Pick<DingTalkAppConfig, "proxySecret">): Record<string, string> {
  return config.proxySecret ? { "X-DingTalk-Proxy-Secret": config.proxySecret } : {};
}

type ApiErrorPayload = {
  errcode?: number;
  errmsg?: string;
  code?: string | number;
  message?: string;
};

function toApiError(res: Response, data: ApiErrorPayload, fallback: string): DingTalkApiError {
  const errcode = data.errcode ?? data.code ?? res.status;
  const errmsg = data.errmsg ?? data.message ?? (res.statusText || fallback);
  return new DingTalkApiError(errcode, errmsg, res.status);
}

/** Builds the DingTalk Web OAuth 2.0 authorization URL. */
export function authorizeUrl(
  config: Pick<DingTalkAppConfig, "clientId">,
  opts: { redirectUri: string; state: string },
): string {
  const params = new URLSearchParams({
    redirect_uri: opts.redirectUri,
    response_type: "code",
    client_id: config.clientId,
    scope: "openid",
    state: opts.state,
    prompt: "consent",
  });
  return `${LOGIN_BASE}/oauth2/auth?${params}`;
}

/**
 * Exchanges a DingTalk OAuth authorization code for a user access token and fetches the signed-in
 * user's profile (`unionId`, `openId`, `nick`, optional `email`).
 */
export async function exchangeUserCode(
  config: Pick<DingTalkAppConfig, "clientId" | "clientSecret">,
  code: string,
): Promise<DingTalkUser> {
  const tokenRes = await fetch(`${API_BASE}/v1.0/oauth2/userAccessToken`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      clientId: config.clientId,
      clientSecret: config.clientSecret,
      code,
      grantType: "authorization_code",
    }),
  });
  const tokenData = (await tokenRes.json().catch(() => ({}))) as ApiErrorPayload & {
    accessToken?: string;
  };
  if (!tokenRes.ok || !tokenData.accessToken) {
    throw toApiError(tokenRes, tokenData, "Failed to exchange DingTalk authorization code");
  }

  const meRes = await fetch(`${API_BASE}/v1.0/contact/users/me`, {
    headers: { "x-acs-dingtalk-access-token": tokenData.accessToken },
  });
  const meData = (await meRes.json().catch(() => ({}))) as ApiErrorPayload & {
    unionId?: string;
    openId?: string;
    nick?: string;
    email?: string | null;
  };
  if (!meRes.ok || !meData.unionId || !meData.openId) {
    throw toApiError(meRes, meData, "Failed to fetch DingTalk user profile");
  }

  return {
    unionId: meData.unionId,
    openId: meData.openId,
    nick: meData.nick || meData.unionId,
    ...(meData.email ? { email: meData.email } : {}),
  };
}

/** Fetches an Enterprise Internal App access token (typically valid for 7,200 seconds). */
export async function getAppAccessToken(
  config: Pick<DingTalkAppConfig, "clientId" | "clientSecret">,
): Promise<DingTalkAppToken> {
  const res = await fetch(`${API_BASE}/v1.0/oauth2/accessToken`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      appKey: config.clientId,
      appSecret: config.clientSecret,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as ApiErrorPayload & {
    accessToken?: string;
    expireIn?: number;
  };
  if (!res.ok || !data.accessToken) {
    throw toApiError(res, data, "Failed to get DingTalk app access token");
  }
  return {
    accessToken: data.accessToken,
    expireIn: data.expireIn ?? 7200,
  };
}

/**
 * Looks up a member in the team's DingTalk organization by `unionId`. Returns `null` when
 * DingTalk answers `errcode === 60121` (user not found in org); throws `DingTalkApiError` for
 * other failures (such as `60020` IP whitelist errors).
 */
export async function getOrgUserByUnionId(
  config: Pick<DingTalkAppConfig, "oapiBaseUrl" | "proxySecret">,
  appAccessToken: string,
  unionId: string,
): Promise<DingTalkOrgUser | null> {
  const url = `${oapiBase(config)}/topapi/user/getbyunionid?access_token=${encodeURIComponent(
    appAccessToken,
  )}`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...proxyHeaders(config),
    },
    body: JSON.stringify({ unionid: unionId }),
  });
  const data = (await res.json().catch(() => ({}))) as ApiErrorPayload & {
    result?: { userid?: string; contact_type?: number };
  };
  if (data.errcode === DINGTALK_ERRORS.userNotFound) return null;
  if (!res.ok || data.errcode !== 0) {
    throw toApiError(res, data, "Failed to look up DingTalk user by unionId");
  }
  if (!data.result?.userid) return null;
  return {
    userId: data.result.userid,
    contactType: typeof data.result.contact_type === "number" ? data.result.contact_type : -1,
  };
}

const utc8Formatter = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function formatShanghaiTimestamp(unixSeconds: number, style?: string): string | null {
  const ms = unixSeconds * 1000 + 8 * 3600_000;
  const date = new Date(ms);
  if (!Number.isFinite(ms) || Number.isNaN(date.getTime())) return null;
  const parts: Record<string, string> = {};
  for (const part of utc8Formatter.formatToParts(date)) {
    if (part.type !== "literal") parts[part.type] = part.value;
  }
  const dateStr = `${parts.year}-${parts.month}-${parts.day}`;
  const timeShort = `${parts.hour}:${parts.minute}`;
  const timeLong = `${parts.hour}:${parts.minute}:${parts.second}`;
  if (style === "d" || style === "D") return dateStr;
  if (style === "t") return `${timeShort} (UTC+8)`;
  if (style === "T") return `${timeLong} (UTC+8)`;
  return `${dateStr} ${timeShort} (UTC+8)`;
}

function stripMarkdownLinks(line: string): string {
  let out = "";
  let i = 0;
  while (i < line.length) {
    if (line[i] === "[") {
      const closeBracket = line.indexOf("]", i + 1);
      if (closeBracket !== -1 && line[closeBracket + 1] === "(") {
        const label = line.slice(i + 1, closeBracket);
        if (!label.includes("\n")) {
          let depth = 1;
          let j = closeBracket + 2;
          let valid = true;
          while (j < line.length && depth > 0) {
            const ch = line[j];
            if (ch === "(") {
              depth++;
            } else if (ch === ")") {
              depth--;
            } else if (/\s/.test(ch)) {
              valid = false;
              break;
            }
            j++;
          }
          if (valid && depth === 0) {
            out += label;
            i = j;
            continue;
          }
        }
      }
    }
    out += line[i];
    i++;
  }
  return out;
}

function deriveTitle(markdown: string): string {
  for (const rawLine of markdown.split("\n")) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const plain = stripMarkdownLinks(trimmed.replace(/^[#>\-*•\s]+/, ""))
      .replace(/[*_`~]/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!plain) continue;
    return plain.length > 64 ? `${plain.slice(0, 63).trimEnd()}…` : plain;
  }
  return "Gearbox";
}

/**
 * Converts Gearbox's chat format (`**bold**`, `[label](url)`, `> `, `<t:UNIX:f>`) into DingTalk
 * Markdown `{ title, text }`, rendering Discord-style timestamps in `Asia/Shanghai` (UTC+8).
 */
export function toDingTalkMarkdown(text: string): { title: string; text: string } {
  const normalized = text
    .replace(/\r\n/g, "\n")
    .replace(/<t:(\d+)(?::([tTdDfFR]))?>/g, (full, unix: string, style?: string) => {
      return formatShanghaiTimestamp(Number(unix), style) ?? full;
    });
  return {
    title: deriveTitle(normalized),
    text: normalized,
  };
}

/**
 * Sends a Markdown direct message to one or more DingTalk org `userIds` using the Enterprise
 * Internal App Robot `oToMessages/batchSend` endpoint, chunked in batches of at most 20.
 */
export async function sendBatchDM(
  config: Pick<DingTalkAppConfig, "robotCode">,
  appAccessToken: string,
  userIds: string[],
  text: string,
): Promise<void> {
  const uniqueIds = [...new Set(userIds.map((id) => id.trim()).filter(Boolean))];
  if (uniqueIds.length === 0) return;

  const markdown = toDingTalkMarkdown(text);
  const msgParam = JSON.stringify(markdown);

  for (let i = 0; i < uniqueIds.length; i += DINGTALK_BATCH_DM_LIMIT) {
    const chunk = uniqueIds.slice(i, i + DINGTALK_BATCH_DM_LIMIT);
    const res = await fetch(`${API_BASE}/v1.0/robot/oToMessages/batchSend`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-acs-dingtalk-access-token": appAccessToken,
      },
      body: JSON.stringify({
        robotCode: config.robotCode,
        userIds: chunk,
        msgKey: "sampleMarkdown",
        msgParam,
      }),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as ApiErrorPayload;
      throw toApiError(res, data, "Failed to send DingTalk batch DM");
    }
  }
}

/**
 * Computes the URL-encoded HMAC-SHA256 signature required by DingTalk Custom Group Robot webhooks
 * configured with `加签` (`${timestampMs}\n${secret}` -> HMAC-SHA256 -> Base64 -> `encodeURIComponent`).
 */
export async function signWebhook(secret: string, timestampMs: number): Promise<string> {
  if (!secret) throw new Error("DingTalk webhook signing secret is required.");
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(`${timestampMs}\n${secret}`));
  const bytes = new Uint8Array(sig);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return encodeURIComponent(btoa(binary));
}

/**
 * Posts a Markdown message to a DingTalk Custom Group Robot webhook signed with HMAC-SHA256
 * (`timestamp` and `sign` query parameters).
 */
export async function sendGroupWebhook(
  webhookUrl: string,
  signingSecret: string,
  text: string,
): Promise<void> {
  const timestamp = Date.now();
  const sign = await signWebhook(signingSecret, timestamp);

  const url = new URL(webhookUrl);
  url.hash = "";
  url.searchParams.delete("timestamp");
  url.searchParams.delete("sign");
  const sep = url.search ? "&" : "?";
  const targetUrl = `${url.toString()}${sep}timestamp=${timestamp}&sign=${sign}`;

  const markdown = toDingTalkMarkdown(text);
  const res = await fetch(targetUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      msgtype: "markdown",
      markdown,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as ApiErrorPayload;
  if (!res.ok || (data.errcode !== undefined && data.errcode !== 0)) {
    throw toApiError(res, data, "Failed to send DingTalk group webhook");
  }
}
