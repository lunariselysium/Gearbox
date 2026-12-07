// SPDX-License-Identifier: AGPL-3.0-only
import { resolveUserId } from "@g3/auth";
import { type DingTalkUser, authorizeUrl, exchangeUserCode } from "@g3/dingtalk";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { createDb } from "../../db";
import { coreUserIdentities, coreUsers } from "../../db/schema";
import { dingTalkConfig } from "../../lib/dingtalk-install";
import {
  signInWithDingTalk,
  usableDingTalkEmail,
  verifyDingTalkOrgUser,
} from "../../lib/dingtalk-sign-in";
import { finishSignIn } from "../../lib/handoff";
import { newId } from "../../lib/id";
import { type OAuthState, decodeState, encodeState } from "../../lib/oauth-state";
import { sanitizeRedirect } from "../../lib/redirect";
import { methodOff } from "../../lib/sign-in-methods";
import { nameToken } from "../../lib/signup-name";
import {
  providerRedirectUri,
  requestTeamId,
  teamFrontend,
  teamOfUser,
  teamUrl,
} from "../../lib/team";
import type { AppEnv } from "../../types";

// DingTalk OAuth: signing in, signing up with internal org verification (`contact_type === 0`),
// and linking a DingTalk account to an existing Gearbox account.

type Env = AppEnv["Bindings"];

async function saveState(env: Env, state: OAuthState): Promise<string> {
  const key = Array.from(crypto.getRandomValues(new Uint8Array(16)))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  await env.RATE_LIMIT.put(`oauth_state:${key}`, encodeState(state), { expirationTtl: 600 });
  return key;
}

export const dingtalkAuthRouter = new Hono<AppEnv>()
  // Sign-in initiation.
  .get("/dingtalk", async (c) => {
    const team = requestTeamId(c);
    const error = (msg: string) =>
      c.redirect(`${teamFrontend(c.env, team)}/login/error?error=${encodeURIComponent(msg)}`);
    const off = await methodOff(c.env, team, "dingtalk");
    if (off) return error(off);
    const config = dingTalkConfig(c.env);
    if (!config) return error("DingTalk sign-in isn't set up on this server.");
    const redirect = sanitizeRedirect(c.req.query("redirect"), team);
    const state = await saveState(c.env, { team, redirect, linkUserId: null });
    return c.redirect(
      authorizeUrl(config, {
        redirectUri: providerRedirectUri(c.env, "dingtalk", team),
        state,
      }),
    );
  })
  // Link initiation: a signed-in member adds DingTalk to their account.
  .get("/dingtalk/link", async (c) => {
    const userId = await resolveUserId(c.req.header("Cookie") ?? "", c.env);
    if (!userId) return c.redirect(`${c.env.FRONTEND_URL}/login`);
    const team = await teamOfUser(createDb(c.env.DB), userId);
    const error = (msg: string) =>
      c.redirect(`${teamFrontend(c.env, team)}/login/error?error=${encodeURIComponent(msg)}`);
    const off = await methodOff(c.env, team, "dingtalk");
    if (off) return error(off);
    const config = dingTalkConfig(c.env);
    if (!config) return error("DingTalk sign-in isn't set up on this server.");
    const state = await saveState(c.env, { team, redirect: null, linkUserId: userId });
    return c.redirect(
      authorizeUrl(config, {
        redirectUri: providerRedirectUri(c.env, "dingtalk", team),
        state,
      }),
    );
  })
  .get("/dingtalk/callback", async (c) => {
    // Until the state says which team this is, errors go to the site team's page.
    let frontend = c.env.FRONTEND_URL;
    const err = (msg: string) =>
      c.redirect(`${frontend}/login/error?error=${encodeURIComponent(msg)}`);

    const key = c.req.query("state");
    const stateValue = key ? await c.env.RATE_LIMIT.get(`oauth_state:${key}`) : null;
    if (key) await c.env.RATE_LIMIT.delete(`oauth_state:${key}`);
    if (!stateValue) return err("This sign-in link has expired. Please try again.");
    const st = decodeState(stateValue);
    frontend = teamFrontend(c.env, st.team);

    const code = c.req.query("authCode") ?? c.req.query("code");
    if (c.req.query("error") || !code) {
      return err("Sign-in was canceled or denied.");
    }

    const off = await methodOff(c.env, st.team, "dingtalk");
    if (off) return err(off);

    const config = dingTalkConfig(c.env);
    if (!config) return err("DingTalk sign-in isn't set up on this server.");

    let person: DingTalkUser;
    try {
      person = await exchangeUserCode(config, code);
    } catch (error) {
      console.error("[dingtalk] user code exchange failed", error);
      return err("Failed to complete sign-in with DingTalk. Please try again.");
    }

    // --- Link ---
    if (st.linkUserId) {
      const linked = await linkIdentity(c.env, st.team, st.linkUserId, person);
      if (linked !== "ok") return err(linked);
      return c.redirect(`${teamUrl(c.env, st.team, "portal")}/account`);
    }

    // --- Sign-in (or sign-up) ---
    const signIn = await signInWithDingTalk(c.env, st.team, person);
    if (signIn.result === "failed") return err(signIn.message);
    if (signIn.result === "pending") {
      const token = signIn.nameUserId && (await nameToken(c.env, signIn.nameUserId));
      return c.redirect(
        token ? `${frontend}/signup/name?token=${token}` : `${frontend}/signup/pending`,
      );
    }
    const redirect = st.redirect?.startsWith("/") ? `${frontend}${st.redirect}` : st.redirect;
    return finishSignIn(
      c,
      st.team,
      signIn.sessionId,
      redirect ?? `${teamUrl(c.env, st.team, "portal")}/`,
    );
  });

/** Adds a DingTalk account to an active member's sign-ins after verifying org membership. */
async function linkIdentity(
  env: Env,
  teamId: string,
  userId: string,
  person: DingTalkUser,
): Promise<"ok" | string> {
  const db = createDb(env.DB);
  const user = await db
    .select({ teamId: coreUsers.teamId, status: coreUsers.status })
    .from(coreUsers)
    .where(eq(coreUsers.id, userId))
    .get();
  if (!user || user.status !== "active" || user.teamId !== teamId) {
    return "Your account is not active.";
  }
  const verified = await verifyDingTalkOrgUser(env, teamId, person.unionId);
  if (!verified.ok) return verified.message;

  const providerEmail = usableDingTalkEmail(person.email) ?? person.nick;
  const now = Math.floor(Date.now() / 1000);

  const existing = await db
    .select({ id: coreUserIdentities.id, userId: coreUserIdentities.userId })
    .from(coreUserIdentities)
    .where(
      and(
        eq(coreUserIdentities.provider, "dingtalk"),
        eq(coreUserIdentities.providerId, person.unionId),
      ),
    )
    .get();
  if (existing) {
    if (existing.userId !== userId) {
      return "This DingTalk account is already linked to a different account.";
    }
    await db
      .update(coreUserIdentities)
      .set({
        providerOrgUserId: verified.orgUser.userId,
        providerEmail,
        updatedAt: now,
      })
      .where(eq(coreUserIdentities.id, existing.id));
    return "ok";
  }

  const mine = await db
    .select({ id: coreUserIdentities.id })
    .from(coreUserIdentities)
    .where(and(eq(coreUserIdentities.userId, userId), eq(coreUserIdentities.provider, "dingtalk")))
    .get();
  if (mine) return "Your account already has a different DingTalk account linked.";

  await db.insert(coreUserIdentities).values({
    id: newId(),
    userId,
    provider: "dingtalk",
    providerId: person.unionId,
    providerEmail,
    providerOrgUserId: verified.orgUser.userId,
    createdAt: now,
    updatedAt: now,
  });
  return "ok";
}
