// SPDX-License-Identifier: AGPL-3.0-only
import {
  DingTalkApiError,
  type DingTalkOrgUser,
  type DingTalkUser,
  getOrgUserByUnionId,
} from "@g3/dingtalk";
import { and, eq } from "drizzle-orm";
import { createDb } from "../db";
import { coreUserIdentities, coreUsers } from "../db/schema";
import type { AppEnv } from "../types";
import { dingTalkConfig, dingtalkForTeam, getDingTalkAppToken } from "./dingtalk-install";
import { isPlaceholderEmail } from "./email-sign-in";
import { newId } from "./id";
import { createSession } from "./session";

// Signing in with DingTalk (OAuth, routes/auth/dingtalk.ts), the DingTalk counterpart of
// discord-sign-in.ts: an existing member is signed in after verifying they are still an internal
// member (`contact_type === 0`) of the team's DingTalk org; someone new signs up, as the team's
// first admin if the team has no members yet (the founder) or waiting for an admin's approval
// otherwise. Missing emails use deterministic placeholder `dingtalk+<unionId>@dingtalk.invalid`.

type Env = AppEnv["Bindings"];

export type DingTalkSignIn =
  | { result: "signed_in"; userId: string; sessionId: string; firstAdmin: boolean }
  /** `nameUserId`: they still have to enter their name (lib/signup-name.ts). */
  | { result: "pending"; nameUserId: string | null }
  | { result: "failed"; message: string };

export type OrgUserCheck = { ok: true; orgUser: DingTalkOrgUser } | { ok: false; message: string };

/**
 * Verifies that `unionId` belongs to an internal (`contactType === 0`) member of the team's
 * DingTalk organization using the app access token and `topapi/user/getbyunionid`.
 */
export async function verifyDingTalkOrgUser(
  env: Env,
  teamId: string,
  unionId: string,
): Promise<OrgUserCheck> {
  const config = dingTalkConfig(env);
  const teamDingTalk = await dingtalkForTeam(env, teamId);
  if (!config || !teamDingTalk) {
    return {
      ok: false,
      message:
        "No account found with this DingTalk account. Your team doesn't use DingTalk, so sign in another way.",
    };
  }
  let orgUser: DingTalkOrgUser | null;
  try {
    const appToken = await getDingTalkAppToken(env, teamId);
    orgUser = await getOrgUserByUnionId(config, appToken, unionId);
  } catch (err) {
    if (err instanceof DingTalkApiError) {
      console.error("[dingtalk] getbyunionid failed", err.errcode, err.errmsg);
    } else {
      console.error("[dingtalk] getbyunionid failed", err);
    }
    return {
      ok: false,
      message: "Could not verify your DingTalk organization membership. Please try again.",
    };
  }
  if (!orgUser || orgUser.contactType !== 0) {
    return {
      ok: false,
      message: "Only internal members of your team's DingTalk organization can sign in.",
    };
  }
  return { ok: true, orgUser };
}

/** Resolves a DingTalk user's usable real email (ignoring empty or `.invalid` values). */
export function usableDingTalkEmail(email: string | undefined): string | null {
  const trimmed = email?.trim().toLowerCase();
  if (!trimmed || isPlaceholderEmail(trimmed)) return null;
  return trimmed;
}

export async function signInWithDingTalk(
  env: Env,
  teamId: string,
  person: DingTalkUser,
): Promise<DingTalkSignIn> {
  const db = createDb(env.DB);
  const identity = await db
    .select({
      id: coreUserIdentities.id,
      userId: coreUserIdentities.userId,
      providerEmail: coreUserIdentities.providerEmail,
      providerOrgUserId: coreUserIdentities.providerOrgUserId,
    })
    .from(coreUserIdentities)
    .where(
      and(
        eq(coreUserIdentities.provider, "dingtalk"),
        eq(coreUserIdentities.providerId, person.unionId),
      ),
    )
    .get();

  const usableEmail = usableDingTalkEmail(person.email);

  if (identity) {
    const user = await db
      .select({
        id: coreUsers.id,
        teamId: coreUsers.teamId,
        status: coreUsers.status,
        needsName: coreUsers.needsName,
      })
      .from(coreUsers)
      .where(eq(coreUsers.id, identity.userId))
      .get();
    if (user && user.teamId !== teamId) {
      return {
        result: "failed",
        message: "This account belongs to another team. Sign in on your own team's page.",
      };
    }
    if (!user || (user.status !== "active" && user.status !== "pending")) {
      return { result: "failed", message: "Your account is not active." };
    }
    const verified = await verifyDingTalkOrgUser(env, teamId, person.unionId);
    if (!verified.ok) {
      return { result: "failed", message: verified.message };
    }
    const nextProviderEmail = usableEmail ?? person.nick;
    if (
      identity.providerOrgUserId !== verified.orgUser.userId ||
      identity.providerEmail !== nextProviderEmail
    ) {
      await db
        .update(coreUserIdentities)
        .set({
          providerOrgUserId: verified.orgUser.userId,
          providerEmail: nextProviderEmail,
          updatedAt: Math.floor(Date.now() / 1000),
        })
        .where(eq(coreUserIdentities.id, identity.id));
    }
    if (user.status === "pending") {
      return { result: "pending", nameUserId: user.needsName === 1 ? user.id : null };
    }
    return {
      result: "signed_in",
      userId: user.id,
      sessionId: await createSession(user.id, env),
      firstAdmin: false,
    };
  }

  // Someone new: only internal members of the team's DingTalk organization sign up.
  const verified = await verifyDingTalkOrgUser(env, teamId, person.unionId);
  if (!verified.ok) {
    return { result: "failed", message: verified.message };
  }

  if (usableEmail) {
    const existing = await db
      .select({ id: coreUsers.id })
      .from(coreUsers)
      .where(eq(coreUsers.email, usableEmail))
      .get();
    if (existing) {
      return {
        result: "failed",
        message:
          "An account with your email already exists. Sign in with your existing method and link DingTalk from your account page.",
      };
    }
  }

  const email = usableEmail ?? `dingtalk+${person.unionId}@dingtalk.invalid`;
  const providerEmail = usableEmail ?? person.nick;

  // The team's first member is its founder: active, as its admin. Everyone after waits.
  const firstMember = !(await db
    .select({ id: coreUsers.id })
    .from(coreUsers)
    .where(eq(coreUsers.teamId, teamId))
    .limit(1)
    .get());
  const now = Math.floor(Date.now() / 1000);
  const userId = newId();
  await db.batch([
    db.insert(coreUsers).values({
      id: userId,
      teamId,
      email,
      displayName: person.nick,
      username: person.nick,
      needsName: firstMember ? 0 : 1,
      status: firstMember ? "active" : "pending",
      isAdmin: firstMember ? 1 : 0,
      createdAt: now,
      updatedAt: now,
    }),
    db.insert(coreUserIdentities).values({
      id: newId(),
      userId,
      provider: "dingtalk",
      providerId: person.unionId,
      providerEmail,
      providerOrgUserId: verified.orgUser.userId,
      createdAt: now,
      updatedAt: now,
    }),
  ]);

  if (firstMember) {
    return {
      result: "signed_in",
      userId,
      sessionId: await createSession(userId, env),
      firstAdmin: true,
    };
  }
  return { result: "pending", nameUserId: userId };
}
