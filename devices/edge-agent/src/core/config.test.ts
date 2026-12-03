// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "bun:test";
import { workerUrlOf } from "./config";

describe("workerUrlOf", () => {
  it("moves an old one-host-per-app address to its path on the team.s", () => {
    expect(workerUrlOf("https://1648-edge.frcgearbox.com/api/")).toBe(
      "https://1648.frcgearbox.com/edge/api",
    );
    expect(workerUrlOf("https://ftc12345-edge.frcgearbox.com/api")).toBe(
      "https://ftc12345.frcgearbox.com/edge/api",
    );
    expect(workerUrlOf("https://1648-edge-dev.g3robotics.com/api")).toBe(
      "https://1648-dev.g3robotics.com/edge/api",
    );
    expect(workerUrlOf("http://1648-edge.gearbox.localhost:8796/api")).toBe(
      "http://1648.gearbox.localhost:8796/edge/api",
    );
  });

  it("leaves any other address as it is, without a trailing slash", () => {
    for (const url of [
      "https://1648.frcgearbox.com/edge/api",
      "http://localhost:8793",
      "https://example.org/api",
    ]) {
      expect(workerUrlOf(`${url}/`)).toBe(url);
    }
  });
});
