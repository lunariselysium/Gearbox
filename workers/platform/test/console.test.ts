// SPDX-License-Identifier: AGPL-3.0-only
import { env } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { site, teamKey } from "@g3/site-config";
import { type TestUser, admin, asUser, kioskAdmin, student } from "@g3/testing/users";
import { beforeAll, describe, expect, it } from "vitest";
import { tellOperators } from "../src/console";
import type { AppEnv } from "../src/types";

// The operators' console (roadmap 2.8). G3ID is stubbed in vitest.config.mts: every team has a
// founder ("u-founder") and a member ("u-member").

const testEnv = env as unknown as AppEnv["Bindings"];
const CONSOLE = `https://admin.${site.platformDomain}`;

/** `admin` is an operator here; `student` isn't. */
const operator = admin;

function call(
  user: TestUser | null,
  path: string,
  init: { method?: string; body?: unknown; origin?: string | null } = {},
) {
  const { origin = CONSOLE, ...rest } = init;
  const options = user ? asUser(user, rest) : { ...rest, body: undefined };
  const headers = new Headers(options.headers);
  if (origin) headers.set("Origin", origin);
  return exports.default.fetch(
    new Request(`http://platform/api/console${path}`, { ...options, headers }),
  );
}

/** The team-scoped apps the console deletes a team's data in (stubbed in vitest.config.mts). */
const TEAM_APP_BINDINGS = [
  "ATTENDANCE",
  "EDGE",
  "INVENTORY",
  "ORDERS",
  "PIT",
  "SHOP",
  "SCOUTING",
  "SKILL_TREE",
] as const;

const newNumber = () => 20000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 70000);

/** An active team, as sign-up leaves one. */
async function createTeam(status = "active"): Promise<{ id: string; number: number }> {
  const number = newNumber();
  await testEnv.PLATFORM_DB.prepare(
    `INSERT INTO teams (id, team_number, name, country, status, founder_user_id,
       owner_user_id, created_at, updated_at)
     VALUES (?1, ?2, 'Claimed Team', 'US', ?3, 'u-founder', 'u-founder', 1, 1)`,
  )
    .bind(`frc${number}`, number, status)
    .run();
  return { id: `frc${number}`, number };
}

const row = (sql: string, ...binds: unknown[]) =>
  testEnv.PLATFORM_DB.prepare(sql)
    .bind(...binds)
    .first();

const lastAction = (teamId: string) =>
  row(
    "SELECT action, reason, details, operator_user_id FROM operator_actions WHERE team_id = ? ORDER BY created_at DESC, rowid DESC",
    teamId,
  );

beforeAll(async () => {
  await testEnv.PLATFORM_DB.prepare(
    "INSERT OR IGNORE INTO operators (user_id, created_at) VALUES (?, 1)",
  )
    .bind(operator.id)
    .run();
});

describe("who may use the console", () => {
  it("says who's signed in and whether they're an operator", async () => {
    expect((await call(null, "/me")).status).toBe(401);
    expect(await (await call(student, "/me")).json()).toMatchObject({
      user: { id: student.id },
      isOperator: false,
    });
    expect(await (await call(operator, "/me")).json()).toMatchObject({ isOperator: true });
    // An operator on a shop kiosk isn't one there.
    expect(await (await call(kioskAdmin, "/me")).json()).toMatchObject({ isOperator: false });
  });

  it("is for operators only, never from a kiosk", async () => {
    expect((await call(null, "/teams")).status).toBe(401);
    expect((await call(student, "/teams")).status).toBe(403);
    expect((await call(kioskAdmin, "/teams")).status).toBe(403);
    expect((await call(operator, "/teams")).status).toBe(200);
  });

  it("only takes changes from the console's own pages", async () => {
    const { id } = await createTeam();
    const suspend = (origin: string | null) =>
      call(operator, `/teams/${id}/status`, {
        method: "POST",
        body: { status: "suspended", reason: "Looking into a report" },
        origin,
      });
    expect((await suspend(null)).status).toBe(403);
    expect((await suspend(`https://orders-1234.${site.platformDomain}`)).status).toBe(403);
    expect((await suspend(`https://admin.${site.domain}`)).status).toBe(403);
    expect((await suspend(`https://admin.${site.platformDomain}`)).status).toBe(200);
  });
});

describe("teams", () => {
  it("lists teams with their open reports and member counts", async () => {
    const { number } = await createTeam();
    await exports.default.fetch(
      new Request("http://platform/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ teamNumber: number, email: "a@b.org", message: "Not them." }),
      }),
    );
    const list = (await (await call(operator, `/teams?q=${number}`)).json()) as {
      teamNumber: number;
      openReports: number;
    }[];
    expect(list).toEqual([
      expect.objectContaining({ teamNumber: number, openReports: 1, members: 2 }),
    ]);
  });

  it("shows a team's details with member counts, never their names or emails", async () => {
    const { id } = await createTeam();
    await testEnv.PLATFORM_DB.prepare(
      "UPDATE teams SET slack_workspace_name = 'Secret Robotics' WHERE id = ?",
    )
      .bind(id)
      .run();
    const open = (reason?: string) =>
      call(operator, `/teams/${id}/details`, { method: "POST", body: { reason } });
    expect((await open()).status).toBe(400);
    const res = await open("Following up a report");
    const text = await res.text();
    // Its chat by platform only, never the workspace's name.
    expect(text).not.toContain("Secret Robotics");
    expect(await (await call(operator, `/teams?q=${id.slice(3)}`)).text()).not.toContain(
      "Secret Robotics",
    );
    expect(JSON.parse(text)).toMatchObject({
      team: { id, hasOwner: true, chat: "slack" },
      members: { active: 2, admins: 1, mentors: 0, pending: 0 },
    });
    for (const secret of ["Fay Founder", "fay@test", "Max Member", "max@test"]) {
      expect(text).not.toContain(secret);
    }
    // Opening it is an access the log records with the reason, apart from members: the same
    // reason (the page reloading) once an hour, a new one each time.
    await open("Following up a report");
    await open("Handing it over");
    const views = await testEnv.PLATFORM_DB.prepare(
      "SELECT action, operator_user_id, reason FROM operator_actions WHERE team_id = ? AND action LIKE 'view_team%' ORDER BY created_at, rowid",
    )
      .bind(id)
      .all();
    expect(views.results).toEqual([
      {
        action: "view_team_details",
        operator_user_id: operator.id,
        reason: "Following up a report",
      },
      { action: "view_team_details", operator_user_id: operator.id, reason: "Handing it over" },
    ]);
    // Only from the console's own pages, like every change.
    expect(
      (
        await call(operator, `/teams/${id}/details`, {
          method: "POST",
          body: { reason: "x" },
          origin: null,
        })
      ).status,
    ).toBe(403);
  });

  it("opens a team's member list only with a reason, and logs each time", async () => {
    const { id } = await createTeam();
    const open = (body: unknown) =>
      call(operator, `/teams/${id}/members`, { method: "POST", body });
    expect((await open({})).status).toBe(400);
    const res = await open({ reason: "Owner asked for a handover" });
    expect(await res.json()).toMatchObject({
      members: [{ id: "u-founder", email: "fay@test" }, { id: "u-member" }],
      ownerUserId: "u-founder",
      founderUserId: "u-founder",
    });
    await open({ reason: "Again" });
    const views = await testEnv.PLATFORM_DB.prepare(
      "SELECT reason FROM operator_actions WHERE team_id = ? AND action = 'view_team' ORDER BY created_at, rowid",
    )
      .bind(id)
      .all();
    expect(views.results).toEqual([{ reason: "Owner asked for a handover" }, { reason: "Again" }]);
    // Only from the console's own pages, like every change.
    expect(
      (
        await call(operator, `/teams/${id}/members`, {
          method: "POST",
          body: { reason: "x" },
          origin: null,
        })
      ).status,
    ).toBe(403);
  });

  it("adds up each team's storage from the apps that keep files", async () => {
    const res = await call(operator, "/storage");
    expect(await res.json()).toEqual({
      teams: {
        frc1648: { bytes: 3072, objects: 3, apps: { Pit: 1024, Shop: 1024, Scouting: 1024 } },
      },
      failed: [],
    });
  });

  it("keeps the log for 12 months", async () => {
    const { id } = await createTeam();
    const old = Math.floor(Date.now() / 1000) - 400 * 24 * 60 * 60;
    await testEnv.PLATFORM_DB.prepare(
      "INSERT INTO operator_actions (id, operator_user_id, action, team_id, created_at) VALUES (?, ?, 'view_team', ?, ?)",
    )
      .bind(crypto.randomUUID(), operator.id, id, old)
      .run();
    await call(operator, `/teams/${id}/details`, { method: "POST", body: { reason: "Checking" } });
    expect(
      await row("SELECT id FROM operator_actions WHERE team_id = ? AND created_at = ?", id, old),
    ).toBeNull();
  });

  it("deletes a team, once the operator gives a reason and types its number", async () => {
    const { id, number } = await createTeam();
    const del = (body: unknown) => call(operator, `/teams/${id}`, { method: "DELETE", body });
    expect((await del({ confirmNumber: number })).status).toBe(400);
    expect((await del({ reason: "False registration", confirmNumber: number + 1 })).status).toBe(
      400,
    );
    expect((await del({ reason: "False registration", confirmNumber: number })).status).toBe(200);

    expect(await row("SELECT id FROM teams WHERE id = ?", id)).toBeNull();
    // Its data in every team-scoped app went first.
    for (const app of TEAM_APP_BINDINGS) {
      const deleted = (await (
        await testEnv[app].fetch("http://app/api/internal/deleted")
      ).json()) as string[];
      expect(deleted).toContain(id);
    }
    const logged = await lastAction(id);
    expect(logged).toMatchObject({
      action: "delete_team",
      reason: "False registration",
      operator_user_id: operator.id,
    });
    expect(JSON.parse(logged?.details as string)).toMatchObject({
      teamNumber: number,
      deletedAccounts: 2,
    });
    // The number is free again.
    const signup = await exports.default.fetch(
      new Request("http://platform/api/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          program: "frc",
          teamNumber: number,
          name: "The Real Team",
          country: "US",
          acceptTerms: true,
          acceptBeta: true,
        }),
      }),
    );
    expect(signup.status).toBe(201);
  });

  it("deletes nothing else when an app can't delete the team's data", async () => {
    const { id, number } = await createTeam();
    await testEnv.SHOP.fetch(`http://app/api/internal/fail/${id}`, { method: "POST" });
    const del = () =>
      call(operator, `/teams/${id}`, {
        method: "DELETE",
        body: { reason: "False registration", confirmNumber: number },
      });
    const res = await del();
    expect(res.status).toBe(502);
    expect(((await res.json()) as { error: string }).error).toContain("Shop");
    expect(await row("SELECT id FROM teams WHERE id = ?", id)).not.toBeNull();
  });

  it("won't delete or suspend the site's own team", async () => {
    const reason = "Testing";
    expect(
      (
        await call(operator, `/teams/${teamKey}`, {
          method: "DELETE",
          body: { reason, confirmNumber: site.team.number },
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await call(operator, `/teams/${teamKey}/status`, {
          method: "POST",
          body: { reason, status: "suspended" },
        })
      ).status,
    ).toBe(409);
  });

  it("hands a team to another member", async () => {
    const { id } = await createTeam();
    const transfer = (userId: string) =>
      call(operator, `/teams/${id}/owner`, {
        method: "POST",
        body: { reason: "The founder was a student; the lead mentor owns it", userId },
      });
    expect((await transfer("u-outsider")).status).toBe(400);
    expect((await transfer("u-member")).status).toBe(200);
    expect(await row("SELECT owner_user_id, founder_user_id FROM teams WHERE id = ?", id)).toEqual({
      owner_user_id: "u-member",
      founder_user_id: "u-founder",
    });
    expect(JSON.parse((await lastAction(id))?.details as string)).toMatchObject({
      from: "u-founder",
      to: "u-member",
    });
  });

  it("suspends a team, taking its addresses away until it's reactivated", async () => {
    const { id } = await createTeam();
    const status = (to: string) =>
      call(operator, `/teams/${id}/status`, {
        method: "POST",
        body: { reason: "Report under review", status: to },
      });
    expect((await status("suspended")).status).toBe(200);
    expect((await exports.default.fetch(`http://platform/api/teams/${id}`)).status).toBe(404);
    expect((await status("suspended")).status).toBe(409);
    expect((await status("active")).status).toBe(200);
    expect((await exports.default.fetch(`http://platform/api/teams/${id}`)).status).toBe(200);
  });
});

describe("reports and operators", () => {
  it("lists reports and closes them", async () => {
    const { number } = await createTeam();
    await exports.default.fetch(
      new Request("http://platform/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ teamNumber: number, email: "m@team.org", message: "We're them." }),
      }),
    );
    const open = (await (await call(operator, "/reports?status=open")).json()) as {
      id: string;
      teamNumber: number;
      teamName: string | null;
    }[];
    const report = open.find((r) => r.teamNumber === number);
    expect(report?.teamName).toBe("Claimed Team");

    const res = await call(operator, `/reports/${report?.id}`, {
      method: "POST",
      body: { status: "resolved" },
    });
    expect(res.status).toBe(200);
    expect(
      await row("SELECT status, resolved_by FROM number_reports WHERE id = ?", report?.id),
    ).toEqual({ status: "resolved", resolved_by: operator.id });
  });

  it("adds and removes operators, but not yourself", async () => {
    expect(
      (await call(operator, "/operators", { method: "POST", body: { userId: "u-nobody" } })).status,
    ).toBe(404);
    expect(
      (await call(operator, "/operators", { method: "POST", body: { userId: student.id } })).status,
    ).toBe(201);
    expect(await (await call(student, "/me")).json()).toMatchObject({ isOperator: true });

    const list = (await (await call(operator, "/operators")).json()) as { userId: string }[];
    expect(list.map((o) => o.userId)).toEqual(expect.arrayContaining([operator.id, student.id]));

    expect((await call(operator, `/operators/${operator.id}`, { method: "DELETE" })).status).toBe(
      409,
    );
    expect((await call(operator, `/operators/${student.id}`, { method: "DELETE" })).status).toBe(
      200,
    );
    expect(await (await call(student, "/me")).json()).toMatchObject({ isOperator: false });
  });

  it("logs every action", async () => {
    const actions = (await (await call(operator, "/actions")).json()) as {
      action: string;
      operatorName: string;
    }[];
    expect(actions.length).toBeGreaterThan(0);
    expect(actions[0].operatorName).toBe(`Name of ${operator.id}`);
  });
});

describe("notifications", () => {
  const inADay = () => Math.floor(Date.now() / 1000) + 86400;
  const create = (user: TestUser, body: unknown, origin?: string | null) =>
    call(user, "/notifications", { method: "POST", body, origin });

  it("are written and deleted by operators only, and logged", async () => {
    const input = {
      type: "info",
      summary: "Down Saturday",
      body: "From 8 to 10 am.",
      expiresAt: inADay(),
    };
    expect((await create(student, input)).status).toBe(403);
    expect((await create(kioskAdmin, input)).status).toBe(403);
    expect((await create(operator, input, null)).status).toBe(403);
    expect((await call(student, "/notifications")).status).toBe(403);

    const res = await create(operator, input);
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    const list = (await (await call(operator, "/notifications")).json()) as { id: string }[];
    expect(list.find((n) => n.id === id)).toMatchObject({ ...input, createdBy: operator.id });
    expect(
      await row("SELECT action FROM operator_actions WHERE details LIKE ?", `%${id}%`),
    ).toMatchObject({ action: "create_notification" });

    expect((await call(student, `/notifications/${id}`, { method: "DELETE" })).status).toBe(403);
    expect((await call(operator, `/notifications/${id}`, { method: "DELETE" })).status).toBe(200);
    expect((await call(operator, `/notifications/${id}`, { method: "DELETE" })).status).toBe(404);
    expect(await row("SELECT id FROM notifications WHERE id = ?", id)).toBeNull();
  });

  it("need a known type, a short description, the full text and an expiry", async () => {
    const ok = { type: "critical", summary: "Read this", body: "Now.", expiresAt: inADay() };
    expect((await create(operator, { ...ok, type: "urgent" })).status).toBe(400);
    expect((await create(operator, { ...ok, summary: " " })).status).toBe(400);
    expect((await create(operator, { ...ok, summary: "x".repeat(141) })).status).toBe(400);
    expect((await create(operator, { ...ok, body: "" })).status).toBe(400);
    const nowS = Math.floor(Date.now() / 1000);
    expect((await create(operator, { ...ok, expiresAt: undefined })).status).toBe(400);
    expect((await create(operator, { ...ok, expiresAt: nowS - 60 })).status).toBe(400);
    expect((await create(operator, { ...ok, expiresAt: nowS + 400 * 86400 })).status).toBe(400);
    expect((await create(operator, { ...ok, type: "info" })).status).toBe(201);
  });

  it("leave out a team's own", async () => {
    const id = crypto.randomUUID();
    const team = await createTeam();
    await testEnv.PLATFORM_DB.prepare(
      `INSERT INTO notifications (id, type, team_id, summary, body, expires_at, created_by, created_at)
       VALUES (?1, 'info', ?2, 'Team only', 'Body', ?3, 'u-founder', 1)`,
    )
      .bind(id, team.id, inADay())
      .run();
    const list = (await (await call(operator, "/notifications")).json()) as { id: string }[];
    expect(list.map((n) => n.id)).not.toContain(id);
    expect((await call(operator, `/notifications/${id}`, { method: "DELETE" })).status).toBe(404);
  });
});

describe("telling operators", () => {
  it("DMs every operator on their own team's chat", async () => {
    const text = `New report ${crypto.randomUUID()}`;
    await tellOperators(testEnv, text);
    // The G3ID stub puts every account on frc1648 and records what's sent.
    const sent = (await (
      await testEnv.G3ID.fetch("http://g3id/api/internal/teams/frc1648/chat/dm-members")
    ).json()) as { userIds: string[]; text: string }[];
    expect(sent.find((m) => m.text === text)?.userIds).toContain(operator.id);
  });
});

describe("stats", () => {
  type Stats = {
    teams: { active: number; pending: number; suspended: number; newThisMonth: number };
    members: { active: number; online: number; activeWeek: number };
    apps: { slug: string; teams: number }[];
  };
  const stats = async () => (await (await call(operator, "/stats")).json()) as Stats;
  const appOn = (teamId: string, app: string, enabled = true) =>
    testEnv.PLATFORM_DB.prepare(
      "INSERT OR REPLACE INTO team_apps (team_id, app, enabled, changed_at) VALUES (?, ?, ?, 1)",
    )
      .bind(teamId, app, enabled ? 1 : 0)
      .run();

  it("is for operators only", async () => {
    expect((await call(student, "/stats")).status).toBe(403);
  });

  it("counts teams, members and the apps active teams have on, leaving out the demo", async () => {
    const before = await stats();
    const active = await createTeam();
    const pending = await createTeam("pending");
    await appOn(active.id, "orders");
    await appOn(active.id, "pit", false);
    await appOn(pending.id, "orders");
    // The public demo has every app on, and isn't counted.
    const demo = `frc${site.demo.teamNumber}`;
    await testEnv.PLATFORM_DB.prepare(
      `INSERT OR IGNORE INTO teams (id, team_number, name, country, status, created_at, updated_at)
       VALUES (?1, ?2, 'Demo', 'US', 'active', 1, 1)`,
    )
      .bind(demo, site.demo.teamNumber)
      .run();
    await appOn(demo, "orders");
    await appOn(demo, "pit");

    const after = await stats();
    expect(after.teams.active).toBe(before.teams.active + 1);
    expect(after.teams.pending).toBe(before.teams.pending + 1);
    const teamsWith = (s: Stats, app: string) => s.apps.find((a) => a.slug === app)?.teams;
    expect(teamsWith(after, "orders")).toBe((teamsWith(before, "orders") ?? 0) + 1);
    expect(teamsWith(after, "pit")).toBe(teamsWith(before, "pit"));
    // ID and Portal are always on.
    expect(after.apps.map((a) => a.slug)).not.toContain("id");
    expect(after.members).toMatchObject({ active: 12, online: 1, activeWeek: 8 });
  });
});
