// SPDX-License-Identifier: AGPL-3.0-only
// DingTalk's API as workers' tests see it (G3ID's and the platform's), with nothing sent anywhere.
// Deterministic OAuth codes:
// - "dt:<unionId>"      -> normal org member (contact_type: 0, no email)
// - "dt:ext-<unionId>"  -> external contact (contact_type: 1)
// - "dt:mail-<unionId>" -> normal org member returning an email
//
// `batchSend` DMs and signed webhook posts are recorded: GET https://api.dingtalk.com/__sent gives
// them back, DELETE https://api.dingtalk.com/__sent clears them (including secrets), and
// POST https://api.dingtalk.com/__webhook_secret registers { accessToken, secret }.

export type SentDingTalkMessage =
  | {
      kind: "dm";
      robotCode: string;
      userIds: string[];
      msgKey: string;
      title: string;
      text: string;
    }
  | {
      kind: "webhook";
      accessToken: string;
      title: string;
      text: string;
      timestamp: string;
      sign: string;
    };

const sent: SentDingTalkMessage[] = [];
const externalUnionIds = new Set<string>();
const missingUnionIds = new Set<string>();
const webhookSecrets = new Map<string, string>();

export function getSentDingTalkMessages(): SentDingTalkMessage[] {
  return [...sent];
}

export function registerFakeDingTalkWebhookSecret(accessToken: string, secret: string): void {
  if (!accessToken) throw new Error("DingTalk webhook access token is required.");
  if (!secret) throw new Error("DingTalk webhook signing secret is required.");
  webhookSecrets.set(accessToken, secret);
}

export function clearSentDingTalkMessages(): void {
  sent.length = 0;
  externalUnionIds.clear();
  missingUnionIds.clear();
  webhookSecrets.clear();
}

const json = (body: unknown, status = 200) => Response.json(body, { status });

const apiError = (status: number, code: string, message: string) => json({ code, message }, status);

const oapiError = (errcode: number, errmsg: string) => json({ errcode, errmsg });

function parseCode(code: string): {
  unionId: string;
  external: boolean;
  missing: boolean;
  email?: string;
} | null {
  if (!code.startsWith("dt:")) return null;
  const raw = code.slice(3);
  if (!raw) return null;
  if (raw.startsWith("ext-")) {
    const unionId = raw.slice(4);
    return unionId ? { unionId, external: true, missing: false } : null;
  }
  if (raw.startsWith("mail-")) {
    const unionId = raw.slice(5);
    return unionId
      ? { unionId, external: false, missing: false, email: `${unionId}@dingtalk.test` }
      : null;
  }
  if (raw.startsWith("missing-")) {
    const unionId = raw.slice(8);
    return unionId ? { unionId, external: false, missing: true } : null;
  }
  return { unionId: raw, external: false, missing: false };
}

export async function fakeDingTalk(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;

  if (path === "/__sent") {
    if (request.method === "DELETE") {
      clearSentDingTalkMessages();
      return json({ ok: true });
    }
    return json(sent);
  }

  if (path === "/__webhook_secret" && request.method === "POST") {
    const body = (await request.json().catch(() => ({}))) as {
      accessToken?: unknown;
      secret?: unknown;
    };
    if (typeof body.accessToken !== "string" || !body.accessToken) {
      return apiError(400, "invalidParameter", "DingTalk webhook access token is required.");
    }
    if (typeof body.secret !== "string" || !body.secret) {
      return apiError(400, "invalidParameter", "DingTalk webhook signing secret is required.");
    }
    registerFakeDingTalkWebhookSecret(body.accessToken, body.secret);
    return json({ ok: true });
  }

  if (url.hostname === "login.dingtalk.com") {
    if (path === "/oauth2/auth") return json({ ok: true });
    return apiError(404, "NotFound", `Fake DingTalk login has no ${request.method} ${path}`);
  }

  if (url.hostname === "api.dingtalk.com") {
    if (path === "/v1.0/oauth2/userAccessToken" && request.method === "POST") {
      const body = (await request.json().catch(() => ({}))) as {
        clientId?: string;
        clientSecret?: string;
        code?: string;
        grantType?: string;
      };
      if (
        !body.clientId ||
        !body.clientSecret ||
        body.grantType !== "authorization_code" ||
        !body.code
      ) {
        return apiError(400, "invalidParameter", "Invalid token request");
      }
      const parsed = parseCode(body.code);
      if (!parsed) return apiError(400, "invalidCode", "Invalid authorization code");

      if (parsed.external) externalUnionIds.add(parsed.unionId);
      else externalUnionIds.delete(parsed.unionId);

      if (parsed.missing) missingUnionIds.add(parsed.unionId);
      else missingUnionIds.delete(parsed.unionId);

      return json({
        accessToken: `dt-user:${body.code}`,
        refreshToken: `dt-refresh:${body.code}`,
        expireIn: 7200,
      });
    }

    if (path === "/v1.0/contact/users/me" && request.method === "GET") {
      const token = request.headers.get("x-acs-dingtalk-access-token") ?? "";
      if (!token.startsWith("dt-user:")) {
        return apiError(401, "InvalidAuthentication", "Unauthorized");
      }
      const parsed = parseCode(token.slice("dt-user:".length));
      if (!parsed) return apiError(401, "InvalidAuthentication", "Unauthorized");
      return json({
        unionId: parsed.unionId,
        openId: `open-${parsed.unionId}`,
        nick: `Member ${parsed.unionId}`,
        ...(parsed.email ? { email: parsed.email } : {}),
      });
    }

    if (path === "/v1.0/oauth2/accessToken" && request.method === "POST") {
      const body = (await request.json().catch(() => ({}))) as {
        appKey?: string;
        appSecret?: string;
      };
      if (!body.appKey || !body.appSecret) {
        return apiError(400, "invalidParameter", "Missing appKey or appSecret");
      }
      return json({
        accessToken: `dt-app:${body.appKey}`,
        expireIn: 7200,
      });
    }

    if (path === "/v1.0/robot/oToMessages/batchSend" && request.method === "POST") {
      const token = request.headers.get("x-acs-dingtalk-access-token") ?? "";
      if (!token.startsWith("dt-app:")) {
        return apiError(401, "InvalidAuthentication", "Unauthorized");
      }
      const body = (await request.json().catch(() => ({}))) as {
        robotCode?: string;
        userIds?: string[];
        msgKey?: string;
        msgParam?: string;
      };
      if (
        !body.robotCode ||
        !Array.isArray(body.userIds) ||
        body.userIds.length === 0 ||
        body.userIds.length > 20 ||
        typeof body.msgParam !== "string" ||
        !body.msgParam
      ) {
        return apiError(400, "invalidParameter", "Invalid batchSend payload");
      }
      let param: { title?: string; text?: string };
      try {
        const parsed = JSON.parse(body.msgParam) as unknown;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          return apiError(400, "invalidParameter", "Invalid msgParam JSON");
        }
        param = parsed as { title?: string; text?: string };
      } catch {
        return apiError(400, "invalidParameter", "Invalid msgParam JSON");
      }
      sent.push({
        kind: "dm",
        robotCode: body.robotCode,
        userIds: body.userIds,
        msgKey: body.msgKey ?? "sampleMarkdown",
        title: param.title ?? "",
        text: param.text ?? "",
      });
      return json({
        processQueryKey: `pq-${crypto.randomUUID()}`,
        invalidStaffIdList: [],
        flowControlledStaffIdList: [],
      });
    }

    return apiError(404, "NotFound", `Fake DingTalk API has no ${request.method} ${path}`);
  }

  if (url.hostname === "oapi.dingtalk.com") {
    if (path === "/topapi/user/getbyunionid" && request.method === "POST") {
      const accessToken = url.searchParams.get("access_token") ?? "";
      if (!accessToken.startsWith("dt-app:")) {
        return oapiError(40014, "invalid access_token");
      }
      const body = (await request.json().catch(() => ({}))) as { unionid?: string };
      const unionId = body.unionid ?? "";
      if (!unionId) return oapiError(40035, "missing unionid");
      if (unionId.startsWith("ipblocked-")) return oapiError(60020, "IP not in whitelist");
      if (unionId.startsWith("missing-") || missingUnionIds.has(unionId)) {
        return oapiError(60121, "User not found");
      }
      const isExternal = unionId.startsWith("ext-") || externalUnionIds.has(unionId);
      return json({
        errcode: 0,
        errmsg: "ok",
        result: {
          userid: `staff-${unionId}`,
          contact_type: isExternal ? 1 : 0,
        },
      });
    }

    if (path === "/robot/send" && request.method === "POST") {
      const accessToken = url.searchParams.get("access_token") ?? "";
      const timestamp = url.searchParams.get("timestamp") ?? "";
      const sign = url.searchParams.get("sign") ?? "";
      if (!accessToken) return oapiError(300001, "missing access_token");
      if (accessToken === "invalid-token") return oapiError(300001, "token is not exist");
      if (!/^\d+$/.test(timestamp)) {
        return oapiError(310000, "timestamp invalid");
      }
      const ts = Number(timestamp);
      if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > 3_600_000) {
        return oapiError(310000, "timestamp invalid");
      }
      if (!sign || /\s/.test(sign)) {
        return oapiError(310000, "sign not match");
      }
      let decodedSign: string;
      try {
        decodedSign = atob(sign);
      } catch {
        return oapiError(310000, "sign not match");
      }
      if (decodedSign.length !== 32) {
        return oapiError(310000, "sign not match");
      }
      const registeredSecret = webhookSecrets.get(accessToken);
      if (registeredSecret !== undefined) {
        const encoder = new TextEncoder();
        const key = await crypto.subtle.importKey(
          "raw",
          encoder.encode(registeredSecret),
          { name: "HMAC", hash: "SHA-256" },
          false,
          ["sign"],
        );
        const sig = await crypto.subtle.sign(
          "HMAC",
          key,
          encoder.encode(`${timestamp}\n${registeredSecret}`),
        );
        const bytes = new Uint8Array(sig);
        let binary = "";
        for (const b of bytes) binary += String.fromCharCode(b);
        if (sign !== btoa(binary)) {
          return oapiError(310000, "sign not match");
        }
      }
      const body = (await request.json().catch(() => ({}))) as {
        msgtype?: string;
        markdown?: { title?: string; text?: string };
      };
      if (body.msgtype !== "markdown" || !body.markdown?.title || !body.markdown?.text) {
        return oapiError(400002, "invalid markdown payload");
      }
      sent.push({
        kind: "webhook",
        accessToken,
        title: body.markdown.title,
        text: body.markdown.text,
        timestamp,
        sign,
      });
      return json({ errcode: 0, errmsg: "ok" });
    }

    return oapiError(404, `Fake DingTalk OAPI has no ${request.method} ${path}`);
  }

  return apiError(502, "NotStubbed", `Not a DingTalk host: ${url.hostname}`);
}
