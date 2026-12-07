// SPDX-License-Identifier: AGPL-3.0-only
import { teamAppUrlVia } from "@g3/site-config";
import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDb } from "../src/db";
import { coreUserIdentities, coreUsers, dingtalkWebhooks } from "../src/db/schema";
import {
  dingtalkForTeam,
  getDingTalkAppToken,
  saveDingTalkInstallation,
} from "../src/lib/dingtalk-install";
import { verifyDingTalkOrgUser } from "../src/lib/dingtalk-sign-in";
import { saveDiscordInstallation } from "../src/lib/discord-install";
import { sendEmail } from "../src/lib/email";
import { newId } from "../src/lib/id";
import { saveInstallation, slackForTeam } from "../src/lib/slack-install";
import { siteTeamId } from "../src/lib/team";
import {
  activateKiosk,
  allowEmailSignIn,
  cookieFrom,
  createTeam,
  createUser,
  g3id,
  sessionCookie,
  testEnv,
} from "./helpers";

const portal = (team: string) => teamAppUrlVia(undefined, team, "portal");

type SentMessage =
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

async function getSent(): Promise<SentMessage[]> {
  return (await (await fetch("https://api.dingtalk.com/__sent")).json()) as SentMessage[];
}

async function registerWebhookSecret(accessToken: string, secret: string) {
  const res = await fetch("https://api.dingtalk.com/__webhook_secret", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ accessToken, secret }),
  });
  expect(res.status).toBe(200);
}

async function teamWithDingTalk(corpId = `corp-${crypto.randomUUID().slice(0, 8)}`) {
  const team = await createTeam();
  expect(
    await saveDingTalkInstallation(testEnv, {
      teamId: team,
      corpId,
      orgName: "Test Org",
      installedBy: null,
    }),
  ).toBe("saved");
  return { team, corpId };
}

async function memberWithDingTalk(
  teamId: string,
  opts: {
    isAdmin?: boolean;
    unionId?: string;
    orgUserId?: string | null;
    status?: "active" | "pending";
  } = {},
) {
  const unionId = opts.unionId ?? `u-${crypto.randomUUID().slice(0, 8)}`;
  const orgUserId = opts.orgUserId === undefined ? `staff-${unionId}` : opts.orgUserId;
  const userId = await createUser({
    teamId,
    isAdmin: opts.isAdmin,
    status: opts.status,
    email: `dingtalk+${unionId}@dingtalk.invalid`,
  });
  const now = Math.floor(Date.now() / 1000);
  await createDb(testEnv.DB)
    .insert(coreUserIdentities)
    .values({
      id: newId(),
      userId,
      provider: "dingtalk",
      providerId: unionId,
      providerEmail: `Member ${unionId}`,
      providerOrgUserId: orgUserId,
      createdAt: now,
      updatedAt: now,
    });
  return { userId, unionId, orgUserId };
}

async function startAt(path: string, init: Parameters<typeof g3id>[1] = {}) {
  const res = await g3id(path, { ...init, redirect: "manual" });
  const to = new URL(res.headers.get("Location") as string);
  return { to, state: to.searchParams.get("state") };
}

const callback = (state: string | null, code: string, param: "authCode" | "code" = "authCode") =>
  g3id(`/auth/dingtalk/callback?${param}=${encodeURIComponent(code)}&state=${state ?? ""}`, {
    redirect: "manual",
  });

beforeEach(async () => {
  await fetch("https://api.dingtalk.com/__sent", { method: "DELETE" });
  vi.restoreAllMocks();
});

describe("DingTalk admin connection & 3-way mutual exclusion", () => {
  it("requires a non-kiosk admin and connects/disconnects via /admin/dingtalk", async () => {
    const team = await createTeam();
    const memberCookie = await sessionCookie(await createUser({ teamId: team }));
    expect((await g3id("/admin/dingtalk", { cookie: memberCookie })).status).toBe(403);
    expect((await g3id("/admin/dingtalk", { method: "POST", cookie: memberCookie })).status).toBe(
      403,
    );

    const adminId = await createUser({ teamId: team, isAdmin: true });
    const adminCookie = await sessionCookie(adminId);
    const kioskToken = await activateKiosk(adminCookie);
    expect(
      (
        await g3id("/admin/dingtalk", {
          method: "POST",
          cookie: adminCookie,
          kioskToken,
        })
      ).status,
    ).toBe(200); // wait: kioskToken header alone doesn't make sessionType 'pin' — test actual PIN session:
    // Remove installation from above, then test with real PIN session.
    await g3id("/admin/dingtalk", { method: "DELETE", cookie: adminCookie });

    const pinSessionId = newId();
    await testEnv.SESSIONS.put(`session:${pinSessionId}`, adminId);
    await testEnv.SESSIONS.put(
      `session:${pinSessionId}:meta`,
      JSON.stringify({ sessionType: "pin" }),
    );
    const pinRes = await g3id("/admin/dingtalk", {
      method: "POST",
      cookie: `g3_session=${pinSessionId}`,
      body: { orgName: "Blocked Kiosk" },
    });
    expect(pinRes.status).toBe(403);

    // Clean state check.
    expect(await (await g3id("/admin/dingtalk", { cookie: adminCookie })).json()).toEqual({
      connected: false,
      corpId: null,
      orgName: null,
      canConnect: true,
    });

    // Connect DingTalk (using a team with unique corpId via direct POST after clearing any prior corp).
    const connect = await g3id("/admin/dingtalk", {
      method: "POST",
      cookie: adminCookie,
      body: { orgName: "Team Robotics" },
    });
    expect(connect.status).toBe(200);
    expect(await connect.json()).toEqual({
      connected: true,
      corpId: "test-dingtalk-corp",
      orgName: "Team Robotics",
    });

    // Another team cannot connect the same corpId (409).
    const otherTeam = await createTeam();
    const otherAdmin = await sessionCookie(await createUser({ teamId: otherTeam, isAdmin: true }));
    const dup = await g3id("/admin/dingtalk", {
      method: "POST",
      cookie: otherAdmin,
      body: { orgName: "Duplicate Org" },
    });
    expect(dup.status).toBe(409);

    // Disconnect clears installation and KV token cache.
    await testEnv.SESSIONS.put(`dingtalk:app_token:${team}`, "cached-tok");
    const del = await g3id("/admin/dingtalk", { method: "DELETE", cookie: adminCookie });
    expect(del.status).toBe(200);
    expect(await dingtalkForTeam(testEnv, team)).toBeNull();
    expect(await testEnv.SESSIONS.get(`dingtalk:app_token:${team}`)).toBeNull();
  });

  it("enforces 3-way mutual exclusion with Slack and Discord and suppresses site Slack fallback", async () => {
    const teamSlack = await createTeam();
    await saveInstallation(testEnv, {
      teamId: teamSlack,
      workspaceId: `T${crypto.randomUUID().slice(0, 8)}`,
      workspaceName: "Slack WS",
      botUserId: null,
      botToken: "xoxb-1",
      installedBy: null,
    });
    const adminSlack = await sessionCookie(await createUser({ teamId: teamSlack, isAdmin: true }));
    const vsSlack = await g3id("/admin/dingtalk", { method: "POST", cookie: adminSlack });
    expect(vsSlack.status).toBe(409);
    expect(((await vsSlack.json()) as { error: string }).error).toContain("Disconnect Slack");

    const teamDiscord = await createTeam();
    await saveDiscordInstallation(testEnv, {
      teamId: teamDiscord,
      guildId: `g-${crypto.randomUUID().slice(0, 8)}`,
      guildName: "Discord Guild",
      installedBy: null,
    });
    const adminDiscord = await sessionCookie(
      await createUser({ teamId: teamDiscord, isAdmin: true }),
    );
    const vsDiscord = await g3id("/admin/dingtalk", { method: "POST", cookie: adminDiscord });
    expect(vsDiscord.status).toBe(409);
    expect(((await vsDiscord.json()) as { error: string }).error).toContain("Disconnect Discord");

    // When DingTalk is connected, Slack, Discord, and discord-founder are blocked.
    const { team: teamDt } = await teamWithDingTalk();
    expect(
      await saveInstallation(testEnv, {
        teamId: teamDt,
        workspaceId: `T${crypto.randomUUID().slice(0, 8)}`,
        workspaceName: null,
        botUserId: null,
        botToken: "xoxb-2",
        installedBy: null,
      }),
    ).toBe("dingtalk");
    expect(
      await saveDiscordInstallation(testEnv, {
        teamId: teamDt,
        guildId: `g-${crypto.randomUUID().slice(0, 8)}`,
        guildName: null,
        installedBy: null,
      }),
    ).toBe("dingtalk");
    const founderRes = await g3id(`/internal/teams/${teamDt}/discord-founder`, {
      method: "POST",
      body: {
        guild: { id: "g-founder", name: "Guild" },
        user: { id: "d-1", displayName: "Founder", email: "f@discord.test" },
      },
    });
    expect(founderRes.status).toBe(409);

    // Site team's SLACK_BOT_TOKEN fallback is suppressed when DingTalk is installed on siteTeamId.
    expect((await slackForTeam(testEnv, siteTeamId))?.fromSettings).toBe(true);
    await saveDingTalkInstallation(testEnv, {
      teamId: siteTeamId,
      corpId: `corp-site-${crypto.randomUUID().slice(0, 6)}`,
      orgName: "Site Org",
      installedBy: null,
    });
    try {
      expect(await slackForTeam(testEnv, siteTeamId)).toBeNull();
    } finally {
      await testEnv.DB.prepare("DELETE FROM dingtalk_installations WHERE team_id = ?")
        .bind(siteTeamId)
        .run();
    }
  });
});

describe("DingTalk OAuth, org verification, placeholder emails & sign-in methods", () => {
  const signIn = async (team: string, code: string, param: "authCode" | "code" = "authCode") => {
    const { state } = await startAt("/auth/dingtalk", { headers: { "X-Team-Id": team } });
    return callback(state, code, param);
  };

  it("exposes dingtalk as active chat in /team/sign-in, /team/chat, and prevents admin lockout", async () => {
    const { team } = await teamWithDingTalk();
    const admin = await memberWithDingTalk(team, { isAdmin: true });
    const adminCookie = await sessionCookie(admin.userId);

    const methods = (await (
      await g3id("/team/sign-in", { headers: { "X-Team-Id": team } })
    ).json()) as Record<string, boolean>;
    expect(methods).toMatchObject({ dingtalk: true, slack: false, discord: false });

    expect(await (await g3id("/team/chat", { headers: { "X-Team-Id": team } })).json()).toEqual({
      provider: "dingtalk",
    });

    // Admin with only DingTalk linked can turn off all optional methods without locking themselves out.
    const save = await g3id("/admin/team/sign-in", {
      method: "PUT",
      cookie: adminCookie,
      body: { google: false, github: false, steam: false, pin: false },
    });
    expect(save.status).toBe(200);
    expect(((await save.json()) as { onlyWith: unknown }).onlyWith).toEqual({
      google: 0,
      github: 0,
      steam: 0,
      pin: 0,
      email: 0,
    });

    // A Slack team cannot start DingTalk OAuth.
    const slackTeam = await createTeam();
    const off = await g3id("/auth/dingtalk", {
      headers: { "X-Team-Id": slackTeam },
      redirect: "manual",
    });
    expect(off.headers.get("Location")).toContain("/login/error");
  });

  it("creates founder as active admin, signs in returning users (authCode & code), and refreshes providerOrgUserId", async () => {
    const { team } = await teamWithDingTalk();
    const { to, state } = await startAt("/auth/dingtalk", { headers: { "X-Team-Id": team } });
    expect(to.origin + to.pathname).toBe("https://login.dingtalk.com/oauth2/auth");
    expect(to.searchParams.get("scope")).toBe("openid");

    const founderRes = await callback(state, "dt:founder1", "authCode");
    expect(founderRes.headers.get("Location")).toBe(`${portal(team)}/`);
    expect(cookieFrom(founderRes)).not.toBeNull();

    // Single-use state cannot be replayed.
    const replay = await callback(state, "dt:founder1");
    expect(replay.headers.get("Location")).toContain("error=");

    const db = createDb(testEnv.DB);
    const founder = await db
      .select({
        id: coreUsers.id,
        email: coreUsers.email,
        isAdmin: coreUsers.isAdmin,
        status: coreUsers.status,
        needsName: coreUsers.needsName,
      })
      .from(coreUsers)
      .where(eq(coreUsers.email, "dingtalk+founder1@dingtalk.invalid"))
      .get();
    expect(founder).toMatchObject({
      email: "dingtalk+founder1@dingtalk.invalid",
      isAdmin: 1,
      status: "active",
      needsName: 0,
    });

    // Simulate stale cached org userId, then sign in with `code` param and verify refresh.
    await db
      .update(coreUserIdentities)
      .set({ providerOrgUserId: "stale-staff-id" })
      .where(eq(coreUserIdentities.userId, founder?.id ?? ""));

    const again = await signIn(team, "dt:founder1", "code");
    expect(again.headers.get("Location")).toBe(`${portal(team)}/`);
    expect(cookieFrom(again)).not.toBeNull();

    const refreshed = await db
      .select({ providerOrgUserId: coreUserIdentities.providerOrgUserId })
      .from(coreUserIdentities)
      .where(eq(coreUserIdentities.userId, founder?.id ?? ""))
      .get();
    expect(refreshed?.providerOrgUserId).toBe("staff-founder1");
  });

  it("signs up pending members with .invalid placeholder email or real email and sends DingTalk admin DM after naming", async () => {
    const { team } = await teamWithDingTalk();
    const admin = await memberWithDingTalk(team, { isAdmin: true });

    // 1. Missing email -> placeholder dingtalk+<unionId>@dingtalk.invalid
    const res = await signIn(team, "dt:newcomer1");
    const loc = new URL(res.headers.get("Location") ?? "");
    expect(loc.pathname).toBe("/id/signup/name");
    expect(cookieFrom(res)).toBeNull();

    const db = createDb(testEnv.DB);
    const user = await db
      .select({
        id: coreUsers.id,
        email: coreUsers.email,
        status: coreUsers.status,
        needsName: coreUsers.needsName,
      })
      .from(coreUsers)
      .where(eq(coreUsers.email, "dingtalk+newcomer1@dingtalk.invalid"))
      .get();
    expect(user).toMatchObject({
      email: "dingtalk+newcomer1@dingtalk.invalid",
      status: "pending",
      needsName: 1,
    });

    const identity = await db
      .select({
        providerEmail: coreUserIdentities.providerEmail,
        providerOrgUserId: coreUserIdentities.providerOrgUserId,
      })
      .from(coreUserIdentities)
      .where(eq(coreUserIdentities.userId, user?.id ?? ""))
      .get();
    expect(identity).toEqual({
      providerEmail: "Member newcomer1",
      providerOrgUserId: "staff-newcomer1",
    });

    // Re-signing in before entering name returns to /signup/name.
    const beforeName = new URL((await signIn(team, "dt:newcomer1")).headers.get("Location") ?? "");
    expect(beforeName.pathname).toBe("/id/signup/name");

    const token = beforeName.searchParams.get("token") ?? "";
    const step = await g3id(`/auth/signup/name?token=${token}`, {
      headers: { "X-Team-Id": team },
    });
    expect(await step.json()).toEqual({ username: "Member newcomer1" });

    // No DM until name is saved.
    expect(await getSent()).toHaveLength(0);

    const saved = await g3id("/auth/signup/name", {
      method: "POST",
      headers: { "X-Team-Id": team },
      body: { token, name: "Linus Torvalds" },
    });
    expect(saved.status).toBe(200);

    const sent = await getSent();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      kind: "dm",
      userIds: [admin.orgUserId],
      msgKey: "sampleMarkdown",
    });
    expect(sent[0].text).toContain("Linus Torvalds");
    expect(sent[0].text).toContain("Member newcomer1 on DingTalk");
    expect(sent[0].text).not.toContain(".invalid");

    // Re-signing in after naming goes to /signup/pending.
    expect((await signIn(team, "dt:newcomer1")).headers.get("Location")).toMatch(
      /\/signup\/pending$/,
    );

    // Approving sends DingTalk DM mentioning DingTalk (not Discord).
    const adminCookie = await sessionCookie(admin.userId);
    const approve = await g3id(`/admin/users/${user?.id}/approve`, {
      method: "POST",
      cookie: adminCookie,
    });
    expect(approve.status).toBe(200);
    const afterApprove = await getSent();
    expect(afterApprove.at(-1)).toMatchObject({
      kind: "dm",
      userIds: ["staff-newcomer1"],
    });
    expect(afterApprove.at(-1)?.text).toContain("sign in with DingTalk");

    // 2. Real email returned -> stores lowercase real email.
    const realRes = await signIn(team, "dt:mail-realuser1");
    expect(new URL(realRes.headers.get("Location") ?? "").pathname).toBe("/id/signup/name");
    const realUser = await db
      .select({ email: coreUsers.email })
      .from(coreUsers)
      .where(eq(coreUsers.email, "realuser1@dingtalk.test"))
      .get();
    expect(realUser).toEqual({ email: "realuser1@dingtalk.test" });
  });

  it("rejects external contacts (contact_type !== 0), missing users (60121), IP-blocked (60020), cross-team, and colliding email", async () => {
    const { team } = await teamWithDingTalk();
    await createUser({ teamId: team, isAdmin: true });

    const ext = await signIn(team, "dt:ext-outsider1");
    expect(decodeURIComponent(ext.headers.get("Location") ?? "")).toContain("internal members");

    const missing = await signIn(team, "dt:missing-gone1");
    expect(decodeURIComponent(missing.headers.get("Location") ?? "")).toContain("internal members");

    const ipBlocked = await signIn(team, "dt:ipblocked-u1");
    expect(decodeURIComponent(ipBlocked.headers.get("Location") ?? "")).toContain(
      "Could not verify your DingTalk organization membership",
    );

    // Cross-team sign-in is refused.
    const { unionId } = await memberWithDingTalk(team);
    const { team: otherTeam } = await teamWithDingTalk();
    const cross = await signIn(otherTeam, `dt:${unionId}`);
    expect(decodeURIComponent(cross.headers.get("Location") ?? "")).toContain("another team");

    // Colliding real email is refused.
    await createUser({ teamId: team, email: "collide@dingtalk.test" });
    const collide = await signIn(team, "dt:mail-collide");
    expect(decodeURIComponent(collide.headers.get("Location") ?? "")).toContain("already exists");
  });

  it("supports DINGTALK_API_PROXY_URL and X-DingTalk-Proxy-Secret", async () => {
    const { team } = await teamWithDingTalk();
    const okProxyEnv = {
      ...testEnv,
      DINGTALK_API_PROXY_URL: "https://proxy.dingtalk.test",
      DINGTALK_API_PROXY_SECRET: "test-proxy-secret",
    };
    const ok = await verifyDingTalkOrgUser(okProxyEnv, team, "proxied-user");
    expect(ok).toEqual({ ok: true, orgUser: { userId: "staff-proxied-user", contactType: 0 } });

    const badProxyEnv = {
      ...testEnv,
      DINGTALK_API_PROXY_URL: "https://proxy.dingtalk.test",
      DINGTALK_API_PROXY_SECRET: "wrong-secret",
    };
    const fail = await verifyDingTalkOrgUser(badProxyEnv, team, "proxied-user");
    expect(fail.ok).toBe(false);
  });

  it("blocks .invalid placeholder emails from email/password login, add-password, reset, signup, and sendEmail", async () => {
    const { team } = await teamWithDingTalk();
    const { userId, unionId } = await memberWithDingTalk(team, { isAdmin: true });
    await allowEmailSignIn(team);
    await testEnv.DB.prepare("UPDATE team_sign_in_methods SET open_signup = 1 WHERE team_id = ?")
      .bind(team)
      .run();

    const placeholderEmail = `dingtalk+${unionId}@dingtalk.invalid`;
    const cookie = await sessionCookie(userId);
    const headers = { "X-Team-Id": team };

    expect(
      (
        await g3id("/auth/login/email", {
          method: "POST",
          headers,
          body: { email: placeholderEmail, password: "password123" },
        })
      ).status,
    ).toBe(401);

    expect(
      (
        await g3id("/auth/password", {
          method: "POST",
          cookie,
          body: { password: "password123" },
        })
      ).status,
    ).toBe(400);

    expect(
      (
        await g3id("/auth/password/verify", {
          method: "POST",
          cookie,
          body: { code: "123456" },
        })
      ).status,
    ).toBe(400);

    expect(
      (
        await g3id("/auth/password/forgot", {
          method: "POST",
          headers,
          body: { email: placeholderEmail, turnstile: "pass" },
        })
      ).status,
    ).toBe(400);

    expect(
      (
        await g3id("/auth/password/reset", {
          method: "POST",
          headers,
          body: { email: placeholderEmail, password: "password123", code: "123456" },
        })
      ).status,
    ).toBe(400);

    expect(
      (
        await g3id("/auth/signup/email", {
          method: "POST",
          headers,
          body: { email: placeholderEmail, password: "password123", turnstile: "pass" },
        })
      ).status,
    ).toBe(400);

    expect(
      (
        await g3id("/auth/signup/email/verify", {
          method: "POST",
          headers,
          body: { email: placeholderEmail, code: "123456" },
        })
      ).status,
    ).toBe(400);

    expect(
      await sendEmail(testEnv, {
        teamId: team,
        kind: "reset",
        to: placeholderEmail,
        subject: "Nope",
        text: "Nope",
        html: "<p>Nope</p>",
      }),
    ).toEqual({ ok: false, reason: "off" });
  });

  it("links DingTalk after verifying org membership and blocks unlinking", async () => {
    const { team } = await teamWithDingTalk();
    const userId = await createUser({ teamId: team, password: "password123" });
    const cookie = await sessionCookie(userId);

    // External contact cannot be linked.
    const { state: extState } = await startAt("/auth/dingtalk/link", { cookie });
    const extBack = await callback(extState, "dt:ext-extlink");
    expect(decodeURIComponent(extBack.headers.get("Location") ?? "")).toContain("internal members");

    // Valid internal member links cleanly.
    const { state } = await startAt("/auth/dingtalk/link", { cookie });
    const back = await callback(state, "dt:linkuser1");
    expect(back.headers.get("Location")).toBe(`${portal(team)}/account`);

    const identity = await createDb(testEnv.DB)
      .select({
        id: coreUserIdentities.id,
        providerOrgUserId: coreUserIdentities.providerOrgUserId,
      })
      .from(coreUserIdentities)
      .where(
        and(eq(coreUserIdentities.userId, userId), eq(coreUserIdentities.provider, "dingtalk")),
      )
      .get();
    expect(identity?.providerOrgUserId).toBe("staff-linkuser1");

    // Another user cannot claim the same DingTalk unionId.
    const otherId = await createUser({ teamId: team });
    const { state: otherState } = await startAt("/auth/dingtalk/link", {
      cookie: await sessionCookie(otherId),
    });
    const dupBack = await callback(otherState, "dt:linkuser1");
    expect(decodeURIComponent(dupBack.headers.get("Location") ?? "")).toContain("already linked");

    // Cannot unlink DingTalk even when another sign-in method (local password) is present.
    const unlink = await g3id(`/auth/identities/${identity?.id}`, {
      method: "DELETE",
      cookie,
    });
    expect(unlink.status).toBe(400);
    expect(await unlink.json()).toEqual({ error: "Cannot unlink DingTalk." });
  });
});

describe("DingTalk webhooks, /admin/chat/channels, KV token caching & batched DMs", () => {
  it("manages encrypted webhooks, tests HMAC signatures, exposes /admin/chat/channels, and isolates teams", async () => {
    const { team } = await teamWithDingTalk();
    const adminCookie = await sessionCookie(await createUser({ teamId: team, isAdmin: true }));
    const memberCookie = await sessionCookie(await createUser({ teamId: team }));

    // /admin/chat/channels requires admin; 404 no_chat when disconnected.
    expect((await g3id("/admin/chat/channels", { cookie: memberCookie })).status).toBe(403);
    const noChatTeam = await createTeam();
    const noChatAdmin = await sessionCookie(
      await createUser({ teamId: noChatTeam, isAdmin: true }),
    );
    const noChat = await g3id("/admin/chat/channels", { cookie: noChatAdmin });
    expect(noChat.status).toBe(404);
    expect(await noChat.json()).toMatchObject({ code: "no_chat" });

    // Rejects invalid webhook URL or signing secret.
    expect(
      (
        await g3id("/admin/dingtalk/webhooks", {
          method: "POST",
          cookie: adminCookie,
          body: {
            name: "Bad URL",
            webhookUrl: "https://evil.example/robot/send?access_token=abc",
            signingSecret: "SECvalid123",
          },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await g3id("/admin/dingtalk/webhooks", {
          method: "POST",
          cookie: adminCookie,
          body: {
            name: "Bad Secret",
            webhookUrl: "https://oapi.dingtalk.com/robot/send?access_token=abc",
            signingSecret: "not-sec",
          },
        })
      ).status,
    ).toBe(400);

    // Create valid webhook and verify secrets are encrypted in D1 and omitted from API responses.
    const rawUrl = "https://oapi.dingtalk.com/robot/send?access_token=wh-tok-123";
    const rawSecret = "SECtestWebhookSecret123";
    const created = await g3id("/admin/dingtalk/webhooks", {
      method: "POST",
      cookie: adminCookie,
      body: { name: "Build Alerts", webhookUrl: rawUrl, signingSecret: rawSecret },
    });
    expect(created.status).toBe(201);
    const webhook = (await created.json()) as { id: string; name: string };
    expect(webhook.name).toBe("Build Alerts");
    expect(JSON.stringify(webhook)).not.toContain("wh-tok-123");
    expect(JSON.stringify(webhook)).not.toContain(rawSecret);

    const dbRow = await createDb(testEnv.DB)
      .select()
      .from(dingtalkWebhooks)
      .where(eq(dingtalkWebhooks.id, webhook.id))
      .get();
    expect(dbRow?.webhookUrlEncrypted).toBeTruthy();
    expect(dbRow?.webhookUrlEncrypted).not.toContain("wh-tok-123");
    expect(dbRow?.signingSecretEncrypted).toBeTruthy();
    expect(dbRow?.signingSecretEncrypted).not.toContain(rawSecret);

    // List webhooks and /admin/chat/channels.
    const listRes = await g3id("/admin/dingtalk/webhooks", { cookie: adminCookie });
    expect(listRes.status).toBe(200);
    expect(((await listRes.json()) as { webhooks: unknown[] }).webhooks).toHaveLength(1);

    const channelsRes = await g3id("/admin/chat/channels", { cookie: adminCookie });
    expect(channelsRes.status).toBe(200);
    expect(await channelsRes.json()).toEqual({
      provider: "dingtalk",
      channels: [{ id: webhook.id, name: "Build Alerts", isPrivate: false, canPost: true }],
    });

    // Test webhook with matching registered HMAC secret -> 200.
    await registerWebhookSecret("wh-tok-123", rawSecret);
    const testOk = await g3id(`/admin/dingtalk/webhooks/${webhook.id}/test`, {
      method: "POST",
      cookie: adminCookie,
    });
    expect(testOk.status).toBe(200);
    const sent = await getSent();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      kind: "webhook",
      accessToken: "wh-tok-123",
    });

    // Test webhook when secret mismatches -> 502.
    await registerWebhookSecret("wh-tok-123", "SECwrongSecret999");
    const testBad = await g3id(`/admin/dingtalk/webhooks/${webhook.id}/test`, {
      method: "POST",
      cookie: adminCookie,
    });
    expect(testBad.status).toBe(502);

    // Cross-team admin gets 404 on test and delete.
    const otherAdmin = await sessionCookie(
      await createUser({ teamId: await createTeam(), isAdmin: true }),
    );
    expect(
      (
        await g3id(`/admin/dingtalk/webhooks/${webhook.id}/test`, {
          method: "POST",
          cookie: otherAdmin,
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await g3id(`/admin/dingtalk/webhooks/${webhook.id}`, {
          method: "DELETE",
          cookie: otherAdmin,
        })
      ).status,
    ).toBe(404);

    // Team message via /internal/teams/:id/chat/message formats <t:UNIX:f> in UTC+8.
    await registerWebhookSecret("wh-tok-123", rawSecret);
    const msgRes = await g3id(`/internal/teams/${team}/chat/message`, {
      method: "POST",
      body: { channel: webhook.id, text: "**Release** <t:1700000000:f>" },
    });
    expect(msgRes.status).toBe(200);
    const sentAfter = await getSent();
    expect(sentAfter.at(-1)).toMatchObject({
      kind: "webhook",
      accessToken: "wh-tok-123",
      title: "Release 2023-11-15 06:13 (UTC+8)",
      text: "**Release** 2023-11-15 06:13 (UTC+8)",
    });

    // Invalid channel format returns 400; missing/other-team channel returns 502 channel_not_found.
    expect(
      (
        await g3id(`/internal/teams/${team}/chat/message`, {
          method: "POST",
          body: { channel: "bad channel!", text: "Hi" },
        })
      ).status,
    ).toBe(400);
    const missingCh = await g3id(`/internal/teams/${team}/chat/message`, {
      method: "POST",
      body: { channel: "nonexistent_wh", text: "Hi" },
    });
    expect(missingCh.status).toBe(502);
    expect(await missingCh.json()).toEqual({ error: "channel_not_found" });

    // Owner admin can delete webhook.
    expect(
      (
        await g3id(`/admin/dingtalk/webhooks/${webhook.id}`, {
          method: "DELETE",
          cookie: adminCookie,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        (await (await g3id("/admin/dingtalk/webhooks", { cookie: adminCookie })).json()) as {
          webhooks: unknown[];
        }
      ).webhooks,
    ).toEqual([]);
  });

  it("caches DingTalk app accessToken in KV and batches 25 member DMs into 20 + 5 calls", async () => {
    const { team } = await teamWithDingTalk();

    // Verify KV token caching: first call populates KV, second call hits KV without refetching.
    const firstToken = await getDingTalkAppToken(testEnv, team);
    expect(firstToken).toBe("dt-app:test-dingtalk-client");
    expect(await testEnv.SESSIONS.get(`dingtalk:app_token:${team}`)).toBe(
      "dt-app:test-dingtalk-client",
    );

    // Overwrite KV with sentinel and confirm getDingTalkAppToken returns cached KV value.
    await testEnv.SESSIONS.put(`dingtalk:app_token:${team}`, "dt-app:kv-cached-sentinel");
    expect(await getDingTalkAppToken(testEnv, team)).toBe("dt-app:kv-cached-sentinel");

    // Reset KV so real token is cached during batchSend.
    await testEnv.SESSIONS.delete(`dingtalk:app_token:${team}`);

    // Seed 25 active members with DingTalk + providerOrgUserId, plus controls.
    const activeIds: string[] = [];
    for (let i = 0; i < 25; i++) {
      const m = await memberWithDingTalk(team, {
        unionId: `batch-u-${i}`,
        orgUserId: `staff-batch-${i}`,
      });
      activeIds.push(m.userId);
    }
    const pendingMember = await memberWithDingTalk(team, {
      unionId: "batch-pending",
      status: "pending",
    });
    const noOrgIdMember = await memberWithDingTalk(team, {
      unionId: "batch-noorg",
      orgUserId: null,
    });
    const otherTeamMember = await memberWithDingTalk(await createTeam(), {
      unionId: "batch-other",
    });

    // Check /internal/teams/:id/members hasChat flag.
    const membersRes = await g3id(`/internal/teams/${team}/members`);
    const membersList = (await membersRes.json()) as { id: string; hasChat: boolean }[];
    expect(membersList.find((m) => m.id === activeIds[0])?.hasChat).toBe(true);
    expect(membersList.find((m) => m.id === noOrgIdMember.userId)?.hasChat).toBe(false);

    const dmRes = await g3id(`/internal/teams/${team}/chat/dm-members`, {
      method: "POST",
      body: {
        userIds: [...activeIds, pendingMember.userId, noOrgIdMember.userId, otherTeamMember.userId],
        text: "Order approved at <t:1700000000:f>",
      },
    });
    expect(dmRes.status).toBe(200);
    expect(await dmRes.json()).toEqual({ ok: true, sent: 25, members: 25 });

    const sent = await getSent();
    expect(sent).toHaveLength(2);
    expect(sent[0]).toMatchObject({ kind: "dm", msgKey: "sampleMarkdown" });
    expect(sent[1]).toMatchObject({ kind: "dm", msgKey: "sampleMarkdown" });
    if (sent[0].kind === "dm" && sent[1].kind === "dm") {
      expect(sent[0].userIds).toHaveLength(20);
      expect(sent[1].userIds).toHaveLength(5);
      expect(sent[0].text).toContain("2023-11-15 06:13 (UTC+8)");
    }
    expect(await testEnv.SESSIONS.get(`dingtalk:app_token:${team}`)).toBe(
      "dt-app:test-dingtalk-client",
    );
  });
});
