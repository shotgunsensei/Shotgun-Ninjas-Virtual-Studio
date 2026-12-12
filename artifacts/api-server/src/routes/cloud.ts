import express, { Router, type ErrorRequestHandler, type Request, type Response } from "express";
import type { PoolClient } from "@workspace/db";
import { boundedText, CloudError, hashPattern, integer, maxPatchBytes, object, recordingType, sha256, uuidPattern } from "../lib/cloudProtocol";
import {
  access, activity, cloudTransaction, commit, createProject, invite, memberRole, postMessage, presence, projectLock,
  projects, redeem, state, type Identity,
} from "../lib/cloudStore";
import { logger } from "../lib/logger";

interface Configuration {
  origin: string;
  authOrigin: string;
  publicKey: string;
  maxAsset: number;
  assetQuota: number;
  historyQuota: number;
}

function origin(value: string | undefined): string {
  const url = new URL(value ?? "");
  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash ||
      (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname)))) {
    throw new Error("Cloud origins require HTTPS or loopback HTTP.");
  }
  return url.origin;
}

function configuredBytes(value: string | undefined, fallbackMiB: number, limitMiB: number) {
  const mib = Number(value ?? fallbackMiB);
  if (!Number.isSafeInteger(mib) || mib < 1 || mib > limitMiB) throw new Error("Invalid Studio cloud storage quota.");
  return mib * 1024 * 1024;
}

export function cloudConfig(env: NodeJS.ProcessEnv): Configuration | undefined {
  if (env.STUDIO_CLOUD_ENABLED !== "1") return undefined;
  const publicKey = env.STUDIO_CLOUD_AUTH_PUBLIC_KEY;
  const legacyClaims = publicKey?.startsWith("eyJ") && publicKey.includes(".")
    ? JSON.parse(Buffer.from(publicKey.split(".")[1]!, "base64url").toString("utf8")) as { role?: string } : undefined;
  if (!publicKey || (!publicKey.startsWith("sb_publishable_") && legacyClaims?.role !== "anon") || !env.DATABASE_URL) {
    throw new Error("Studio cloud requires DATABASE_URL and a Supabase publishable or anonymous key.");
  }
  return {
    origin: origin(env.STUDIO_CLOUD_WEB_ORIGIN), authOrigin: origin(env.STUDIO_CLOUD_AUTH_ORIGIN), publicKey,
    maxAsset: configuredBytes(env.STUDIO_CLOUD_ASSET_MIB, 16, 32),
    assetQuota: configuredBytes(env.STUDIO_CLOUD_PROJECT_ASSET_MIB, 128, 512),
    historyQuota: configuredBytes(env.STUDIO_CLOUD_PROJECT_HISTORY_MIB, 24, 64),
  };
}

async function identify(req: Request, config: Configuration): Promise<Identity> {
  const authorization = req.header("authorization") ?? "";
  if (!/^Bearer [A-Za-z0-9._~-]{16,4096}$/.test(authorization)) throw new CloudError(401, "Sign in to Studio cloud.");
  try {
    const result = await fetch(`${config.authOrigin}/auth/v1/user`, {
      headers: { apikey: config.publicKey, authorization }, redirect: "error", signal: AbortSignal.timeout(5000),
    });
    if (result.status === 401 || result.status === 403) throw new CloudError(401, "Your cloud session expired. Sign in again.");
    if (!result.ok) throw new CloudError(503, "Cloud identity is temporarily unavailable.");
    const user = await result.json() as { id?: string; email?: string; email_confirmed_at?: string; is_anonymous?: boolean; role?: string };
    if (typeof user.id !== "string" || !uuidPattern.test(user.id) || typeof user.email !== "string" ||
        user.email.length > 254 || !user.email_confirmed_at || user.is_anonymous || user.role !== "authenticated") {
      throw new CloudError(403, "A verified email account is required for shared projects.");
    }
    return { id: user.id, email: user.email.toLowerCase() };
  } catch (error) {
    if (error instanceof CloudError) throw error;
    throw new CloudError(503, "Cloud identity is temporarily unavailable.");
  }
}

/** Bounded, per-process protection. The deployment also needs an ingress rate limit. */
function limiter(max: number) {
  const counters = new Map<string, number>();
  let minute = -1;
  return (key: string) => {
    const current = Math.floor(Date.now() / 60_000);
    if (minute !== current) { counters.clear(); minute = current; }
    if (!counters.has(key) && counters.size >= 10_000) throw new CloudError(429, "Cloud traffic is busy. Retry shortly.");
    const count = (counters.get(key) ?? 0) + 1;
    counters.set(key, count);
    if (count > max) throw new CloudError(429, "Too many cloud requests. Retry shortly.");
  };
}

function routeId(req: Request, field = "id") {
  const value = req.params[field];
  if (typeof value !== "string" || !uuidPattern.test(value)) throw new CloudError(404, "Shared project unavailable.");
  return value.toLowerCase();
}

export function createCloudRouter(config?: Configuration) {
  const router = Router();
  router.use((req, res, next) => {
    res.set({ "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" });
    res.vary("Origin");
    const requestOrigin = req.header("origin");
    if (!config) { res.status(404).json({ error: "Studio cloud is unavailable." }); return; }
    if (requestOrigin && requestOrigin !== config.origin) { res.status(403).json({ error: "Origin is not allowed." }); return; }
    if (requestOrigin) res.set("Access-Control-Allow-Origin", config.origin);
    if (req.method === "OPTIONS") {
      res.set({ "Access-Control-Allow-Methods": "GET,HEAD,POST,PUT,PATCH,DELETE", "Access-Control-Allow-Headers": "Authorization,Content-Type", "Access-Control-Max-Age": "600" });
      res.status(204).end();
      return;
    }
    next();
  });
  if (!config) return router;

  const countIp = limiter(800);
  const countActor = limiter(240);
  router.use(async (req, res, next) => {
    countIp(req.ip ?? "unknown");
    const actor = await identify(req, config);
    countActor(actor.id);
    res.locals.actor = actor;
    next();
  });

  // Route-specific raw parsing precedes JSON parsing. Limit concurrent buffers
  // and retain bytes only for the duration of an authenticated upload.
  let activeUploads = 0;
  router.put("/projects/:id/assets/:digest", async (req, res, next) => {
    const id = routeId(req);
    if (!hashPattern.test(req.params.digest ?? "")) throw new CloudError(404, "Recording unavailable.");
    const length = Number(req.get("content-length"));
    if (!Number.isSafeInteger(length) || length <= 0 || length > config.maxAsset) throw new CloudError(413, "Recording exceeds the cloud upload limit or has no content length.");
    if (req.get("content-encoding") && req.get("content-encoding") !== "identity" || !req.is("application/octet-stream")) {
      throw new CloudError(415, "Send uncompressed recording bytes.");
    }
    await cloudTransaction(res.locals.actor as Identity, db => access(db, id, ["owner", "editor", "contributor"], true));
    if (activeUploads >= 4) throw new CloudError(429, "Upload capacity is busy. Keep the local copy and retry.");
    activeUploads++;
    res.once("close", () => { activeUploads--; });
    next();
  }, express.raw({ type: "application/octet-stream", limit: config.maxAsset, inflate: false }), async (req, res) => {
    const id = routeId(req);
    const digest = req.params.digest!;
    const bytes: unknown = req.body;
    if (!Buffer.isBuffer(bytes) || sha256(bytes) !== digest) throw new CloudError(400, "Recording failed its SHA-256 integrity check.");
    const type = recordingType(bytes);
    await cloudTransaction(res.locals.actor as Identity, async db => {
      await projectLock(db, id);
      await access(db, id, ["owner", "editor", "contributor"], true);
      if ((await db.query("SELECT 1 FROM studio_cloud.assets WHERE project_id = $1 AND digest = $2", [id, digest])).rowCount) return;
      const used = (await db.query<{ bytes: number }>("SELECT coalesce(sum(size), 0)::integer AS bytes FROM studio_cloud.assets WHERE project_id = $1", [id])).rows[0]!.bytes;
      if (used + bytes.length > config.assetQuota) throw new CloudError(413, "Cloud recording storage is full.");
      await db.query("INSERT INTO studio_cloud.assets(project_id,digest,media_type,bytes) VALUES ($1,$2,$3,$4)", [id, digest, type, bytes]);
    });
    res.status(204).end();
  });

  let activePatches = 0;
  router.post("/projects/:id/revisions", (req, res, next) => {
    if (activePatches >= 8) throw new CloudError(429, "Cloud revision capacity is busy. Retry shortly.");
    activePatches++;
    res.once("close", () => { activePatches--; });
    next();
  }, express.json({ limit: maxPatchBytes, inflate: false }));
  router.use(express.json({ limit: "32kb", inflate: false }));
  const endpoint = (operation: (db: PoolClient, actor: Identity, req: Request) => Promise<unknown>, exclusiveAccount = false) =>
    async (req: Request, res: Response) => {
      const actor = res.locals.actor as Identity;
      res.json(await cloudTransaction(actor, db => operation(db, actor, req), exclusiveAccount));
    };

  router.get("/account", endpoint(async (db, actor) => ({ actor, projects: await projects(db), maxAssetBytes: config.maxAsset })));
  router.get("/account/export", endpoint(async (db, actor) => ({ actor, projects: await projects(db),
    messages: (await db.query(`SELECT project_id AS "projectId", id, body, track_id AS "trackId", clip_id AS "clipId", beat, created_at AS "createdAt"
      FROM studio_cloud.messages WHERE author_id = $1 ORDER BY created_at DESC`, [actor.id])).rows,
  })));
  router.delete("/account/data", endpoint(async (db, _actor, req) => {
    if (object(req.body).confirmation !== "DELETE CLOUD DATA") throw new CloudError(400, "Confirm deletion explicitly.");
    await db.query("SELECT studio_cloud.erase_account()");
    return { deleted: true };
  }, true));
  router.post("/projects", endpoint((db, actor, req) => createProject(db, actor, req.body), true));
  router.post("/invitations/accept", endpoint((db, _actor, req) => redeem(db, req.body)));
  router.get("/projects/:id/activity", endpoint((db, _actor, req) => activity(db, routeId(req))));
  router.get("/projects/:id/document", endpoint((db, _actor, req) => {
    const value = req.query.revision;
    if (value !== undefined && (typeof value !== "string" || !/^\d{1,10}$/.test(value))) throw new CloudError(400, "Invalid revision.");
    return state(db, routeId(req), value === undefined ? undefined : integer(Number(value), "revision"));
  }));
  router.post("/projects/:id/revisions", endpoint((db, actor, req) => commit(db, actor, routeId(req), req.body, config.historyQuota)));
  router.post("/projects/:id/presence", endpoint(async (db, actor, req) => {
    await presence(db, actor.id, routeId(req), req.body);
    return { saved: true };
  }));
  router.post("/projects/:id/messages", endpoint((db, actor, req) => postMessage(db, actor.id, routeId(req), req.body)));
  router.post("/projects/:id/invitations", endpoint((db, _actor, req) => invite(db, routeId(req), req.body)));
  router.get("/projects/:id/members", endpoint(async (db, _actor, req) => {
    const id = routeId(req);
    await access(db, id, ["owner"]);
    return (await db.query(`SELECT user_id AS "userId", role, export_allowed AS "canCopy"
      FROM studio_cloud.members WHERE project_id = $1 ORDER BY user_id LIMIT 256`, [id])).rows;
  }));
  router.patch("/projects/:id/members/:user", endpoint(async (db, _actor, req) => {
    const id = routeId(req);
    const user = routeId(req, "user");
    const body = object(req.body);
    await projectLock(db, id);
    await access(db, id, ["owner"]);
    const result = await db.query("UPDATE studio_cloud.members SET role = $3, export_allowed = $4 WHERE project_id = $1 AND user_id = $2",
      [id, user, memberRole(body.role), body.canCopy === true]);
    if (!result.rowCount) throw new CloudError(404, "Collaborator unavailable.");
    return { saved: true };
  }));
  router.delete("/projects/:id/members/:user", endpoint(async (db, _actor, req) => {
    const id = routeId(req);
    const user = routeId(req, "user");
    await projectLock(db, id);
    await access(db, id, ["owner"]);
    await db.query("DELETE FROM studio_cloud.members WHERE project_id = $1 AND user_id = $2", [id, user]);
    return { removed: true };
  }));

  router.get("/projects/:id/assets/:digest", async (req, res) => {
    const id = routeId(req);
    const { digest } = req.params;
    if (!hashPattern.test(digest ?? "")) throw new CloudError(404, "Recording unavailable.");
    const asset = await cloudTransaction(res.locals.actor as Identity, async db => {
      await access(db, id, undefined, true);
      return (await db.query<{ bytes?: Buffer; media_type: string; size: number }>(
        `SELECT media_type, size${req.method === "HEAD" ? "" : ", bytes"} FROM studio_cloud.assets WHERE project_id = $1 AND digest = $2`, [id, digest])).rows[0];
    });
    if (!asset) throw new CloudError(404, "Recording unavailable.");
    res.set({ "Content-Type": asset.media_type, "Content-Length": String(asset.size), "Content-Disposition": "attachment" });
    res.end(asset.bytes);
  });

  const errors: ErrorRequestHandler = (cause, _req, res, next) => {
    if (res.headersSent) { next(cause); return; }
    if (cause instanceof CloudError) {
      res.status(cause.status).json({ error: cause.message, detail: cause.detail });
      return;
    }
    if (cause?.status === 400 || cause?.status === 413 || cause?.status === 415) {
      res.status(cause.status).json({ error: "The request body is invalid or exceeds the cloud limit." });
      return;
    }
    logger.error({ code: typeof cause?.code === "string" ? cause.code.slice(0, 40) : "unknown" }, "Studio cloud request failed");
    res.status(503).json({ error: "Cloud storage is temporarily unavailable. Your local project is still available." });
  };
  router.use(errors);
  return router;
}
