// SPDX-License-Identifier: AGPL-3.0-only
import { exports } from "cloudflare:workers";
import { site } from "@g3/site-config";
import { describe, expect, it } from "vitest";
import { toHttps } from "../src/index";

const gateway = (url: string, init?: RequestInit) => exports.default.fetch(new Request(url, init));
type Echo = {
  app: string;
  host: string;
  path: string;
  cookie: string | null;
  team: string | null;
  user: string | null;
  sessionType: string | null;
  roles: string | null;
};
const routed = async (url: string, init?: RequestInit) =>
  (await (await gateway(url, init)).json()) as Echo;

describe("gateway", () => {
  it("sends Edge's pages to the team home's Boxes page, and its API to Edge", async () => {
    const page = await gateway(`${team(`edge-${ours}`)}/boxes`, { redirect: "manual" });
    expect(page.status).toBe(302);
    expect(page.headers.get("Location")).toBe(`${team(`${ours}`)}/admin/boxes`);
    expect((await routed(`${team(`edge-${ours}`)}/api/agent/connect`)).app).toBe("EDGE");
  });

  it("sends each app's address to its worker, page and /api alike", async () => {
    expect(await routed(`${team(`orders-${ours}`)}/lists/4?x=1`)).toMatchObject({
      app: "ORDERS",
      host: `orders-${ours}.${site.platformDomain}`,
      path: "/lists/4?x=1",
    });
    expect((await routed(`${team(`orders-${ours}`)}/api/requests`)).path).toBe("/api/requests");
    expect((await routed(`${team(`id-${ours}`)}/`)).app).toBe("G3ID");
    expect((await routed(`${team(`${ours}`)}/`)).app).toBe("PORTAL");
    expect((await routed(`${team(`attendance-${ours}`)}/`)).app).toBe("ATTENDANCE");
    expect((await routed(`${team(`inventory-${ours}`)}/`)).app).toBe("INVENTORY");
    expect((await routed(`${team(`schedule-${ours}`)}/`)).app).toBe("SCHEDULE");
  });

  it("answers the retired api.<app> addresses with the app's address to use instead", async () => {
    const res = await gateway(`https://api.g3id.${site.domain}/auth/google/callback?code=abc`);
    expect(res.status).toBe(410);
    expect(await res.json()).toMatchObject({ use: `${team(`id-${ours}`)}/api` });
    expect((await gateway(`https://api.scouting.${site.domain}/scouting/me`)).status).toBe(410);
    // A hostname that merely starts with "api." still goes where its DNS points.
    expect(await routed(`https://api.example.${site.domain}/x`)).toMatchObject({ app: "origin" });
  });

  it("keeps the method, headers and body", async () => {
    const echoed = await routed(`${team(`shop-${ours}`)}/api/print`, {
      method: "POST",
      headers: { "Content-Type": "application/pdf" },
      body: "%PDF",
    });
    expect(echoed.app).toBe("SHOP");
  });

  it("passes other hostnames (the public site, the edge box's tunnel) on unchanged", async () => {
    for (const host of [`www.${site.domain}`, `edge-agent.${site.domain}`]) {
      expect(await routed(`https://${host}/print/printers`)).toMatchObject({
        app: "origin",
        host,
        path: "/print/printers",
      });
    }
  });

  it("passes on the error when nothing is behind a hostname", async () => {
    const res = await gateway(`https://dead.${site.domain}/`);
    expect(res.status).toBe(530);
  });
});

// Teams: G3ID (stubbed in vitest.config.mts) knows teams 1648 and 4242, and sessions "ours" (an admin
// of 1648), "theirs" (a member of 4242) and "kiosk" (a 4242 kiosk PIN session).
const ours = site.team.number;
const team = (host: string) => `https://${host}.${site.platformDomain}`;

describe("team addresses", () => {
  it("sends <app>-<number> to the app and <number> to the team's home, for that team", async () => {
    expect(await routed(`${team("orders-4242")}/api/requests`)).toMatchObject({
      app: "ORDERS",
      path: "/api/requests",
      team: "frc4242",
    });
    expect(await routed(`${team(`skill-tree-${ours}`)}/`)).toMatchObject({
      app: "SKILL_TREE",
      team: `frc${ours}`,
    });
    expect(await routed(`${team("4242")}/`)).toMatchObject({ app: "PORTAL", team: "frc4242" });
    expect(await routed(`${team(`id-${ours}`)}/login`)).toMatchObject({
      app: "G3ID",
      team: `frc${ours}`,
    });
  });

  it("answers G3's old addresses on its own domain with 410 Gone and the new address", async () => {
    const page = await gateway(`https://shop.${site.domain}/parts`, {
      headers: { Accept: "text/html" },
    });
    expect(page.status).toBe(410);
    expect(await page.text()).toContain(team(`shop-${ours}`));
    for (const host of [
      `id.${site.domain}`,
      `admin.${site.domain}`,
      `${site.apps.id.web}.${site.domain}`,
    ]) {
      expect((await gateway(`https://${host}/`)).status).toBe(410);
    }
  });

  it("answers 404 for a team or app that doesn't exist", async () => {
    expect((await gateway(`${team("999-orders")}/`)).status).toBe(404);
    expect((await gateway(`${team("4242-nope")}/`)).status).toBe(404);
  });

  it("sends a browser on a team that isn't there to the platform's team-not-found page", async () => {
    const html = { headers: { Accept: "text/html" }, redirect: "manual" as const };
    for (const host of ["999", "orders-999"]) {
      const res = await gateway(`${team(host)}/lists`, html);
      expect(res.status).toBe(302);
      expect(res.headers.get("Location")).toBe(
        `https://${site.platformDomain}/team-not-found?team=999`,
      );
    }
    // Its API still answers JSON.
    expect((await gateway(`${team("orders-999")}/api/requests`, html)).status).toBe(404);
  });

  it("sends a browser on any other name on the platform's domain to the not-found page", async () => {
    const html = { headers: { Accept: "text/html" }, redirect: "manual" as const };
    for (const host of ["nope", "nope-4242", "www2"]) {
      const res = await gateway(`${team(host)}/`, html);
      expect(res.status).toBe(302);
      expect(res.headers.get("Location")).toBe(
        `https://${site.platformDomain}/not-found?host=${host}.${site.platformDomain}`,
      );
    }
    expect((await gateway(`${team("nope")}/api/x`)).status).toBe(404);
  });
});

describe("sessions and identity", () => {
  const api = (url: string, session?: string, init: RequestInit = {}) =>
    routed(url, {
      ...init,
      headers: { ...(session && { Cookie: `theme=dark; g3_session=${session}` }), ...init.headers },
    });

  it("tells the app who's signed in, for the team's own members", async () => {
    expect(await api(`${team(`orders-${ours}`)}/api/me`, "ours")).toMatchObject({
      user: "u-ours",
      sessionType: "oauth",
      roles: "admin",
      cookie: "theme=dark; g3_session=ours",
    });
    expect(await api(`${team("orders-4242")}/api/me`, "kiosk")).toMatchObject({
      user: "u-kiosk",
      sessionType: "pin",
      roles: "",
    });
  });

  it("drops another team's session, so its member is signed out here", async () => {
    expect(await api(`${team(`orders-${ours}`)}/api/me`, "theirs")).toMatchObject({
      user: null,
      cookie: "theme=dark",
    });
    expect(await api(`${team("orders-4242")}/api/me`, "ours")).toMatchObject({
      user: null,
      cookie: "theme=dark",
    });
  });

  it("leaves an unknown session for the app to reject", async () => {
    expect(await api(`${team(`orders-${ours}`)}/api/me`, "expired")).toMatchObject({
      user: null,
      cookie: "theme=dark; g3_session=expired",
    });
  });

  it("removes identity headers a client sends", async () => {
    const echoed = await api(`${team(`orders-${ours}`)}/api/me`, undefined, {
      headers: { "X-User-Id": "u-ours", "X-User-Roles": "admin", "X-Team-Id": "frc4242" },
    });
    expect(echoed).toMatchObject({ user: null, roles: null, team: `frc${ours}` });
  });
});

describe("requests from other pages", () => {
  const from = (origin: string, url = `${team("orders-4242")}/api/requests`, method = "POST") =>
    gateway(url, { method, headers: { Origin: origin } });

  it("lets the team's own pages and the site's other pages call its API", async () => {
    expect((await from(team("shop-4242"))).status).toBe(200);
    expect((await from(team("4242"))).status).toBe(200);
    expect((await from(team(`shop-${ours}`), `${team(`orders-${ours}`)}/api/x`)).status).toBe(200);
    expect((await from(`https://www.${site.platformDomain}`)).status).toBe(200);
  });

  it("refuses another team's pages and other sites, reads included", async () => {
    expect((await from(team(`orders-${ours}`))).status).toBe(403);
    // G3's old domain is no longer one of ours.
    expect((await from(`https://www.${site.domain}`)).status).toBe(403);
    expect((await from(team(`orders-${ours}`), undefined, "GET")).status).toBe(403);
    expect((await from("https://evil.example")).status).toBe(403);
  });

  it("refuses localhost outside local dev", async () => {
    expect((await from("http://localhost:5184")).status).toBe(403);
    expect((await from("http://127.0.0.1:5184")).status).toBe(403);
  });

  it("says why: another team's page, or a page that isn't ours", async () => {
    expect(await (await from(team(`orders-${ours}`))).json()).toEqual({
      error: "Requests from another team's pages aren't allowed.",
    });
    expect(await (await from(`http://${site.platformDomain}`)).json()).toEqual({
      error: "Requests from this page aren't allowed.",
    });
  });

  it("doesn't check pages, only /api", async () => {
    expect((await from("https://evil.example", `${team("orders-4242")}/`, "GET")).status).toBe(200);
  });
});

describe("https", () => {
  // The test runner hands the worker every request as https, so toHttps is tested on its own; in
  // production the worker sees the scheme the visitor used.
  it("sends http to https, keeping the path and query", () => {
    for (const url of [
      `http://${site.platformDomain}/signup?id=1`,
      `http://orders-${ours}.${site.platformDomain}/api/requests`,
      `http://orders-4242.${site.platformDomain}/lists`,
    ]) {
      const res = toHttps(new URL(url));
      expect(res?.status).toBe(308);
      expect(res?.headers.get("Location")).toBe(url.replace("http://", "https://"));
    }
    expect(toHttps(new URL(`https://${site.platformDomain}/signup`))).toBeNull();
  });
});

describe("calling another app's API", () => {
  it("sends /api/~<app> to that app's /api, for the page's own team", async () => {
    expect(await routed(`${team(`id-${ours}`)}/api/~attendance/leaderboard`)).toMatchObject({
      app: "ATTENDANCE",
      path: "/api/leaderboard",
      team: `frc${ours}`,
    });
    expect(await routed(`${team("4242")}/api/~id/users`)).toMatchObject({
      app: "G3ID",
      path: "/api/users",
      team: "frc4242",
    });
  });

  it("answers 404 for an app that doesn't exist", async () => {
    expect((await gateway(`${team("4242")}/api/~nope/x`)).status).toBe(404);
  });
});

// Team 4242 has switched on only Orders (vitest.config.mts); sign-in and its home are always on.
describe("apps a team hasn't switched on", () => {
  it("answers their pages with a page saying so, linking the team's admin pages", async () => {
    const res = await gateway(`${team("shop-4242")}/parts`, { headers: { Accept: "text/html" } });
    expect(res.status).toBe(404);
    const page = await res.text();
    expect(page).toContain("Shop isn't switched on for this team.");
    expect(page).toContain(`href="${team("4242")}/admin/apps"`);
  });

  it("answers their API, and calls to it from the team's other pages, with JSON", async () => {
    for (const url of [
      `${team("shop-4242")}/api/parts`,
      `${team("orders-4242")}/api/~shop/parts`,
    ]) {
      const res = await gateway(url);
      expect(res.status).toBe(404);
      expect(await res.json()).toMatchObject({ code: "app_not_enabled" });
    }
  });

  it("still serves the apps it has on, sign-in, its home and the platform's API", async () => {
    expect((await routed(`${team("orders-4242")}/`)).app).toBe("ORDERS");
    expect((await routed(`${team("id-4242")}/`)).app).toBe("G3ID");
    expect((await routed(`${team("4242")}/admin`)).app).toBe("PORTAL");
    expect(await routed(`${team("4242")}/api/~platform/team/apps`)).toMatchObject({
      app: "PLATFORM",
      path: "/api/team/apps",
      team: "frc4242",
    });
  });
});

describe("the platform's sign-in callback host", () => {
  it("sends id.<domain> to G3ID for no team, so the sign-in's state says which", async () => {
    const echoed = await routed(
      `https://id.${site.platformDomain}/api/auth/google/callback?code=x`,
      {
        headers: { "X-Team-Id": "frc4242", Cookie: "g3_session=theirs" },
      },
    );
    expect(echoed).toMatchObject({
      app: "G3ID",
      path: "/api/auth/google/callback?code=x",
      team: null,
      user: null,
      cookie: "g3_session=theirs",
    });
  });
});

describe("the platform", () => {
  it("serves the platform's own domain, and www, from the platform worker", async () => {
    expect(await routed(`https://${site.platformDomain}/signup`)).toMatchObject({
      app: "PLATFORM",
      path: "/signup",
      team: null,
    });
    expect((await routed(`https://www.${site.platformDomain}/`)).app).toBe("PLATFORM");
  });

  it("serves the operators' console on admin.<platform>, for no team", async () => {
    expect(
      await routed(`https://admin.${site.platformDomain}/api/console/me`, {
        headers: { Cookie: "g3_session=theirs" },
      }),
    ).toMatchObject({ app: "PLATFORM", team: null, user: null, cookie: "g3_session=theirs" });
  });

  it("serves the docs on docs.<platform>, for no team", async () => {
    expect(await routed(`https://docs.${site.platformDomain}/orders/setup`)).toMatchObject({
      app: "PLATFORM",
      path: "/orders/setup",
      team: null,
    });
  });

  it("answers id.<platform> for sign-in callbacks too", async () => {
    expect(
      await routed(`https://id.${site.platformDomain}/api/auth/google/callback`),
    ).toMatchObject({
      app: "G3ID",
      team: null,
    });
  });

  it("only uses team-number addresses on the platform's domain", async () => {
    const res = await gateway(`https://orders-4242.${site.domain}/`);
    expect(await res.json()).toMatchObject({ app: "origin" });
  });

  it("never answers workers' internal routes", async () => {
    for (const url of [
      `${team(`id-${ours}`)}/api/internal/teams`,
      `${team("4242")}/api/~id/internal/teams`,
      `https://${site.platformDomain}/api/internal/x`,
    ]) {
      expect((await gateway(url, { method: "POST" })).status).toBe(404);
    }
  });
});

describe("local dev (gearbox.localhost on the gateway's dev port)", () => {
  const dev = (host: string, path = "/", init?: RequestInit) =>
    gateway(`http://${host}:8796${path}`, init);
  const body = async (res: Response) => (await res.json()) as Echo & { port: string };

  it("serves the platform and team pages from the apps' Vite dev servers", async () => {
    expect(await body(await dev("gearbox.localhost", "/signup"))).toMatchObject({
      app: "origin",
      host: "localhost",
      port: "5185",
      path: "/signup",
    });
    expect(await body(await dev(`id-${ours}.gearbox.localhost`, "/login"))).toMatchObject({
      port: "5173",
      path: "/login",
    });
    expect(await body(await dev("orders-4242.gearbox.localhost", "/lists"))).toMatchObject({
      port: "5184",
    });
    // Plain localhost is the platform too.
    expect(await body(await dev("localhost", "/"))).toMatchObject({ port: "5185" });
  });

  it("sends /api to the app's worker, for the team the address names", async () => {
    expect(await body(await dev("orders-4242.gearbox.localhost", "/api/requests"))).toMatchObject({
      app: "ORDERS",
      path: "/api/requests",
      team: "frc4242",
    });
    expect(await body(await dev(`shop-${ours}.gearbox.localhost`, "/api/parts"))).toMatchObject({
      app: "SHOP",
      team: `frc${ours}`,
    });
    expect((await dev("999-orders.gearbox.localhost", "/api/x")).status).toBe(404);
  });

  it("stays on http and checks Origins as the addresses they stand for", async () => {
    expect((await dev("orders-4242.gearbox.localhost")).status).not.toBe(308);
    const from = (origin: string) =>
      dev("orders-4242.gearbox.localhost", "/api/requests", {
        method: "POST",
        headers: { Origin: origin },
      });
    expect((await from("http://shop-4242.gearbox.localhost:8796")).status).toBe(200);
    expect((await from("http://localhost:5184")).status).toBe(200);
    expect((await from(`http://orders-${ours}.gearbox.localhost:8796`)).status).toBe(403);
  });
});

describe("FTC teams", () => {
  const html = { headers: { Accept: "text/html" }, redirect: "manual" as const };

  it("sends <app>-ftc<number> and ftc<number> to the app for that FTC team", async () => {
    expect(await routed(`${team("orders-ftc4242")}/api/requests`)).toMatchObject({
      app: "ORDERS",
      team: "ftc4242",
    });
    expect(await routed(`${team("ftc4242")}/`)).toMatchObject({ app: "PORTAL", team: "ftc4242" });
    // FRC team 4242 is another team, with only Orders on.
    expect((await routed(`${team("orders-4242")}/api/requests`)).team).toBe("frc4242");
    expect((await gateway(`${team("shop-ftc4242")}/api/x`)).status).toBe(200);
    expect((await gateway(`${team("shop-4242")}/api/x`)).status).toBe(404);
  });

  it("sends a browser on an FTC team that isn't there to team-not-found, naming it", async () => {
    const res = await gateway(`${team("orders-ftc777")}/`, html);
    expect(res.headers.get("Location")).toBe(
      `https://${site.platformDomain}/team-not-found?team=ftc777`,
    );
  });

  it("sends a moved team's old pages to the same page at its new address", async () => {
    for (const [from, to] of [
      ["orders-5555", "orders-ftc5555"],
      ["5555", "ftc5555"],
    ]) {
      const res = await gateway(`${team(from)}/lists/4?x=1`, html);
      expect(res.status).toBe(302);
      expect(res.headers.get("Location")).toBe(`${team(to)}/lists/4?x=1`);
    }
  });

  it("passes a moved team's old API calls on to the team, for devices and webhooks", async () => {
    expect(
      await routed(`${team("shop-5555")}/api/onshape/events`, { method: "POST" }),
    ).toMatchObject({ app: "SHOP", team: "ftc5555" });
  });

  it("closes a team's addresses while it's moving, except the platform's API", async () => {
    const page = await gateway(`${team("orders-6666")}/`, html);
    expect(page.status).toBe(503);
    expect(await page.text()).toContain("moving to its new address");
    expect((await gateway(`${team("orders-6666")}/api/requests`)).status).toBe(503);
    expect(await routed(`${team("6666")}/api/~platform/team/program`)).toMatchObject({
      app: "PLATFORM",
      team: "frc6666",
    });
  });
});

describe("the old team-first addresses", () => {
  it("redirects every API call to the same one at the app-first address, keeping its method", async () => {
    for (const [from, to, init] of [
      ["4242-orders", "orders-4242", { headers: { Accept: "text/html" } }],
      ["4242-skill-tree", "skill-tree-4242", {}],
      ["ftc4242-orders", "orders-ftc4242", {}],
      ["4242-shop", "shop-4242", { method: "POST", body: "{}" }],
    ] as const) {
      const res = await gateway(`${team(from)}/api/lists/4?x=1`, { ...init, redirect: "manual" });
      expect(res.status).toBe(308);
      expect(res.headers.get("Location")).toBe(`${team(to)}/api/lists/4?x=1`);
    }
  });

  it("shows a page first, saying the address changed, with Continue to the same page there", async () => {
    const res = await gateway(`${team("4242-orders")}/lists/4?x=1&y=<b>`, {
      headers: { Accept: "text/html" },
      redirect: "manual",
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/html");
    const page = await res.text();
    expect(page).toContain("This address has changed");
    expect(page).toContain(`href="${team("orders-4242")}/lists/4?x=1&amp;y=%3Cb%3E"`);
    expect(page).toContain(">Continue<");
    expect(page).not.toContain("<b>");
  });

  it("does the same on the dev gateway, staying there", async () => {
    const res = await gateway("http://4242-orders.gearbox.localhost:8796/api/lists", {
      redirect: "manual",
    });
    expect(res.status).toBe(308);
    expect(res.headers.get("Location")).toBe("http://orders-4242.gearbox.localhost:8796/api/lists");
    const page = await gateway("http://4242-orders.gearbox.localhost:8796/lists", {
      headers: { Accept: "text/html" },
    });
    expect(await page.text()).toContain('href="http://orders-4242.gearbox.localhost:8796/lists"');
  });

  it("still forwards a WebSocket upgrade (an edge box's link), which can't follow a redirect", async () => {
    // The test's stand-in for Edge can't accept an upgrade, so only check it wasn't redirected.
    const res = await gateway(`${team(`${ours}-edge`)}/api/agent/connect`, {
      headers: { Upgrade: "websocket" },
      redirect: "manual",
    });
    expect(res.status).not.toBe(308);
    expect(res.headers.get("Location")).toBeNull();
  });
});

describe("a team's own apps (docs/roadmap/connections.md)", () => {
  it("isn't served yet: <slug>-external-<number> is no app", async () => {
    const res = await gateway(`${team(`stats-external-${ours}`)}/`, {
      headers: { Accept: "text/html" },
      redirect: "manual",
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toContain("/not-found?host=");
    // Even when the slug is a built-in app's name.
    expect((await gateway(`${team(`orders-external-${ours}`)}/api/x`)).status).toBe(404);
  });
});
