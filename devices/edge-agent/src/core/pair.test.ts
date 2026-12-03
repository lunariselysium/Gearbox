// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "bun:test";
import { DEFAULT_ENV_PATH, parsePairArgs, setEnvValues } from "./pair";

describe("setEnvValues", () => {
  it("replaces a value in place and keeps the rest", () => {
    const text = "# The box's key\nEDGE_AGENT_KEY=replace-me\nEDGE_LAN_IF=lan0\n";
    expect(setEnvValues(text, { EDGE_AGENT_KEY: "edge_new" })).toBe(
      "# The box's key\nEDGE_AGENT_KEY=edge_new\nEDGE_LAN_IF=lan0\n",
    );
  });

  it("adds values that aren't there, and starts a missing file", () => {
    expect(setEnvValues("EDGE_LAN_IF=lan0", { EDGE_WORKER_URL: "https://x/api" })).toBe(
      "EDGE_LAN_IF=lan0\nEDGE_WORKER_URL=https://x/api\n",
    );
    expect(setEnvValues("", { EDGE_AGENT_KEY: "k" })).toBe("EDGE_AGENT_KEY=k\n");
  });

  it("leaves commented-out lines alone", () => {
    expect(setEnvValues("#EDGE_AGENT_KEY=old\n", { EDGE_AGENT_KEY: "k" })).toBe(
      "#EDGE_AGENT_KEY=old\nEDGE_AGENT_KEY=k\n",
    );
  });
});

describe("parsePairArgs", () => {
  const url = "http://1648.gearbox.localhost:8796/edge/api";
  it("takes the address and the code, with agent.env by default", () => {
    expect(parsePairArgs([url, "D37J-SUMT"])).toEqual({
      url,
      code: "D37J-SUMT",
      envPath: DEFAULT_ENV_PATH,
    });
  });

  it("takes --env anywhere", () => {
    const want = { url, code: "D37J-SUMT", envPath: "mock.env" };
    expect(parsePairArgs(["--env", "mock.env", url, "D37J-SUMT"])).toEqual(want);
    expect(parsePairArgs([url, "D37J-SUMT", "--env", "mock.env"])).toEqual(want);
  });

  it("refuses anything else", () => {
    expect(parsePairArgs([])).toBeNull();
    expect(parsePairArgs(["D37J-SUMT", url])).toBeNull();
    expect(parsePairArgs([url])).toBeNull();
    expect(parsePairArgs([url, "D37J-SUMT", "extra"])).toBeNull();
    expect(parsePairArgs([url, "D37J-SUMT", "--env"])).toBeNull();
  });
});
