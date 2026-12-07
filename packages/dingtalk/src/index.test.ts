// SPDX-License-Identifier: AGPL-3.0-only
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearSentDingTalkMessages,
  fakeDingTalk,
  getSentDingTalkMessages,
  registerFakeDingTalkWebhookSecret,
} from "../../testing/src/dingtalk.ts";
import {
  DingTalkApiError,
  type DingTalkAppConfig,
  authorizeUrl,
  exchangeUserCode,
  getAppAccessToken,
  getOrgUserByUnionId,
  sendBatchDM,
  sendGroupWebhook,
  signWebhook,
  toDingTalkMarkdown,
} from "./index.ts";

const config: DingTalkAppConfig = {
  clientId: "ding-client-id",
  clientSecret: "ding-client-secret",
  robotCode: "ding-robot-code",
  corpId: "ding-corp-id",
};

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  clearSentDingTalkMessages();
  vi.restoreAllMocks();
});

describe("authorizeUrl", () => {
  it("builds the DingTalk OAuth2 authorize URL with required query params", () => {
    const raw = authorizeUrl(config, {
      redirectUri: "https://id.example.com/api/auth/dingtalk/callback",
      state: "state-123",
    });
    const url = new URL(raw);
    expect(`${url.origin}${url.pathname}`).toBe("https://login.dingtalk.com/oauth2/auth");
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://id.example.com/api/auth/dingtalk/callback",
    );
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("client_id")).toBe("ding-client-id");
    expect(url.searchParams.get("scope")).toBe("openid");
    expect(url.searchParams.get("state")).toBe("state-123");
    expect(url.searchParams.get("prompt")).toBe("consent");
  });
});

describe("exchangeUserCode", () => {
  it("exchanges code and fetches user profile without email", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, init });
      if (url === "https://api.dingtalk.com/v1.0/oauth2/userAccessToken") {
        return Response.json({ accessToken: "user-tok-1", expireIn: 7200 });
      }
      if (url === "https://api.dingtalk.com/v1.0/contact/users/me") {
        return Response.json({
          unionId: "union-1",
          openId: "open-1",
          nick: "Alice",
          email: "",
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as typeof fetch;

    const user = await exchangeUserCode(config, "auth-code-1");
    expect(user).toEqual({
      unionId: "union-1",
      openId: "open-1",
      nick: "Alice",
    });
    expect("email" in user).toBe(false);
    expect(calls).toHaveLength(2);
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({
      clientId: "ding-client-id",
      clientSecret: "ding-client-secret",
      code: "auth-code-1",
      grantType: "authorization_code",
    });
    expect((calls[1].init?.headers as Record<string, string>)["x-acs-dingtalk-access-token"]).toBe(
      "user-tok-1",
    );
  });

  it("includes email when DingTalk returns one", async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/userAccessToken")) {
        return Response.json({ accessToken: "user-tok-2" });
      }
      return Response.json({
        unionId: "union-2",
        openId: "open-2",
        nick: "Bob",
        email: "bob@team.test",
      });
    }) as typeof fetch;

    const user = await exchangeUserCode(config, "auth-code-2");
    expect(user).toEqual({
      unionId: "union-2",
      openId: "open-2",
      nick: "Bob",
      email: "bob@team.test",
    });
  });

  it("throws DingTalkApiError when token exchange fails", async () => {
    globalThis.fetch = (async () =>
      Response.json(
        { code: "invalidCode", message: "Invalid auth code" },
        { status: 400 },
      )) as typeof fetch;

    await expect(exchangeUserCode(config, "bad")).rejects.toMatchObject({
      name: "DingTalkApiError",
      errcode: "invalidCode",
      errmsg: "Invalid auth code",
      status: 400,
    });
  });

  it("throws DingTalkApiError when user profile lookup fails", async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/userAccessToken")) {
        return Response.json({ accessToken: "user-tok-3" });
      }
      return Response.json({ code: "InvalidAuthentication", message: "Expired" }, { status: 401 });
    }) as typeof fetch;

    await expect(exchangeUserCode(config, "code-3")).rejects.toBeInstanceOf(DingTalkApiError);
  });
});

describe("getAppAccessToken", () => {
  it("fetches app access token with appKey and appSecret", async () => {
    let sentBody: unknown;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe("https://api.dingtalk.com/v1.0/oauth2/accessToken");
      sentBody = JSON.parse(String(init?.body));
      return Response.json({ accessToken: "app-tok-1", expireIn: 7200 });
    }) as typeof fetch;

    const token = await getAppAccessToken(config);
    expect(sentBody).toEqual({
      appKey: "ding-client-id",
      appSecret: "ding-client-secret",
    });
    expect(token).toEqual({ accessToken: "app-tok-1", expireIn: 7200 });
  });

  it("throws DingTalkApiError on HTTP failure", async () => {
    globalThis.fetch = (async () =>
      Response.json(
        { code: "invalidAppKey", message: "Bad key" },
        { status: 400 },
      )) as typeof fetch;

    await expect(getAppAccessToken(config)).rejects.toBeInstanceOf(DingTalkApiError);
  });
});

describe("getOrgUserByUnionId", () => {
  it("returns internal org user for contact_type 0", async () => {
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe(
        "https://oapi.dingtalk.com/topapi/user/getbyunionid?access_token=app-tok",
      );
      expect(JSON.parse(String(init?.body))).toEqual({ unionid: "u1" });
      return Response.json({
        errcode: 0,
        errmsg: "ok",
        result: { userid: "staff-1", contact_type: 0 },
      });
    }) as typeof fetch;

    const result = await getOrgUserByUnionId(config, "app-tok", "u1");
    expect(result).toEqual({ userId: "staff-1", contactType: 0 });
  });

  it("returns contactType 1 for external contacts", async () => {
    globalThis.fetch = (async () =>
      Response.json({
        errcode: 0,
        errmsg: "ok",
        result: { userid: "ext-1", contact_type: 1 },
      })) as typeof fetch;

    const result = await getOrgUserByUnionId(config, "app-tok", "u-ext");
    expect(result).toEqual({ userId: "ext-1", contactType: 1 });
  });

  it("returns null on errcode 60121 (user not found in org)", async () => {
    globalThis.fetch = (async () =>
      Response.json({ errcode: 60121, errmsg: "User not found" })) as typeof fetch;

    const result = await getOrgUserByUnionId(config, "app-tok", "missing");
    expect(result).toBeNull();
  });

  it("throws DingTalkApiError on errcode 60020 (IP whitelist)", async () => {
    globalThis.fetch = (async () =>
      Response.json({ errcode: 60020, errmsg: "IP not in whitelist" })) as typeof fetch;

    await expect(getOrgUserByUnionId(config, "app-tok", "u1")).rejects.toMatchObject({
      name: "DingTalkApiError",
      errcode: 60020,
      errmsg: "IP not in whitelist",
    });
  });

  it("uses custom oapiBaseUrl (without trailing slash) and sends proxySecret header", async () => {
    let capturedUrl = "";
    let capturedHeaders: Record<string, string> = {};
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input);
      capturedHeaders = init?.headers as Record<string, string>;
      return Response.json({
        errcode: 0,
        errmsg: "ok",
        result: { userid: "staff-proxy", contact_type: 0 },
      });
    }) as typeof fetch;

    const proxiedConfig: DingTalkAppConfig = {
      ...config,
      oapiBaseUrl: "https://proxy.example.com/dingtalk///",
      proxySecret: "shared-proxy-secret",
    };

    const result = await getOrgUserByUnionId(proxiedConfig, "app-tok", "u-proxy");
    expect(result).toEqual({ userId: "staff-proxy", contactType: 0 });
    expect(capturedUrl).toBe(
      "https://proxy.example.com/dingtalk/topapi/user/getbyunionid?access_token=app-tok",
    );
    expect(capturedHeaders["X-DingTalk-Proxy-Secret"]).toBe("shared-proxy-secret");
  });
});

describe("toDingTalkMarkdown", () => {
  it("preserves Gearbox markdown and formats <t:UNIX:f> in Asia/Shanghai (UTC+8)", () => {
    // 1700000000 = 2023-11-14T22:13:20Z -> 2023-11-15 06:13 in Asia/Shanghai (UTC+8)
    const input = [
      "🎉 **New release candidate approved!**",
      "> Review [Release v1](https://shop.example.com/r/1)",
      "Time: <t:1700000000:f>",
      "Date: <t:1700000000:d> | Short: <t:1700000000:t> | Long: <t:1700000000:T> | Bare: <t:1700000000>",
    ].join("\n");

    const md = toDingTalkMarkdown(input);
    expect(md.title).toBe("🎉 New release candidate approved!");
    expect(md.text).toContain("**New release candidate approved!**");
    expect(md.text).toContain("> Review [Release v1](https://shop.example.com/r/1)");
    expect(md.text).toContain("Time: 2023-11-15 06:13 (UTC+8)");
    expect(md.text).toContain("Date: 2023-11-15");
    expect(md.text).toContain("Short: 06:13 (UTC+8)");
    expect(md.text).toContain("Long: 06:13:20 (UTC+8)");
    expect(md.text).toContain("Bare: 2023-11-15 06:13 (UTC+8)");
  });

  it("derives a concise title from markdown links and truncates long lines", () => {
    const md = toDingTalkMarkdown(
      "[Order #42](https://orders.example.com/42) — **M4 Socket Head Cap Screws** approved for purchase by mentor",
    );
    expect(md.title.length).toBeLessThanOrEqual(64);
    expect(md.title.startsWith("Order #42 — M4 Socket Head Cap Screws")).toBe(true);
    expect(md.title.endsWith("…")).toBe(true);
  });

  it("falls back to 'Gearbox' title when input has no plain text", () => {
    expect(toDingTalkMarkdown("   \n  ").title).toBe("Gearbox");
  });

  it("scans lines sequentially in deriveTitle when leading lines contain only markdown syntax", () => {
    expect(toDingTalkMarkdown("---\nReal Notification Title").title).toBe(
      "Real Notification Title",
    );
    expect(toDingTalkMarkdown("___\n***\n> \n# \n**Actual Title**").title).toBe("Actual Title");
    expect(toDingTalkMarkdown("---\n___").title).toBe("Gearbox");
  });

  it("handles nested parentheses in markdown links when deriving title", () => {
    expect(toDingTalkMarkdown("[Wiki](https://en.wikipedia.org/wiki/Foo_(bar))").title).toBe(
      "Wiki",
    );
    expect(toDingTalkMarkdown("[Wiki](https://en.wikipedia.org/wiki/Foo_(bar)) (note)").title).toBe(
      "Wiki (note)",
    );
    expect(
      toDingTalkMarkdown("[First](https://a.test/x_(1)) and [Second](https://b.test/y_(2))").title,
    ).toBe("First and Second");
  });

  it("formats pre-1992 timestamps in fixed UTC+8 regardless of PRC historical DST", () => {
    // 646790400 = 1990-07-01T00:00:00Z -> always 1990-07-01 08:00 (UTC+8)
    const md = toDingTalkMarkdown(
      "<t:646790400:f> | <t:646790400:d> | <t:646790400:t> | <t:646790400:T>",
    );
    expect(md.text).toBe(
      "1990-07-01 08:00 (UTC+8) | 1990-07-01 | 08:00 (UTC+8) | 08:00:00 (UTC+8)",
    );
  });
});

describe("signWebhook", () => {
  it("matches precomputed independent HMAC-SHA256 vectors (including +, /, and = encoding)", async () => {
    // Independent Node crypto.createHmac("sha256", secret).update(`${timestamp}\n${secret}`).digest("base64") vectors:
    await expect(signWebhook("SECtestSecretValue123", 1700000000000)).resolves.toBe(
      "7CxKKdbklalcjP7ZXdSsAyv1vnk8hRK6dYJoqGEuBL0%3D",
    );
    await expect(signWebhook("SECtest1", 1700000000000)).resolves.toBe(
      "k%2BhlUJDe0NLnhx%2FP72ygXWD7U8Ait3TbR1i18gIg4Ww%3D",
    );
  });

  it("throws when secret is empty", async () => {
    await expect(signWebhook("", 1700000000000)).rejects.toThrow(/secret/i);
  });
});

describe("sendBatchDM", () => {
  it("chunks 25 unique userIds into 2 batchSend calls (20 + 5)", async () => {
    const payloads: { robotCode: string; userIds: string[]; msgKey: string; msgParam: string }[] =
      [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe("https://api.dingtalk.com/v1.0/robot/oToMessages/batchSend");
      expect((init?.headers as Record<string, string>)["x-acs-dingtalk-access-token"]).toBe(
        "app-tok",
      );
      payloads.push(JSON.parse(String(init?.body)));
      return Response.json({ processQueryKey: "pq-1" });
    }) as typeof fetch;

    const ids = Array.from({ length: 25 }, (_, i) => `staff-${i + 1}`);
    // Include duplicates and blank entries to confirm deduplication & sanitization.
    await sendBatchDM(
      config,
      "app-tok",
      ["", "staff-1", ...ids, "  "],
      "**Hello** <t:1700000000:f>",
    );

    expect(payloads).toHaveLength(2);
    expect(payloads[0].robotCode).toBe("ding-robot-code");
    expect(payloads[0].msgKey).toBe("sampleMarkdown");
    expect(payloads[0].userIds).toHaveLength(20);
    expect(payloads[1].userIds).toHaveLength(5);
    expect([...payloads[0].userIds, ...payloads[1].userIds]).toEqual(ids);
    expect(JSON.parse(payloads[0].msgParam)).toEqual({
      title: "Hello 2023-11-15 06:13 (UTC+8)",
      text: "**Hello** 2023-11-15 06:13 (UTC+8)",
    });
  });

  it("makes zero HTTP calls when userIds is empty", async () => {
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    await sendBatchDM(config, "app-tok", [], "No recipients");
    await sendBatchDM(config, "app-tok", ["", "   "], "No recipients");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("throws DingTalkApiError when batchSend returns an HTTP error", async () => {
    globalThis.fetch = (async () =>
      Response.json(
        { code: "Forbidden.AccessDenied", message: "No permission" },
        { status: 403 },
      )) as typeof fetch;

    await expect(sendBatchDM(config, "app-tok", ["staff-1"], "Hello")).rejects.toMatchObject({
      name: "DingTalkApiError",
      errcode: "Forbidden.AccessDenied",
      status: 403,
    });
  });
});

describe("sendGroupWebhook", () => {
  it("appends timestamp and sign cleanly and posts markdown payload", async () => {
    vi.spyOn(Date, "now").mockReturnValue(1700000000000);
    let capturedUrl = "";
    let capturedBody: unknown;

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input);
      capturedBody = JSON.parse(String(init?.body));
      return Response.json({ errcode: 0, errmsg: "ok" });
    }) as typeof fetch;

    const secret = "SECtest1";
    await sendGroupWebhook(
      "https://oapi.dingtalk.com/robot/send?access_token=tok123",
      secret,
      "**Build Alert**\nTime: <t:1700000000:f>",
    );

    const parsedUrl = new URL(capturedUrl);
    expect(`${parsedUrl.origin}${parsedUrl.pathname}`).toBe("https://oapi.dingtalk.com/robot/send");
    expect(parsedUrl.searchParams.get("access_token")).toBe("tok123");
    expect(parsedUrl.searchParams.get("timestamp")).toBe("1700000000000");

    const expectedRawBase64 = "k+hlUJDe0NLnhx/P72ygXWD7U8Ait3TbR1i18gIg4Ww=";
    expect(parsedUrl.searchParams.get("sign")).toBe(expectedRawBase64);
    expect(capturedUrl).toContain(`sign=${encodeURIComponent(expectedRawBase64)}`);

    expect(capturedBody).toEqual({
      msgtype: "markdown",
      markdown: {
        title: "Build Alert",
        text: "**Build Alert**\nTime: 2023-11-15 06:13 (UTC+8)",
      },
    });
  });

  it("throws DingTalkApiError when DingTalk returns non-zero errcode on HTTP 200", async () => {
    globalThis.fetch = (async () =>
      Response.json({ errcode: 310000, errmsg: "sign not match" })) as typeof fetch;

    await expect(
      sendGroupWebhook("https://oapi.dingtalk.com/robot/send?access_token=tok", "SEC123", "Hello"),
    ).rejects.toMatchObject({
      name: "DingTalkApiError",
      errcode: 310000,
      errmsg: "sign not match",
      status: 200,
    });
  });

  it("strips URL #fragment before appending timestamp and sign query params", async () => {
    vi.spyOn(Date, "now").mockReturnValue(1700000000000);
    const capturedUrls: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      capturedUrls.push(String(input));
      return Response.json({ errcode: 0, errmsg: "ok" });
    }) as typeof fetch;

    await sendGroupWebhook(
      "https://oapi.dingtalk.com/robot/send?access_token=abc#section1",
      "SECtest1",
      "Hello",
    );
    await sendGroupWebhook("https://oapi.dingtalk.com/robot/send#fragOnly", "SECtest1", "Hello");

    expect(capturedUrls).toHaveLength(2);
    for (const raw of capturedUrls) {
      expect(raw).not.toContain("#");
      const parsed = new URL(raw);
      expect(parsed.hash).toBe("");
      expect(parsed.searchParams.get("timestamp")).toBe("1700000000000");
      expect(parsed.searchParams.get("sign")).toBe("k+hlUJDe0NLnhx/P72ygXWD7U8Ait3TbR1i18gIg4Ww=");
    }
    expect(new URL(capturedUrls[0]).searchParams.get("access_token")).toBe("abc");
  });
});

describe("fakeDingTalk", () => {
  it("accepts sendGroupWebhook with #fragment URL and registered secret, and clears secrets", async () => {
    registerFakeDingTalkWebhookSecret("tok-frag", "SECfrag1");
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) =>
      fakeDingTalk(new Request(input, init))) as typeof fetch;

    await sendGroupWebhook(
      "https://oapi.dingtalk.com/robot/send?access_token=tok-frag#section1",
      "SECfrag1",
      "Hello fragment",
    );

    const sent = getSentDingTalkMessages();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      kind: "webhook",
      accessToken: "tok-frag",
      title: "Hello fragment",
      text: "Hello fragment",
    });

    // Wrong secret fails while registered, then succeeds once clearSentDingTalkMessages resets secrets.
    await expect(
      sendGroupWebhook(
        "https://oapi.dingtalk.com/robot/send?access_token=tok-frag",
        "SECwrong",
        "Should fail",
      ),
    ).rejects.toMatchObject({
      name: "DingTalkApiError",
      errcode: 310000,
      errmsg: "sign not match",
    });

    clearSentDingTalkMessages();
    await sendGroupWebhook(
      "https://oapi.dingtalk.com/robot/send?access_token=tok-frag",
      "SECwrong",
      "Allowed when no secret registered",
    );
    expect(getSentDingTalkMessages()).toHaveLength(1);
  });

  it("rejects stale, seconds-precision, non-numeric, and far-future timestamps on /robot/send", async () => {
    const now = 1700000000000;
    vi.spyOn(Date, "now").mockReturnValue(now);
    const cases = [
      "1000",
      String(Math.floor(now / 1000)),
      String(now - 3_600_001),
      String(now + 3_600_001),
      "not-a-number",
      "",
    ];

    for (const ts of cases) {
      const sign = await signWebhook("SECtest1", /^\d+$/.test(ts) ? Number(ts) : now);
      const res = await fakeDingTalk(
        new Request(
          `https://oapi.dingtalk.com/robot/send?access_token=tok-ts&timestamp=${ts}&sign=${sign}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              msgtype: "markdown",
              markdown: { title: "Hi", text: "Hi" },
            }),
          },
        ),
      );
      expect(await res.json()).toEqual({ errcode: 310000, errmsg: "timestamp invalid" });
    }
    expect(getSentDingTalkMessages()).toHaveLength(0);
  });

  it("rejects tampered, wrong-length, and secret-mismatched signatures on /robot/send", async () => {
    const now = Date.now();
    registerFakeDingTalkWebhookSecret("tok-sig", "SECexpected");
    const wrongSecretSign = await signWebhook("SECother", now);

    const invalidSigns = [
      "tampered_not_hmac",
      encodeURIComponent(btoa("short")),
      "",
      wrongSecretSign,
    ];

    for (const sign of invalidSigns) {
      const res = await fakeDingTalk(
        new Request(
          `https://oapi.dingtalk.com/robot/send?access_token=tok-sig&timestamp=${now}&sign=${sign}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              msgtype: "markdown",
              markdown: { title: "Hi", text: "Hi" },
            }),
          },
        ),
      );
      expect(await res.json()).toEqual({ errcode: 310000, errmsg: "sign not match" });
    }
    expect(getSentDingTalkMessages()).toHaveLength(0);
  });

  it("returns HTTP 400 invalidParameter when batchSend receives malformed msgParam JSON", async () => {
    for (const badParam of ["{not-json", "null", "[]", '"just-a-string"']) {
      const res = await fakeDingTalk(
        new Request("https://api.dingtalk.com/v1.0/robot/oToMessages/batchSend", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-acs-dingtalk-access-token": "dt-app:client-1",
          },
          body: JSON.stringify({
            robotCode: "robot-1",
            userIds: ["staff-1"],
            msgKey: "sampleMarkdown",
            msgParam: badParam,
          }),
        }),
      );
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        code: "invalidParameter",
        message: "Invalid msgParam JSON",
      });
    }
    expect(getSentDingTalkMessages()).toHaveLength(0);
  });
});
