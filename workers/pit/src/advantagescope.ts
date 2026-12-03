// SPDX-License-Identifier: AGPL-3.0-only
import {
  STORAGE_CLEANUP_RATIO,
  inTeam,
  logTeamChange,
  notifyStorageCleanup,
  notifyStorageUsage,
  requestTeamId,
  requireAuth,
  requireMentor,
  storageCleanupTime,
  teamStorageMode,
  withTeam,
  withTeamStorageLock,
} from "@g3/auth";
import { teamAppUrlVia } from "@g3/site-config";
import { asc, eq, inArray } from "drizzle-orm";
import { Hono } from "hono";
import { createDb } from "./db";
import { matchLogs, scopeAssets, scopeSettings } from "./db/schema";
import { multipartFile } from "./multipart";
import type { AppEnv } from "./types";
import { type ZipEntry, ZipError, readZip } from "./unzip";

// AdvantageScope Lite, served by Pit at /scope/ (built from vendor/advantagescope with
// apps/pit/advantagescope/gearbox.patch). These are the routes its Python server answers on a
// robot, at /api/scope: the team's match logs (./match-logs.ts) as its log folder, the team's
// uploaded assets, and its preferences and layout, which are the team's, not one browser's.

/** The most settings a team keeps, and the largest one (a layout is a few KiB). */
const MAX_SETTINGS = 40;
const MAX_SETTING = 512 * 1024;
/** localStorage keys AdvantageScope Lite uses ("AdvantageScopeLite/state"). */
const SETTING_KEY = /^AdvantageScopeLite\/[A-Za-z0-9._/-]{1,80}$/;

/** The largest asset zip taken, the most a team keeps in all, and how many assets. */
export const MAX_UPLOAD = 50 * 1024 * 1024;
export const MAX_ASSET_BYTES = 100 * 1024 * 1024;
export const MAX_ASSETS = 10;
const ASSET_NAME = /^[A-Za-z0-9][A-Za-z0-9_. -]{0,99}$/;
const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9_. -]{0,99}$/;

export const scopePrefix = (teamId: string) => `pit/teams/${teamId}/scope-assets/`;
const assetKey = (teamId: string, name: string, file: string) =>
  `${scopePrefix(teamId)}${name}/${file}`;

/** A log's file name in AdvantageScope's Open Log list: "archimedes_Qual-13.wpilog". */
export const scopeLogName = (event: string, name: string) => `${event}_${name}.wpilog`;
const LOG_FILE = /^([A-Za-z0-9_-]{1,40})_((?:Qual|Elim|Prct)-\d{1,4})\.wpilog$/;

const CONTENT_TYPES: Record<string, string> = {
  glb: "model/gltf-binary",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  json: "application/json",
};

type AssetFile = { name: string; size: number };

/** Models are stored gzipped (they shrink to about a third; images are compressed already). */
const gzipped = (file: string) => file.toLowerCase().endsWith(".glb");
/** R2 takes a stream only at a known length, so a gzipped file goes up in parts this size. */
const GZIP_PART = 8 * 1024 * 1024;

const joined = (chunks: Uint8Array[], length: number) => {
  const bytes = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  return bytes;
};

/** Stores `stream` gzipped at `key`, holding at most a part of it at a time. */
async function putGzipped(bucket: R2Bucket, key: string, stream: ReadableStream<Uint8Array>) {
  const httpMetadata = { contentEncoding: "gzip" };
  // Typed for the page's typecheck too, whose DOM streams type CompressionStream another way.
  const gzip = new CompressionStream("gzip") as unknown as TransformStream<Uint8Array, Uint8Array>;
  const reader = stream.pipeThrough(gzip).getReader();
  let chunks: Uint8Array[] = [];
  let held = 0;
  let upload: R2MultipartUpload | null = null;
  const parts: R2UploadedPart[] = [];
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (value) {
        chunks.push(value);
        held += value.length;
      }
      // Every part but the last is the same size.
      while (held >= GZIP_PART || (done && upload && held > 0)) {
        const bytes = joined(chunks, held);
        const size = Math.min(GZIP_PART, held);
        upload ??= await bucket.createMultipartUpload(key, { httpMetadata });
        parts.push(await upload.uploadPart(parts.length + 1, bytes.slice(0, size)));
        chunks = [bytes.slice(size)];
        held -= size;
      }
      if (done) break;
    }
    if (upload) await upload.complete(parts);
    else await bucket.put(key, joined(chunks, held), { httpMetadata });
  } catch (err) {
    await upload?.abort().catch(() => {});
    throw err;
  }
}

/** An asset the team uploaded, as Pit's Logs page lists it. */
export type ScopeAsset = { name: string; size: number; uploadedAt: number };

/** The assets in an uploaded zip: each folder holding a config.json, with the files beside it. */
async function assetsIn(zip: ZipEntry[], zipName: string) {
  // A zip of asset zips (AdvantageScope's collections) is read one level down.
  const entries: { path: string; entry: ZipEntry }[] = [];
  for (const entry of zip) {
    const path = `${zipName}/${entry.path}`;
    if (path.split("/").some((part) => part.startsWith(".") || part === "__MACOSX")) continue;
    if (entry.path.toLowerCase().endsWith(".zip")) {
      if (entry.size > MAX_UPLOAD) throw new ZipError("A zip in the zip is over 50 MB.");
      for (const inner of readZip(await entry.read())) {
        entries.push({ path: `${path.slice(0, -4)}/${inner.path}`, entry: inner });
      }
    } else {
      entries.push({ path, entry });
    }
  }
  const folders = entries
    .filter(({ path }) => path.endsWith("/config.json"))
    .map(({ path }) => path.slice(0, -"/config.json".length));
  return folders.map((folder) => ({
    name: folder.split("/").pop() ?? "",
    files: entries
      .filter(({ path }) => path.slice(0, path.lastIndexOf("/")) === folder)
      .map(({ path, entry }) => ({ name: path.slice(folder.length + 1), entry })),
  }));
}

export const scopeRoutes = new Hono<AppEnv>()
  // Signed out: the team's ID sign-in page, coming back to AdvantageScope. Only a page under
  // /scope on this team's own Pit is gone back to.
  .get("/sign-in", (c) => {
    const teamId = requestTeamId(c);
    const gateway = c.env.LOCAL_GATEWAY_URL || undefined;
    const pit = teamAppUrlVia(gateway, teamId, "pit");
    const base = new URL(pit).pathname.replace(/\/$/, "");
    let path = "/scope/";
    try {
      const back = new URL(c.req.query("return") ?? "");
      const inPit = back.pathname.startsWith(`${base}/scope/`)
        ? back.pathname.slice(base.length)
        : "";
      if (inPit) path = inPit + back.search;
    } catch {}
    const returnTo = pit + path;
    return c.redirect(
      `${teamAppUrlVia(gateway, teamId, "id")}/login?redirect=${encodeURIComponent(returnTo)}`,
    );
  })

  // The team's preferences and layout, by localStorage key.
  .get("/settings", requireAuth, async (c) => {
    const rows = await createDb(c.env.PIT_DB)
      .select({ key: scopeSettings.key, value: scopeSettings.value })
      .from(scopeSettings)
      .where(inTeam(scopeSettings, c.get("teamId")));
    return c.json({ settings: Object.fromEntries(rows.map((row) => [row.key, row.value])) });
  })

  // Anyone signed in changes them, as they use AdvantageScope: the last save wins.
  .put("/settings", requireAuth, async (c) => {
    const body = (await c.req.json().catch(() => null)) as { settings?: unknown } | null;
    const changes = body?.settings;
    if (!changes || typeof changes !== "object" || Array.isArray(changes)) {
      return c.json({ error: "No settings." }, 400);
    }
    const entries = Object.entries(changes as Record<string, unknown>);
    if (entries.length === 0) return c.json({ ok: true });
    for (const [key, value] of entries) {
      if (!SETTING_KEY.test(key) || typeof value !== "string" || value.length > MAX_SETTING) {
        return c.json({ error: "Not a setting AdvantageScope keeps." }, 400);
      }
    }
    const db = createDb(c.env.PIT_DB);
    const teamId = c.get("teamId");
    const existing = await db
      .select({ key: scopeSettings.key })
      .from(scopeSettings)
      .where(inTeam(scopeSettings, teamId));
    const keys = new Set([...existing.map((row) => row.key), ...entries.map(([key]) => key)]);
    if (keys.size > MAX_SETTINGS) return c.json({ error: "Too many settings." }, 400);
    const now = Date.now();
    const userId = c.get("userId");
    await db.batch(
      entries.map(([key, value]) =>
        db
          .insert(scopeSettings)
          .values(
            withTeam(teamId, { key, value: value as string, updatedBy: userId, updatedAt: now }),
          )
          .onConflictDoUpdate({
            target: [scopeSettings.teamId, scopeSettings.key],
            set: { value: value as string, updatedBy: userId, updatedAt: now },
          }),
      ) as [never, ...never[]],
    );
    return c.json({ ok: true });
  })

  // Open Log: the team's match logs, whatever folder AdvantageScope asks for.
  .get("/logs", requireAuth, async (c) => {
    const logs = await createDb(c.env.PIT_DB)
      .select({
        event: matchLogs.event,
        name: matchLogs.name,
        size: matchLogs.size,
        rawSize: matchLogs.rawSize,
      })
      .from(matchLogs)
      .where(inTeam(matchLogs, c.get("teamId"), eq(matchLogs.status, "stored")));
    return c.json(
      logs.map((log) => ({
        name: scopeLogName(log.event, log.name),
        size: log.rawSize ?? log.size,
      })),
    );
  })

  // One log as a .wpilog: stored gzipped, so the browser unzips it as it downloads. Pit's service
  // worker asks for it as stored (X-Gearbox-Raw), to keep it gzipped on the device, and checks
  // the copy it has by its ETag: a log's row, which a log uploaded again doesn't keep.
  .get("/logs/:file", requireAuth, async (c) => {
    const match = LOG_FILE.exec(c.req.param("file"));
    const log = match
      ? await createDb(c.env.PIT_DB)
          .select({ id: matchLogs.id, r2Key: matchLogs.r2Key })
          .from(matchLogs)
          .where(
            inTeam(
              matchLogs,
              c.get("teamId"),
              eq(matchLogs.status, "stored"),
              eq(matchLogs.event, match[1]),
              eq(matchLogs.name, match[2]),
            ),
          )
          .get()
      : undefined;
    if (!log) return c.json({ error: "Log not found." }, 404);
    const etag = `"log-${log.id}"`;
    if (c.req.header("If-None-Match") === etag) {
      return new Response(null, { status: 304, headers: { ETag: etag } });
    }
    const object = await c.env.LOGS.get(log.r2Key);
    if (!object) return c.json({ error: "Log not found." }, 404);
    const raw = c.req.header("X-Gearbox-Raw") === "gzip";
    return new Response(object.body, {
      encodeBody: "manual",
      headers: {
        ETag: etag,
        "Cache-Control": "private, no-cache",
        ...(raw
          ? { "Content-Type": "application/gzip" }
          : { "Content-Type": "application/octet-stream", "Content-Encoding": "gzip" }),
        "Content-Length": String(object.size),
      },
    });
  })

  // The team's assets in AdvantageScope's index: each file's path, with config.json's contents.
  .get("/assets", requireAuth, async (c) => {
    const rows = await createDb(c.env.PIT_DB)
      .select()
      .from(scopeAssets)
      .where(inTeam(scopeAssets, c.get("teamId")));
    // Each other file's value is its version (AdvantageScope reads only config.json's), which Pit's
    // service worker keeps its saved copy by (apps/pit/public/scope-cache.js).
    const index: Record<string, unknown> = {};
    for (const row of rows) {
      for (const file of JSON.parse(row.files) as AssetFile[]) {
        index[`${row.name}/${file.name}`] =
          file.name === "config.json" ? JSON.parse(row.config) : `${row.uploadedAt}-${file.size}`;
      }
    }
    return c.json(index);
  })

  // For Pit's Logs page: what the team uploaded, and whether this person may change it.
  .get("/asset-list", requireAuth, async (c) => {
    const assets: ScopeAsset[] = await createDb(c.env.PIT_DB)
      .select({
        name: scopeAssets.name,
        size: scopeAssets.size,
        uploadedAt: scopeAssets.uploadedAt,
      })
      .from(scopeAssets)
      .where(inTeam(scopeAssets, c.get("teamId")))
      .orderBy(asc(scopeAssets.name));
    return c.json({
      assets,
      canManage: c.get("userIsMentor") || c.get("userIsAdmin"),
      limit: MAX_ASSET_BYTES,
    });
  })

  .get("/assets/:name/:file", requireAuth, async (c) => {
    const name = c.req.param("name");
    const file = c.req.param("file");
    const row = await createDb(c.env.PIT_DB)
      .select({ files: scopeAssets.files })
      .from(scopeAssets)
      .where(inTeam(scopeAssets, c.get("teamId"), eq(scopeAssets.name, name)))
      .get();
    const listed = row && (JSON.parse(row.files) as AssetFile[]).some((f) => f.name === file);
    const object = listed
      ? await c.env.LOGS.get(assetKey(c.get("teamId"), name, file), { onlyIf: c.req.raw.headers })
      : null;
    if (!object) return c.json({ error: "Asset not found." }, 404);
    const headers: Record<string, string> = {
      ETag: object.httpEtag,
      "Cache-Control": "private, no-cache",
      "Content-Type":
        CONTENT_TYPES[file.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream",
    };
    // Unchanged since the browser last had it.
    if (!("body" in object)) return new Response(null, { status: 304, headers });
    // Stored gzipped (a model, uploaded since models are): the browser unzips it as it downloads.
    if (object.httpMetadata?.contentEncoding === "gzip") {
      headers["Content-Encoding"] = "gzip";
      headers["Content-Length"] = String(object.size);
      return new Response((object as R2ObjectBody).body, { encodeBody: "manual", headers });
    }
    return new Response((object as R2ObjectBody).body, { headers });
  })

  // Upload Asset: a zip of one asset, or of several (each a folder or a zip of its own). An asset
  // with a name the team has replaces it. Mentors and admins only: everyone sees them.
  .post("/assets", requireMentor, async (c) => {
    // The zip is held once, as the request's body: up to MAX_UPLOAD, and nothing unzipped is
    // held whole (each file is checked, then streamed to R2), so it stays in a Worker's memory.
    if (Number(c.req.header("Content-Length") ?? 0) > MAX_UPLOAD + 64 * 1024) {
      return c.json({ error: "The zip is over 50 MB." }, 413);
    }
    const upload = multipartFile(
      new Uint8Array(await c.req.arrayBuffer()),
      c.req.header("Content-Type") ?? "",
      "file",
    );
    if (!upload || !upload.name.toLowerCase().endsWith(".zip")) {
      return c.json({ error: "Uploaded asset must be a zip." }, 400);
    }
    if (upload.bytes.length > MAX_UPLOAD) {
      return c.json({ error: "The zip is over 50 MB." }, 413);
    }
    let found: Awaited<ReturnType<typeof assetsIn>>;
    try {
      found = await assetsIn(readZip(upload.bytes), upload.name.slice(0, -4));
    } catch (err) {
      if (err instanceof ZipError) return c.json({ error: err.message }, 400);
      throw err;
    }
    if (found.length === 0) return c.json({ error: "The zip has no asset (no config.json)." }, 400);
    for (const asset of found) {
      if (!ASSET_NAME.test(asset.name) || asset.files.some((f) => !FILE_NAME.test(f.name))) {
        return c.json({ error: `"${asset.name}" isn't a name an asset can have.` }, 400);
      }
    }

    const db = createDb(c.env.PIT_DB);
    const teamId = c.get("teamId");
    return withTeamStorageLock(c.env.PIT_DB, teamId, async () => {
      const existing = await db
        .select({
          name: scopeAssets.name,
          size: scopeAssets.size,
          files: scopeAssets.files,
          uploadedAt: scopeAssets.uploadedAt,
        })
        .from(scopeAssets)
        .where(inTeam(scopeAssets, teamId));
      const replaced = new Set(found.map((asset) => asset.name));
      const kept = existing
        .filter((row) => !replaced.has(row.name))
        .sort((a, b) => a.uploadedAt - b.uploadedAt || a.name.localeCompare(b.name));
      const incomingBytes = found.reduce(
        (sum, asset) => sum + asset.files.reduce((s, f) => s + f.entry.size, 0),
        0,
      );
      if (found.length > MAX_ASSETS || incomingBytes > MAX_ASSET_BYTES) {
        return c.json({ error: "One upload must fit within 100 MB and 10 assets." }, 413);
      }
      const total = kept.reduce((sum, row) => sum + row.size, 0) + incomingBytes;
      // Every file is unzipped once and checked against its stated size, and each config.json read,
      // before anything is stored, so a bad zip changes nothing.
      const configs = new Map<string, unknown>();
      try {
        for (const asset of found) {
          for (const file of asset.files) {
            if (file.name !== "config.json") {
              await file.entry.stream().pipeTo(new WritableStream());
              continue;
            }
            const text = new TextDecoder().decode(await file.entry.read());
            try {
              configs.set(asset.name, JSON.parse(text));
            } catch {
              return c.json({ error: `${asset.name}'s config.json isn't valid JSON.` }, 400);
            }
          }
        }
      } catch (err) {
        if (err instanceof ZipError) return c.json({ error: err.message }, 400);
        return c.json({ error: "The zip is damaged." }, 400);
      }

      const referenced = new Set(
        existing.flatMap((asset) =>
          (JSON.parse(asset.files) as AssetFile[]).map((file) =>
            assetKey(teamId, asset.name, file.name),
          ),
        ),
      );
      const incomingKeys = new Set(
        found.flatMap((asset) =>
          asset.files.map((file) => assetKey(teamId, asset.name, file.name)),
        ),
      );
      const listed: R2Object[] = [];
      let cursor: string | undefined;
      do {
        const page = await c.env.LOGS.list({ prefix: scopePrefix(teamId), cursor });
        listed.push(...page.objects);
        cursor = page.truncated ? page.cursor : undefined;
      } while (cursor);
      const byKey = new Map(listed.map((file) => [file.key, file]));
      const unreferenced = listed.filter(
        (file) => !referenced.has(file.key) && !incomingKeys.has(file.key),
      );
      const unknownBytes = unreferenced.reduce((sum, file) => sum + file.size, 0);
      const observedUsage = {
        bytes: existing.reduce((n, a) => n + a.size, 0) + unknownBytes,
        count: existing.length,
      };
      const incomingUsage = { bytes: total + unknownBytes, count: kept.length + found.length };
      const allowance = { bytes: MAX_ASSET_BYTES, count: MAX_ASSETS };
      const mode = await teamStorageMode(c.env, teamId);
      let projectedBytes = total + unknownBytes;
      let projectedAssets = kept.length + found.length;
      const evictedAssets: typeof existing = [];
      const evictedUnknown: R2Object[] = [];
      const candidates: { time: number; asset?: (typeof existing)[number]; file?: R2Object }[] = [];
      for (const asset of kept) {
        const files = (JSON.parse(asset.files) as AssetFile[])
          .map((file) => byKey.get(assetKey(teamId, asset.name, file.name)))
          .filter((file): file is R2Object => Boolean(file));
        // Assets are removed as a unit; use their most recent physical save for ordering.
        candidates.push({
          time: Math.max(
            storageCleanupTime(asset.uploadedAt),
            ...files.map((file) => storageCleanupTime(file.uploaded)),
          ),
          asset,
        });
      }
      for (const file of unreferenced)
        candidates.push({ time: storageCleanupTime(file.uploaded), file });
      const needsCleanup = projectedBytes > MAX_ASSET_BYTES || projectedAssets > MAX_ASSETS;
      if (needsCleanup && mode === "delete-oldest") {
        const targetBytes = Math.max(
          Math.floor(MAX_ASSET_BYTES * STORAGE_CLEANUP_RATIO),
          incomingBytes,
        );
        const targetAssets = Math.max(Math.floor(MAX_ASSETS * STORAGE_CLEANUP_RATIO), found.length);
        candidates.sort(
          (a, b) =>
            a.time - b.time ||
            (a.asset?.name ?? a.file?.key ?? "").localeCompare(b.asset?.name ?? b.file?.key ?? ""),
        );
        for (const candidate of candidates) {
          if (projectedBytes <= targetBytes && projectedAssets <= targetAssets) break;
          if (candidate.asset) {
            evictedAssets.push(candidate.asset);
            projectedAssets--;
            projectedBytes -= candidate.asset.size;
          } else if (candidate.file && projectedBytes > targetBytes) {
            evictedUnknown.push(candidate.file);
            projectedBytes -= candidate.file.size;
          }
        }
      }
      if (projectedBytes > MAX_ASSET_BYTES || projectedAssets > MAX_ASSETS) {
        await notifyStorageUsage(
          c.env,
          teamId,
          "pit",
          "assets",
          c.env.PIT_DB,
          incomingUsage,
          allowance,
          true,
          mode,
        );
        return c.json(
          {
            error:
              mode === "delete-oldest"
                ? "Asset storage is full. This upload cannot fit; review saved assets and try again."
                : "Asset storage is full. Automatic cleanup is off or unavailable; download and remove assets to make room.",
          },
          409,
        );
      }
      const cleanup = async () => {
        const removed = [
          ...evictedUnknown,
          ...evictedAssets.flatMap((asset) =>
            (JSON.parse(asset.files) as AssetFile[]).map((file) => ({
              key: assetKey(teamId, asset.name, file.name),
              size: file.size,
              uploaded: new Date(asset.uploadedAt),
            })),
          ),
        ];
        if (evictedAssets.length)
          await db.delete(scopeAssets).where(
            inTeam(
              scopeAssets,
              teamId,
              inArray(
                scopeAssets.name,
                evictedAssets.map((asset) => asset.name),
              ),
            ),
          );
        for (let offset = 0; offset < removed.length; offset += 1000)
          await c.env.LOGS.delete(removed.slice(offset, offset + 1000).map((file) => file.key));
        if (removed.length) await notifyStorageCleanup(c.env, teamId, "pit", removed, c.env.PIT_DB);
      };
      const alreadyOver =
        existing.reduce((sum, asset) => sum + asset.size, 0) + unknownBytes > MAX_ASSET_BYTES ||
        existing.length > MAX_ASSETS;
      if (alreadyOver) {
        await notifyStorageUsage(
          c.env,
          teamId,
          "pit",
          "assets",
          c.env.PIT_DB,
          incomingUsage,
          allowance,
          true,
          mode,
        );
        await cleanup();
      }
      const now = Date.now();
      const userId = c.get("userId");
      for (const asset of found) {
        const files: AssetFile[] = [];
        for (const file of asset.files) {
          const key = assetKey(teamId, asset.name, file.name);
          if (gzipped(file.name)) {
            await putGzipped(c.env.LOGS, key, file.entry.stream());
            files.push({ name: file.name, size: file.entry.size });
            continue;
          }
          // Streamed: unzipped into R2 a piece at a time, at the size checked above.
          const { readable, writable } = new FixedLengthStream(file.entry.size);
          const piping = file.entry.stream().pipeTo(writable);
          await c.env.LOGS.put(key, readable);
          await piping;
          files.push({ name: file.name, size: file.entry.size });
        }
        // Files of the version replaced that this one doesn't have.
        const before = existing.find((row) => row.name === asset.name);
        const gone = before
          ? (JSON.parse(before.files) as AssetFile[]).filter(
              (old) => !files.some((f) => f.name === old.name),
            )
          : [];
        if (gone.length) {
          await c.env.LOGS.delete(gone.map((f) => assetKey(teamId, asset.name, f.name)));
        }
        const values = {
          files: JSON.stringify(files),
          config: JSON.stringify(configs.get(asset.name)),
          size: files.reduce((sum, f) => sum + f.size, 0),
          uploadedBy: userId,
          uploadedAt: now,
        };
        await db
          .insert(scopeAssets)
          .values(withTeam(teamId, { name: asset.name, ...values }))
          .onConflictDoUpdate({ target: [scopeAssets.teamId, scopeAssets.name], set: values });
      }
      await logTeamChange(c.env, teamId, {
        userId,
        app: "pit",
        what: "AdvantageScope assets",
        changed: ["Uploaded assets"],
      });
      if (Math.max(observedUsage.bytes / MAX_ASSET_BYTES, observedUsage.count / MAX_ASSETS) < 0.85)
        await notifyStorageUsage(
          c.env,
          teamId,
          "pit",
          "assets",
          c.env.PIT_DB,
          observedUsage,
          allowance,
          false,
          mode,
        );
      await notifyStorageUsage(
        c.env,
        teamId,
        "pit",
        "assets",
        c.env.PIT_DB,
        incomingUsage,
        allowance,
        false,
        mode,
      );
      if (!alreadyOver) await cleanup();
      return c.json({ ok: true, assets: found.map((asset) => asset.name) });
    });
  })

  .delete("/assets/:name", requireMentor, async (c) => {
    const db = createDb(c.env.PIT_DB);
    const teamId = c.get("teamId");
    const name = c.req.param("name");
    const [removed] = await db
      .delete(scopeAssets)
      .where(inTeam(scopeAssets, teamId, eq(scopeAssets.name, name)))
      .returning({ files: scopeAssets.files });
    if (!removed) return c.json({ error: "Asset not found." }, 404);
    const files = JSON.parse(removed.files) as AssetFile[];
    if (files.length) await c.env.LOGS.delete(files.map((f) => assetKey(teamId, name, f.name)));
    await logTeamChange(c.env, teamId, {
      userId: c.get("userId"),
      app: "pit",
      what: "AdvantageScope assets",
      changed: ["Removed an asset"],
    });
    return c.json({ ok: true });
  });

/**
 * AdvantageScope's built-in assets (/scope/bundledAssets/), from the page's static files. A model
 * is also built gzipped beside itself (advantagescope/build.mjs: Cloudflare doesn't compress
 * models), and sent from that, which the browser unzips as it downloads.
 */
export async function bundledAsset(request: Request, assets: Fetcher) {
  const url = new URL(request.url);
  if (request.method !== "GET" || request.headers.has("Range") || !gzipped(url.pathname)) {
    return assets.fetch(request);
  }
  url.pathname += ".gz";
  const zipped = await assets.fetch(new Request(url, request));
  // No gzipped copy (the page's index.html comes back instead): the model as it is.
  if (
    (zipped.status !== 200 && zipped.status !== 304) ||
    zipped.headers.get("Content-Type")?.includes("html")
  ) {
    return assets.fetch(request);
  }
  const headers = new Headers(zipped.headers);
  headers.set("Content-Type", "model/gltf-binary");
  if (zipped.status === 304) return new Response(null, { status: 304, headers });
  headers.set("Content-Encoding", "gzip");
  return new Response(zipped.body, { encodeBody: "manual", headers });
}

/** Deletes every AdvantageScope asset file of a team (with its data, when the team or Pit goes). */
export async function deleteTeamScopeFiles(bucket: R2Bucket, teamId: string) {
  for (;;) {
    const page = await bucket.list({ prefix: scopePrefix(teamId), limit: 1000 });
    if (page.objects.length === 0) return;
    await bucket.delete(page.objects.map((o) => o.key));
  }
}
