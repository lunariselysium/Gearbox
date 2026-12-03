// SPDX-License-Identifier: AGPL-3.0-only
import { env } from "cloudflare:test";
import { newTeamId, teamUsers } from "@g3/testing/users";
import { call, callAs, jsonAs } from "@g3/testing/worker";
import { beforeAll, describe, expect, it } from "vitest";
import { boxCall, pairBox, trade } from "./box";

// Installing on a blank box (docs/roadmap/edge.md, E.3): `curl <api>/agent/install/<code> | sudo
// bash` gets a script with the team's address and the code in it, which downloads the agent from
// /agent/download with the same code and then pairs. Only pairing uses the code up.

const releases = (env as unknown as { RELEASES: R2Bucket }).RELEASES;
const BINARY = new TextEncoder().encode("not really an agent");
const SHA = "a".repeat(64);
const BUNDLE = new TextEncoder().encode("// not really the network service");

beforeAll(async () => {
  await releases.put("agent/9.9.9/g3-edge-agent-linux-arm64", BINARY);
  await releases.put("agent/9.9.9/services/network.js", BUNDLE);
  await releases.put(
    "agent/latest.json",
    JSON.stringify({
      version: "9.9.9",
      builds: {
        arm64: { key: "agent/9.9.9/g3-edge-agent-linux-arm64", sha256: SHA, size: BINARY.length },
      },
      services: {
        network: {
          key: "agent/9.9.9/services/network.js",
          sha256: SHA,
          size: BUNDLE.length,
          api: 1,
        },
      },
    }),
  );
});

const onTeam = (teamId: string, path: string) => call(path, { headers: { "X-Team-Id": teamId } });

async function makeCode(teamId: string) {
  const { admin } = teamUsers(teamId);
  return jsonAs<{ id: number; code: string }>(
    admin,
    "/boxes/pairing-codes",
    { method: "POST", body: { name: "Laser" } },
    201,
  );
}

describe("the install script", () => {
  it("has the team's address, the code and the build's hash, and uses nothing up", async () => {
    const teamId = newTeamId();
    const { code } = await makeCode(teamId);
    const res = await onTeam(teamId, `/agent/install/${code.toLowerCase()}`);
    expect(res.status).toBe(200);
    const script = await res.text();
    expect(script.startsWith("#!/usr/bin/env bash")).toBe(true);
    expect(script).toContain(`CODE=${code}\n`);
    expect(script).toContain("VERSION=9.9.9\n");
    expect(script).toContain(`[arm64]=${SHA}`);
    expect(script).toMatch(/^API=https?:\/\/[^/\s]+\/edge\/api$/m);
    expect(script.trimEnd().endsWith('main "$@"')).toBe(true);
    // Still good for pairing afterwards.
    expect((await trade(teamId, code)).name).toBe("Laser");
  });

  it("only says why when the code is wrong, used, or another team's", async () => {
    const teamId = newTeamId();
    const { code } = await makeCode(teamId);
    for (const [team, typed] of [
      [teamId, "ABCD-EFGH"],
      [newTeamId(), code],
    ] as const) {
      const script = await (await onTeam(team, `/agent/install/${typed}`)).text();
      expect(script).toContain("isn't right");
      expect(script).not.toContain("main");
    }
    await trade(teamId, code);
    expect(await (await onTeam(teamId, `/agent/install/${code}`)).text()).toContain("isn't right");
  });
});

describe("the agent's download", () => {
  it("needs a usable code of the team's own", async () => {
    const teamId = newTeamId();
    const { code } = await makeCode(teamId);
    const res = await onTeam(teamId, `/agent/download/${code}/arm64`);
    expect(res.status).toBe(200);
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(BINARY);
    expect((await onTeam(newTeamId(), `/agent/download/${code}/arm64`)).status).toBe(403);
    // No x86-64 build in this release.
    expect((await onTeam(teamId, `/agent/download/${code}/x64`)).status).toBe(404);
    await trade(teamId, code);
    expect((await onTeam(teamId, `/agent/download/${code}/arm64`)).status).toBe(403);
  });
});

describe("a pairing code's status", () => {
  it("says when it's been used, and by which box", async () => {
    const teamId = newTeamId();
    const { admin } = teamUsers(teamId);
    const { id, code } = await makeCode(teamId);
    expect(await jsonAs(admin, `/boxes/pairing-codes/${id}`)).toMatchObject({
      used: false,
      boxId: null,
    });
    const box = await trade(teamId, code);
    expect(await jsonAs(admin, `/boxes/pairing-codes/${id}`)).toMatchObject({
      used: true,
      boxId: box.boxId,
    });
    // Another team's admin can't see it.
    expect((await call(`/boxes/pairing-codes/${id}`)).status).toBe(401);
    const other = teamUsers(newTeamId()).admin;
    await jsonAs(other, `/boxes/pairing-codes/${id}`, {}, 404);
  });
});

describe("updating a box", () => {
  it("gives a paired box the latest build for it, with its key", async () => {
    const team = teamUsers(newTeamId());
    const box = await pairBox(team.admin);
    const latest = await boxCall(team.teamId, box.key, "/agent/release/arm64");
    expect(await latest.json()).toEqual({ version: "9.9.9", sha256: SHA, size: BINARY.length });
    const file = await boxCall(team.teamId, box.key, "/agent/release/arm64/download");
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(BINARY);
    expect((await boxCall(team.teamId, box.key, "/agent/release/x64")).status).toBe(404);
    // Without a key, or with another team's.
    expect((await onTeam(team.teamId, "/agent/release/arm64")).status).toBe(401);
    expect((await boxCall(newTeamId(), box.key, "/agent/release/arm64")).status).toBe(401);
  });

  it("is started by the team's admins, and says when the box can't be reached", async () => {
    const team = teamUsers(newTeamId());
    const box = await pairBox(team.admin);
    expect(await jsonAs(team.admin, "/boxes")).toMatchObject({ latestVersion: "9.9.9" });
    // Nothing is connected in tests.
    const offline = await callAs(team.admin, `/boxes/${box.boxId}/update`, { method: "POST" });
    expect(offline.status).toBe(503);
    for (const user of [team.student, team.mentor, team.kioskAdmin]) {
      const res = await callAs(user, `/boxes/${box.boxId}/update`, { method: "POST" });
      expect(res.status).toBe(403);
    }
    const other = teamUsers(newTeamId()).admin;
    expect((await callAs(other, `/boxes/${box.boxId}/update`, { method: "POST" })).status).toBe(
      404,
    );
    expect((await callAs(other, `/boxes/${box.boxId}/update`)).status).toBe(404);
  });
});

describe("a box's services", () => {
  it("are the ones admins chose for it, with their options", async () => {
    const team = teamUsers(newTeamId());
    const shop = await pairBox(team.admin, "Shop box", ["network:router"]);
    const other = await pairBox(team.admin, "Laser");
    const list = async (key: string) =>
      (await (await boxCall(team.teamId, key, "/agent/services")).json()) as {
        services: { name: string; service: string; env: Record<string, string> }[];
      };
    expect((await list(shop.key)).services).toEqual([
      {
        name: "network",
        service: "network:router",
        version: "9.9.9",
        sha256: SHA,
        size: BUNDLE.length,
        api: 1,
        env: {},
      },
    ]);
    expect((await list(other.key)).services).toEqual([]);
    // Moved to the other box, with an option: the one box it runs on.
    await jsonAs(team.admin, "/services/network:router", {
      method: "PUT",
      body: { boxIds: [other.boxId], options: { [other.boxId]: { lanInterface: "eth1" } } },
    });
    expect((await list(other.key)).services[0].env).toEqual({ EDGE_LAN_IF: "eth1" });
    expect((await list(shop.key)).services).toEqual([]);
  });

  it("only run where chosen, as the service allows, by the team's admins", async () => {
    const team = teamUsers(newTeamId());
    const a = await pairBox(team.admin, "A");
    const b = await pairBox(team.admin, "B");
    const put = (user: typeof team.admin, service: string, body: unknown) =>
      callAs(user, `/services/${service}`, { method: "PUT", body });
    // Network runs on one box; part lookup on many.
    expect((await put(team.admin, "network:router", { boxIds: [a.boxId, b.boxId] })).status).toBe(
      400,
    );
    expect((await put(team.admin, "orders:lookup", { boxIds: [a.boxId, b.boxId] })).status).toBe(
      200,
    );
    expect(
      (
        await put(team.admin, "network:router", {
          boxIds: [a.boxId],
          options: { [a.boxId]: { nope: "x" } },
        })
      ).status,
    ).toBe(400);
    expect((await put(team.admin, "edge:nothing", { boxIds: [] })).status).toBe(404);
    for (const user of [team.student, team.mentor, team.kioskAdmin]) {
      expect((await put(user, "orders:lookup", { boxIds: [] })).status).toBe(403);
      expect((await callAs(user, "/services")).status).toBe(403);
    }
    // Another team's box.
    const other = teamUsers(newTeamId()).admin;
    expect((await put(other, "orders:lookup", { boxIds: [a.boxId] })).status).toBe(404);
  });

  it("can be switched on and off from one box's page, leaving other boxes alone", async () => {
    const team = teamUsers(newTeamId());
    const a = await pairBox(team.admin, "A");
    const b = await pairBox(team.admin, "B");
    const setOn = (service: string, boxId: string, body: unknown) =>
      callAs(team.admin, `/services/${service}/boxes/${boxId}`, { method: "PUT", body });
    const assigned = async (id: string) => {
      const { services } = await jsonAs<{
        services: { id: string; assigned: { boxId: string; options: Record<string, string> }[] }[];
      }>(team.admin, "/services");
      return services.find((s) => s.id === id)?.assigned ?? [];
    };
    // Many boxes: each added or removed on its own, with its options.
    expect((await setOn("orders:lookup", a.boxId, { run: true })).status).toBe(200);
    expect((await setOn("orders:lookup", b.boxId, { run: true })).status).toBe(200);
    expect((await assigned("orders:lookup")).map((x) => x.boxId).sort()).toEqual(
      [a.boxId, b.boxId].sort(),
    );
    expect((await setOn("orders:lookup", a.boxId, { run: false })).status).toBe(200);
    expect((await assigned("orders:lookup")).map((x) => x.boxId)).toEqual([b.boxId]);
    // One box: switching it on here moves it; switching it off on another box changes nothing.
    await setOn("network:router", a.boxId, { run: true, options: { lanInterface: "eth1" } });
    expect(await assigned("network:router")).toEqual([
      { boxId: a.boxId, options: { lanInterface: "eth1" } },
    ]);
    await setOn("network:router", b.boxId, { run: true });
    expect((await assigned("network:router")).map((x) => x.boxId)).toEqual([b.boxId]);
    await setOn("network:router", a.boxId, { run: false });
    expect((await assigned("network:router")).map((x) => x.boxId)).toEqual([b.boxId]);
    // Bad requests, other teams and non-admins.
    expect((await setOn("network:router", a.boxId, {})).status).toBe(400);
    expect(
      (await setOn("network:router", a.boxId, { run: true, options: { nope: "x" } })).status,
    ).toBe(400);
    expect((await setOn("edge:nothing", a.boxId, { run: true })).status).toBe(404);
    const other = teamUsers(newTeamId());
    expect(
      (
        await callAs(other.admin, `/services/orders:lookup/boxes/${b.boxId}`, {
          method: "PUT",
          body: { run: true },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await callAs(team.mentor, `/services/orders:lookup/boxes/${b.boxId}`, {
          method: "PUT",
          body: { run: false },
        })
      ).status,
    ).toBe(403);
  });

  it("are listed with what each box seems to lack", async () => {
    const team = teamUsers(newTeamId());
    const box = await pairBox(team.admin);
    await boxCall(team.teamId, box.key, "/agent/hardware", {
      method: "POST",
      body: JSON.stringify({ cups: false, gpioChips: 1, audio: ["Speaker"], network: [] }),
    });
    const { services } = await jsonAs<{
      services: { id: string; missing: Record<string, string[] | null> }[];
    }>(team.admin, "/services");
    const missing = (id: string) => services.find((s) => s.id === id)?.missing[box.boxId];
    expect(missing("shop:print")).toEqual(["cups"]);
    expect(missing("network:door-sounds")).toEqual([]);
    expect(missing("network:router")).toEqual(["two network ports"]);
  });

  it("download with the box's key", async () => {
    const team = teamUsers(newTeamId());
    const box = await pairBox(team.admin);
    const res = await boxCall(team.teamId, box.key, "/agent/services/network/download");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(BUNDLE);
    expect((await boxCall(team.teamId, box.key, "/agent/services/nope/download")).status).toBe(404);
    expect((await onTeam(team.teamId, "/agent/services/network/download")).status).toBe(401);
  });
});

describe("a box's hardware", () => {
  it("is what its agent last reported, on the Boxes page", async () => {
    const team = teamUsers(newTeamId());
    const box = await pairBox(team.admin);
    const report = { arch: "arm64", model: "Orange Pi 5", gpioChips: 5, cups: true };
    const sent = await boxCall(team.teamId, box.key, "/agent/hardware", {
      method: "POST",
      body: JSON.stringify(report),
    });
    expect(sent.status).toBe(200);
    const { boxes } = await jsonAs<{ boxes: { hardware: unknown; hardwareAt: number }[] }>(
      team.admin,
      "/boxes",
    );
    expect(boxes[0].hardware).toEqual(report);
    expect(boxes[0].hardwareAt).toBeTypeOf("number");
    const bad = await boxCall(team.teamId, box.key, "/agent/hardware", {
      method: "POST",
      body: "[1, 2]",
    });
    expect(bad.status).toBe(400);
    const huge = await boxCall(team.teamId, box.key, "/agent/hardware", {
      method: "POST",
      body: JSON.stringify({ usb: "x".repeat(20_000) }),
    });
    expect(huge.status).toBe(413);
  });
});
