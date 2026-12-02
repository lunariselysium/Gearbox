// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "bun:test";
import { workerUrlOf } from "./config";

describe("workerUrlOf", () => {
  it("moves an old, team-first address to the app-first one", () => {
    expect(workerUrlOf("https://1648-edge.frcgearbox.com/api/")).toBe(
      "https://edge-1648.frcgearbox.com/api",
    );
    expect(workerUrlOf("https://ftc12345-edge.frcgearbox.com/api")).toBe(
      "https://edge-ftc12345.frcgearbox.com/api",
    );
    expect(workerUrlOf("https://1648-edge-dev.g3robotics.com/api")).toBe(
      "https://edge-1648-dev.g3robotics.com/api",
    );
    expect(workerUrlOf("http://1648-edge.gearbox.localhost:8796/api")).toBe(
      "http://edge-1648.gearbox.localhost:8796/api",
    );
  });

  it("leaves any other address as it is, without a trailing slash", () => {
    for (const url of [
      "https://edge-1648.frcgearbox.com/api",
      "http://localhost:8793",
      "https://example.org/api",
    ]) {
      expect(workerUrlOf(`${url}/`)).toBe(url);
    }
  });
});
