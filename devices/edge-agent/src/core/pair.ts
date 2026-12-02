// SPDX-License-Identifier: AGPL-3.0-only
import {
  closeSync,
  existsSync,
  fsyncSync,
  openSync,
  readFileSync,
  renameSync,
  writeSync,
} from "node:fs";
import { workerUrlOf } from "./config";

// `g3-edge-agent pair <api-url> <code>`: trades a pairing code (made on the Edge app's Boxes page)
// for this box's key, on the team's own address, and writes the key and address into agent.env.
// Run as root, before restarting the agent.

export const DEFAULT_ENV_PATH = "/etc/g3-edge/agent.env";

const USAGE = `Usage: g3-edge-agent pair <api-url> <code> [--env ${DEFAULT_ENV_PATH}]
  <api-url>  your team's Edge address with /api, as the Boxes page shows it
  <code>     the pairing code from the Boxes page`;

/** Sets each `NAME=value` line in an env file's text, replacing it or adding it at the end. */
export function setEnvValues(text: string, values: Record<string, string>) {
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  for (const [name, value] of Object.entries(values)) {
    const line = `${name}=${value}`;
    const at = lines.findIndex((l) => l.startsWith(`${name}=`));
    if (at === -1) lines.push(line);
    else lines[at] = line;
  }
  return `${lines.join("\n")}\n`;
}

/**
 * Writes a file so a power cut leaves the old one or the new one, never an empty one: a temporary
 * file, synced, then renamed over it. Only root can read it (it holds the key).
 */
function writeDurably(path: string, text: string) {
  const temp = `${path}.pairing`;
  const fd = openSync(temp, "w", 0o600);
  try {
    writeSync(fd, text);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(temp, path);
}

/** `<api-url> <code> [--env <path>]`, the options anywhere; null if that's not what was given. */
export function parsePairArgs(args: string[]) {
  const envAt = args.indexOf("--env");
  const envPath = envAt === -1 ? DEFAULT_ENV_PATH : args[envAt + 1];
  const rest = envAt === -1 ? args : args.filter((_, i) => i !== envAt && i !== envAt + 1);
  const [url, code] = rest;
  if (rest.length !== 2 || !url || !code || !envPath || !/^https?:\/\//.test(url)) return null;
  return { url, code, envPath };
}

export async function pair(args: string[]): Promise<number> {
  const parsed = parsePairArgs(args);
  if (!parsed) {
    console.error(USAGE);
    return 2;
  }
  const { url, code, envPath } = parsed;
  const workerUrl = workerUrlOf(url);
  let res: Response;
  try {
    res = await fetch(`${workerUrl}/agent/pair`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
    });
  } catch (err) {
    console.error(`Couldn't reach ${workerUrl}: ${err instanceof Error ? err.message : err}`);
    return 1;
  }
  const body = (await res.json().catch(() => ({}))) as {
    error?: string;
    key?: string;
    name?: string;
  };
  if (res.status !== 201 || !body.key) {
    console.error(body.error ?? `Pairing failed (HTTP ${res.status}).`);
    return 1;
  }
  const current = existsSync(envPath) ? readFileSync(envPath, "utf8") : "";
  writeDurably(
    envPath,
    setEnvValues(current, { EDGE_WORKER_URL: workerUrl, EDGE_AGENT_KEY: body.key }),
  );
  console.log(`Paired as ${body.name}. Its key is in ${envPath}.`);
  console.log("Now restart the agent: sudo systemctl restart g3-edge-agent");
  return 0;
}
