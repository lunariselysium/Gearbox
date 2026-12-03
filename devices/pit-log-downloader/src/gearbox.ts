// SPDX-License-Identifier: AGPL-3.0-only
// Pairing with the team's Pit on Gearbox, which the downloader needs before it does anything: it
// gives the downloader its team. On Pit's Logs page a mentor or admin gets a 6-digit code; the
// status page sends it here with the team number, and the team's Pit answers with this
// downloader's own key, which is kept in DATA_DIR/gearbox.json (readable only by this computer's
// user) and sent as `Authorization: Bearer <key>` to Pit's /api/downloader/* routes.

import * as fs from "node:fs";
import * as net from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import {
  type Program,
  type TeamUiSettings,
  teamAppUrlVia,
  teamIdFor,
  teamLabel,
  teamUiDefaults,
} from "@g3/site-config";
import { config, parsePitUrl, pitUrlFor } from "./config.ts";
import type { GearboxStatus } from "./status.ts";

export type Pairing = {
  /** FRC or FTC; a pairing saved before FTC teams is FRC. */
  program?: Program;
  teamNumber: number;
  /** The Pit it paired with. */
  pitUrl: string;
  /** Its address was typed on the pairing form: kept whatever PIT_URL and --dev say. */
  chosenUrl?: boolean;
  id: number;
  name: string;
  key: string;
  pairedAt: number;
};

const kPairingFile = path.join(config.dataDir, "gearbox.json");
/** The team's appearance as Pit last gave it, for when this computer is offline. */
const kAppearanceFile = path.join(config.dataDir, "appearance.json");
const kAppearanceMaxAgeMs = 60_000;
const kTimeoutMs = 10_000;

// Node tries each of a host's addresses for only 250 ms before the next one. On a pit or school
// network with no IPv6 and a slow first connect, every address fails and Gearbox looks offline
// while a browser reaches it fine. Give each address 2 seconds instead.
net.setDefaultAutoSelectFamilyAttemptTimeout(2_000);

let pairing: Pairing | null = load();
/** The logs Pit has ("<event>/<name>"), from the last time it was asked; null until then. */
let inPit: Set<string> | null = null;
let connection: GearboxStatus["connection"] = null;
let checkedAt: number | null = null;

function load(): Pairing | null {
  try {
    const saved = JSON.parse(fs.readFileSync(kPairingFile, "utf8")) as Pairing;
    if (!saved.key || !saved.teamNumber || !saved.pitUrl) return null;
    // Paired before Pit moved to its path on the team's address (1648-pit.… → 1648.…/pit).
    saved.pitUrl = parsePitUrl(saved.pitUrl) ?? saved.pitUrl;
    // Paired with another Pit than the one it's now set to use (PIT_URL, --dev): pair again.
    if (!saved.chosenUrl && saved.pitUrl !== pitUrlFor(pairedTeamId(saved))) return null;
    return saved;
  } catch {
    return null;
  }
}

function save(next: Pairing | null) {
  pairing = next;
  if (next) {
    fs.mkdirSync(config.dataDir, { recursive: true });
    fs.writeFileSync(kPairingFile, JSON.stringify(next, null, 2), { mode: 0o600 });
  } else {
    fs.rmSync(kPairingFile, { force: true });
    inPit = null;
  }
}

/** The pairing, while there is one: the downloader does nothing without it. */
export const currentPairing = () => pairing;

/** A pairing's team id ("frc1648", "ftc12345"). */
export const pairedTeamId = (p: Pairing) => teamIdFor(p.program ?? "frc", p.teamNumber);

/**
 * A request to Pit's API, with this downloader's key when it has one: the Pit it's paired with,
 * else `pitUrl`.
 */
function pit(pitUrl: string, apiPath: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  if (pairing) headers.set("Authorization", `Bearer ${pairing.key}`);
  if (init.body && !headers.has("Content-Type")) {
    headers.set(
      "Content-Type",
      typeof init.body === "string" ? "application/json" : "application/octet-stream",
    );
  }
  return fetch(`${pairing?.pitUrl ?? pitUrl}/api${apiPath}`, {
    ...init,
    headers,
    signal: AbortSignal.timeout(init.body && typeof init.body !== "string" ? 120_000 : kTimeoutMs),
  });
}

/** The name it pairs under unless one is given: this computer's. */
export const defaultName = () => os.hostname().slice(0, 60) || "Pit computer";

export function gearboxStatus(): GearboxStatus {
  return {
    paired: pairing
      ? {
          teamNumber: pairing.teamNumber,
          program: pairing.program ?? "frc",
          teamLabel: teamLabel(pairedTeamId(pairing)),
          pitUrl: pairing.pitUrl,
          usual: pairing.pitUrl === teamAppUrlVia(undefined, pairedTeamId(pairing), "pit"),
          name: pairing.name,
          pairedAt: pairing.pairedAt,
        }
      : null,
    // The pairing form's hint for another address.
    usualPitUrl: pitUrlFor("<team>"),
    // Shown on the pairing screen when it isn't the team's usual Pit on Gearbox.
    pitUrl: config.pitUrl ?? (config.devGateway ? pitUrlFor("<team>") : null),
    connection,
    checkedAt,
    defaultName: defaultName(),
  };
}

/** Asks Pit whether the key still works. Pit having removed it unpairs this side too. */
export async function checkGearbox(): Promise<void> {
  if (!pairing) return;
  try {
    const res = await pit(pairing.pitUrl, "/downloader/me");
    checkedAt = Date.now();
    if (res.status === 401) {
      save(null);
      connection = "removed";
    } else {
      connection = res.ok ? "ok" : "unreachable";
    }
  } catch {
    checkedAt = Date.now();
    connection = "unreachable";
  }
}

export class PairingError extends Error {}

/** Pairs with the team's Pit: at `chosenUrl` when one was typed, else its usual address. */
export async function pairWithGearbox(
  program: Program,
  teamNumber: number,
  code: string,
  name: string,
  chosenUrl: string | null,
) {
  const teamId = teamIdFor(program, teamNumber);
  const pitUrl = chosenUrl ?? pitUrlFor(teamId);
  let res: Response;
  try {
    res = await pit(pitUrl, "/downloaders/pair", {
      method: "POST",
      body: JSON.stringify({ code, name: name.trim() || defaultName() }),
    });
  } catch (error) {
    console.warn(`[gearbox] couldn't reach ${pitUrl}:`, (error as Error).cause ?? error);
    throw new PairingError(`Couldn't reach Gearbox at ${pitUrl}. Check the internet connection.`);
  }
  const body = (await res.json().catch(() => null)) as {
    id?: number;
    name?: string;
    key?: string;
    error?: string;
  } | null;
  if (res.status === 404) {
    throw new PairingError(
      chosenUrl
        ? `There's no Pit at ${pitUrl}. Check the address.`
        : `Gearbox has no Pit for ${teamLabel(teamId)}. Check the program and team number.`,
    );
  }
  if (!res.ok || !body?.key || typeof body.id !== "number") {
    throw new PairingError(body?.error ?? `Gearbox answered ${res.status}.`);
  }
  save({
    program,
    teamNumber,
    pitUrl,
    ...(chosenUrl ? { chosenUrl: true } : {}),
    id: body.id,
    name: body.name ?? name,
    key: body.key,
    pairedAt: Date.now(),
  });
  connection = "ok";
  checkedAt = Date.now();
}

let appearance: { teamId: string; settings: TeamUiSettings; fetchedAt: number } | null = null;

/**
 * The paired team's appearance (Team Appearance on Gearbox), for the status page: from its Pit
 * at most once a minute, else as it was last fetched (kept in DATA_DIR), else the team's
 * defaults. Null before pairing.
 */
export async function teamAppearance(): Promise<TeamUiSettings | null> {
  if (!pairing) return null;
  const teamId = pairedTeamId(pairing);
  if (appearance?.teamId === teamId && Date.now() - appearance.fetchedAt < kAppearanceMaxAgeMs) {
    return appearance.settings;
  }
  try {
    const res = await pit(pairing.pitUrl, "/downloader/team-ui");
    if (res.ok) {
      appearance = {
        teamId,
        settings: (await res.json()) as TeamUiSettings,
        fetchedAt: Date.now(),
      };
      fs.writeFileSync(kAppearanceFile, JSON.stringify(appearance));
      return appearance.settings;
    }
  } catch {
    // Offline: the copy kept below.
  }
  try {
    const saved = JSON.parse(fs.readFileSync(kAppearanceFile, "utf8")) as typeof appearance;
    if (saved?.teamId === teamId) return saved.settings;
  } catch {
    // None kept yet.
  }
  return teamUiDefaults(teamId);
}

/** A log ready for Pit: gzipped, and what Pit lists about it. */
export type LogUpload = {
  event: string;
  name: string;
  matchType: "q" | "e" | "p";
  matchNumber: number;
  /** The gzipped .wpilog. */
  gzipped: Buffer;
  /** The .wpilog's own bytes. */
  rawSize: number;
  trimmed: boolean;
};

/**
 * Why Pit didn't take a log: it's full and keeps what it has, the log is over its limit, or Pit
 * already has another copy of it (a different size), which it won't replace on its own.
 */
export class UploadRefused extends Error {
  readonly reason: "full" | "too_big" | "already_saved";
  constructor(message: string, reason: "full" | "too_big" | "already_saved") {
    super(message);
    this.reason = reason;
  }
}

/**
 * Uploads a gzipped log to the team's Pit, in parts (Pit says how big), unless Pit already has it.
 * Throws UploadRefused when Pit won't take it, or an Error when it can't; a key Pit removed
 * unpairs this side first.
 */
export async function uploadLog(log: LogUpload): Promise<"uploaded" | "already there"> {
  if (!pairing) throw new Error("Not paired with Gearbox.");
  const { pitUrl } = pairing;
  const expectOk = async (res: Response) => {
    if (res.status === 401) {
      save(null);
      connection = "removed";
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: string; code?: string } | null;
      const message = body?.error ?? `Gearbox answered ${res.status}.`;
      if (body?.code === "full" || body?.code === "too_big" || body?.code === "already_saved") {
        throw new UploadRefused(message, body.code);
      }
      throw new Error(message);
    }
    return res.json();
  };

  const { gzipped, ...meta } = log;
  const started = (await expectOk(
    await pit(pitUrl, "/downloader/logs", {
      method: "POST",
      body: JSON.stringify({ ...meta, size: gzipped.length }),
    }),
  )) as { id: number; exists: boolean; partSize?: number };
  if (started.exists) return "already there";

  const partSize = started.partSize ?? 10 * 1024 * 1024;
  const parts: { partNumber: number; etag: string }[] = [];
  for (let offset = 0, part = 1; offset < gzipped.length; offset += partSize, part++) {
    parts.push(
      (await expectOk(
        await pit(pitUrl, `/downloader/logs/${started.id}/parts/${part}`, {
          method: "PUT",
          body: gzipped.subarray(offset, offset + partSize),
        }),
      )) as { partNumber: number; etag: string },
    );
  }
  await expectOk(
    await pit(pitUrl, `/downloader/logs/${started.id}/complete`, {
      method: "POST",
      body: JSON.stringify({ parts }),
    }),
  );
  return "uploaded";
}

/** Deletes a log from the team's Pit (gone already counts as done). Throws when it can't. */
export async function deleteFromGearbox(event: string, name: string): Promise<void> {
  if (!pairing) throw new Error("Not paired with Gearbox.");
  let res: Response;
  try {
    res = await pit(
      pairing.pitUrl,
      `/downloader/logs/${encodeURIComponent(event)}/${encodeURIComponent(name)}`,
      { method: "DELETE" },
    );
  } catch {
    throw new Error("Couldn't reach Gearbox. Check the internet connection.");
  }
  if (res.status === 401) {
    save(null);
    connection = "removed";
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? `Gearbox answered ${res.status}.`);
  }
}

/** Forgets the pairing, and tells Pit to remove this downloader when it can. */
export async function unpairFromGearbox(): Promise<void> {
  if (pairing) await pit(pairing.pitUrl, "/downloader/me", { method: "DELETE" }).catch(() => null);
  save(null);
  connection = null;
  checkedAt = null;
  appearance = null;
  fs.rmSync(kAppearanceFile, { force: true });
}

/** What this downloader is doing, as it tells Pit (Pit's Logs page and Monitor show it). */
export type ReportedStatus = {
  robot: boolean;
  rioReachable: boolean | null;
  copying: number;
  uploading: string | null;
  pendingUpload: number;
  version: string;
};

/** Tells Pit what it's doing. Nothing happens when Pit can't be reached; it's sent again soon. */
export async function reportStatus(status: ReportedStatus): Promise<void> {
  if (!pairing) return;
  await pit(pairing.pitUrl, "/downloader/status", {
    method: "POST",
    body: JSON.stringify(status),
  }).catch(() => null);
}

const pitKey = (event: string, name: string) => `${event}/${name}`;

/** Whether Pit has this log, as of the last time it was asked; null when that isn't known. */
export const inGearbox = (event: string, name: string) =>
  inPit ? inPit.has(pitKey(event, name)) : null;

/** Notes a log Pit now has, or no longer has, without asking it again. */
export function noteInGearbox(event: string, name: string, has: boolean) {
  if (!inPit) return;
  if (has) inPit.add(pitKey(event, name));
  else inPit.delete(pitKey(event, name));
}

/** Asks Pit which logs it has, so the page's "In Gearbox" stays true when one is deleted there. */
export async function refreshGearboxLogs(): Promise<void> {
  if (!pairing) {
    inPit = null;
    return;
  }
  try {
    const res = await pit(pairing.pitUrl, "/downloader/logs");
    if (!res.ok) return;
    const body = (await res.json()) as { logs: { event: string; name: string }[] };
    inPit = new Set(body.logs.map((log) => pitKey(log.event, log.name)));
  } catch {
    // Offline: what it last knew stands.
  }
}
