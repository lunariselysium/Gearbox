// SPDX-License-Identifier: AGPL-3.0-only
import { site, teamOriginVia } from "@g3/site-config";
import { describe, expect, it, vi } from "vitest";
import worker, { type Env } from "../src/index";
import { type RateLimitEnv, checkRateLimit } from "../src/rate-limit";

function limiters() {
  return Object.fromEntries(
    [
      "REQUEST_LIMITER",
      "API_LIMITER",
      "WRITE_LIMITER",
      "EXPENSIVE_LIMITER",
      "API_BUDGET_LIMITER",
    ].map((name) => [name, { limit: vi.fn().mockResolvedValue({ success: true }) }]),
  ) as unknown as RateLimitEnv;
}
/** A request on team 1648's address: `path` names the app (/orders/api/…). */
const request = (path: string, method = "GET") =>
  new Request(`${teamOriginVia(undefined, "frc1648")}${path}`, {
    method,
    headers: { "CF-Connecting-IP": "203.0.113.42", "X-Forwarded-For": "spoofed" },
  });

describe("gateway rate limits", () => {
  it("applies the expensive-request limit to storage policy changes and season tools", async () => {
    for (const path of [
      "/platform/api/team/seasons/scouting?year=2024",
      "/id/api/admin/team/storage-policy",
      "/platform/api/team/seasons/scouting/exports/id/0/archive",
      "/platform/api/team/seasons/scouting/exports/id/0/reset",
    ]) {
      const env = limiters();
      await checkRateLimit(request(path, "POST"), env);
      expect(env.EXPENSIVE_LIMITER.limit).toHaveBeenCalledWith({ key: "203.0.113.42" });
    }
  });
  it("limits pages as well as APIs, before accessing downstream services", async () => {
    const env = limiters();
    vi.mocked(env.REQUEST_LIMITER.limit).mockResolvedValue({ success: false });
    for (const path of ["/", "/orders/icon-192.png", "/orders/api/requests"]) {
      const res = await worker.fetch(request(path), env as Env);
      expect(res.status).toBe(429);
      expect(res.headers.get("Retry-After")).toBe("60");
      expect(res.headers.get("Cache-Control")).toBe("no-store");
    }
    expect(env.API_LIMITER.limit).not.toHaveBeenCalled();
  });

  it("uses the trusted IP across paths, hosts, cookies and queries", async () => {
    const env = limiters();
    await checkRateLimit(request("/orders/api/lookup?url=one"), env);
    await checkRateLimit(
      new Request(`${teamOriginVia(undefined, "frc4242")}/orders/api/lookup?url=two`, {
        headers: { "CF-Connecting-IP": "203.0.113.42", Cookie: "g3_session=rotated" },
      }),
      env,
    );
    // An old address's call to another app, before it's redirected.
    await checkRateLimit(
      new Request(`https://4242-shop.${site.platformDomain}/api/~orders/lookup?url=three`, {
        headers: { "CF-Connecting-IP": "203.0.113.42" },
      }),
      env,
    );
    for (const n of [1, 2, 3]) {
      expect(env.EXPENSIVE_LIMITER.limit).toHaveBeenNthCalledWith(n, { key: "203.0.113.42" });
    }
    expect(env.API_BUDGET_LIMITER.limit).toHaveBeenCalledWith({ key: "all-api" });
  });

  it("applies write limits to every mutating method, including aliases", async () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      const env = limiters();
      vi.mocked(env.WRITE_LIMITER.limit).mockResolvedValue({ success: false });
      expect((await checkRateLimit(request("/shop/api/parts", method), env))?.status).toBe(429);
    }
  });

  it("uses the costly-route limit for storage counts and bulk downloads", async () => {
    for (const path of [
      "/platform/api/team/storage",
      "/platform/api/team/storage/shop/archive",
      "/platform/api/team/storage/pit/download?key=test",
    ]) {
      const env = limiters();
      vi.mocked(env.EXPENSIVE_LIMITER.limit).mockResolvedValue({ success: false });
      expect((await checkRateLimit(request(path), env))?.status).toBe(429);
    }
  });

  it("allows ordinary reads without spending write or expensive quotas", async () => {
    const env = limiters();
    expect(await checkRateLimit(request("/id/api/auth/me"), env)).toBeNull();
    expect(env.WRITE_LIMITER.limit).not.toHaveBeenCalled();
    expect(env.EXPENSIVE_LIMITER.limit).not.toHaveBeenCalled();
  });

  it("rejects distributed traffic when the shared API budget is exhausted", async () => {
    const env = limiters();
    vi.mocked(env.API_BUDGET_LIMITER.limit).mockResolvedValue({ success: false });
    expect((await checkRateLimit(request("/orders/api/requests"), env))?.status).toBe(429);
  });

  it("fails closed on a missing or unavailable limiter", async () => {
    const env = limiters();
    vi.mocked(env.REQUEST_LIMITER.limit).mockRejectedValue(new Error("unavailable"));
    expect((await worker.fetch(request("/orders/api/requests"), env as Env)).status).toBe(503);
    expect((await worker.fetch(request("/"), {} as Env)).status).toBe(503);
  });
});
