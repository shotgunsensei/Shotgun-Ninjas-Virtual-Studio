import { createHash, randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import { cloudConfig, createCloudRouter } from "../src/routes/cloud";

const identities = Object.fromEntries(["owner", "editor", "listener", "outsider"].map(label => [label, {
  id: randomUUID(), email: `${label}@example.invalid`, email_confirmed_at: "2026-01-01", role: "authenticated",
}]));
const token = (user: string) => `fixture_access_token_for_${user}`;
const origin = "https://studio.example.invalid";
const key = "sb_publishable_fixture_only";

async function listen(server: Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address !== "string");
  return `http://127.0.0.1:${address.port}`;
}

function fixtureWav() {
  const bytes = Buffer.alloc(48);
  bytes.write("RIFF", 0); bytes.writeUInt32LE(40, 4); bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(44100, 24); bytes.writeUInt32LE(88200, 28); bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34); bytes.write("data", 36); bytes.writeUInt32LE(4, 40);
  bytes.writeInt16LE(12000, 44); bytes.writeInt16LE(-12000, 46);
  return bytes;
}

test("Studio cloud stays disabled without a service and refuses privileged or unsafe config", async () => {
  assert.equal(cloudConfig({}), undefined);
  assert.throws(() => cloudConfig({ STUDIO_CLOUD_ENABLED: "1", DATABASE_URL: "unused", STUDIO_CLOUD_AUTH_PUBLIC_KEY: "sb_secret_fixture" }));
  const app = express();
  app.use(createCloudRouter());
  const server = createServer(app);
  try {
    assert.equal((await fetch(`${await listen(server)}/account`)).status, 404);
  } finally { server.close(); }
});

test("cloud authorization, immutable audio, revocation and concurrent revisions against PostgreSQL", {
  skip: !process.env.STUDIO_CLOUD_TEST_DATABASE_URL && "Requires a disposable database with the Studio cloud migration applied",
}, async () => {
  process.env.DATABASE_URL = process.env.STUDIO_CLOUD_TEST_DATABASE_URL;
  const auth = createServer((req, res) => {
    const name = Object.keys(identities).find(user => req.headers.authorization === `Bearer ${token(user)}`);
    if (req.url !== "/auth/v1/user" || req.headers.apikey !== key || !name) { res.writeHead(401).end(); return; }
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(identities[name]));
  });
  const authOrigin = await listen(auth);
  const app = express();
  app.use(createCloudRouter(cloudConfig({ ...process.env, STUDIO_CLOUD_ENABLED: "1", STUDIO_CLOUD_WEB_ORIGIN: origin,
    STUDIO_CLOUD_AUTH_ORIGIN: authOrigin, STUDIO_CLOUD_AUTH_PUBLIC_KEY: key, STUDIO_CLOUD_ASSET_MIB: "1", STUDIO_CLOUD_PROJECT_ASSET_MIB: "1" })));
  const server = createServer(app);
  const base = await listen(server);
  const id = randomUUID();
  const path = `/projects/${id}`;
  const bytes = fixtureWav();
  const hash = createHash("sha256").update(bytes).digest("hex");
  const asset = `${path}/assets/${hash}`;
  const dispatch = (user: string | undefined, route: string, method = "GET", body?: object, headers?: Record<string, string>) => {
    const raw = Buffer.isBuffer(body);
    return fetch(`${base}${route}`, { method, headers: { Origin: origin, ...(user ? { Authorization: `Bearer ${token(user)}` } : {}),
      ...(body ? { "Content-Type": raw ? "application/octet-stream" : "application/json" } : {}), ...headers },
      body: body === undefined ? undefined : raw ? new Uint8Array(body) : JSON.stringify(body) });
  };
  const code = async (user: string | undefined, route: string, method = "GET", body?: object, headers?: Record<string, string>) => {
    const response = await dispatch(user, route, method, body, headers);
    return response.status;
  };
  async function response<T = Record<string, unknown>>(user: string, route: string, method = "GET", body?: object): Promise<T> {
    const result = await dispatch(user, route, method, body);
    assert.equal(result.status, 200, `${method} ${route}: ${result.status} ${await result.clone().text()}`);
    return result.json() as Promise<T>;
  }
  const change = (baseRevision: number, changes: object, operationId = randomUUID()) => ({ baseRevision, operationId, changes });
  const section = (value: Record<string, unknown>, assets: Record<string, string> = {}) => ({ value, assets });
  try {
    assert.equal(await code(undefined, "/account"), 401);
    assert.equal(await code("owner", "/account", "GET", undefined, { Origin: "https://untrusted.example.invalid" }), 403);
    await response("owner", "/projects", "POST", { id, title: "Isolation test" });
    await response("owner", "/projects", "POST", { id, title: "Idempotent retry" });
    assert.equal(await code("outsider", `${path}/document`), 404);
    assert.equal(await code("outsider", asset, "HEAD"), 404);
    assert.equal(await code("outsider", asset, "PUT", bytes), 404);
    assert.equal(await code("owner", asset, "PUT", Buffer.from("invalid recording")), 400);
    const bad = Buffer.from("<html>not audio</html>");
    const badHash = createHash("sha256").update(bad).digest("hex");
    assert.equal(await code("owner", `${path}/assets/${badHash}`, "PUT", bad), 415);
    assert.equal(await code("owner", asset, "PUT", Buffer.alloc(1024 * 1024 + 1)), 413);
    const first = change(0, {
      project: section({ version: 1, tracks: ["keys", "drums"], samples: [], settings: { name: "Isolation test" } }),
      "track/keys": section({ id: "keys", gain: 1 }, { take: hash }),
      "track/drums": section({ id: "drums", gain: 1 }),
    });
    assert.equal(await code("owner", `${path}/revisions`, "POST", first), 409);
    assert.equal(await code("owner", asset, "PUT", bytes), 204);
    assert.equal(await code("owner", asset, "PUT", bytes), 204);
    assert.equal(await code("owner", asset, "HEAD"), 200);
    const loaded = await dispatch("owner", asset);
    assert.equal(loaded.headers.get("content-type"), "audio/wav");
    assert.equal(loaded.headers.get("cache-control"), "no-store");
    assert.deepEqual(Buffer.from(await loaded.arrayBuffer()), bytes);
    assert.equal((await response("owner", `${path}/revisions`, "POST", first)).revision, 1);
    assert.equal((await response("owner", `${path}/revisions`, "POST", first)).revision, 1);
    const invite = async (user: string, role: string, canCopy: boolean) => (await response<{ code: string }>("owner", `${path}/invitations`, "POST", {
      email: identities[user]!.email, role, canCopy,
    })).code;
    const editorCode = await invite("editor", "editor", true);
    assert.equal(await code("outsider", "/invitations/accept", "POST", { code: editorCode }), 404);
    assert.equal(await code("editor", "/invitations/accept", "POST", { code: editorCode }), 200);
    assert.equal(await code("editor", "/invitations/accept", "POST", { code: editorCode }), 404);
    await response("listener", "/invitations/accept", "POST", { code: await invite("listener", "listener", false) });
    assert.equal(await code("listener", `${path}/activity`), 200);
    assert.equal(await code("listener", `${path}/document`), 403);
    assert.equal(await code("listener", asset), 403);
    assert.equal(await code("listener", `${path}/revisions`, "POST", first), 403);
    assert.equal(await code("listener", `${path}/messages`, "POST", { message: "denied" }), 403);
    assert.equal(await code("editor", asset), 200);
    const edits = await Promise.all([
      response("editor", `${path}/revisions`, "POST", change(1, { "track/keys": section({ id: "keys", gain: .8 }, { take: hash }) })),
      response("owner", `${path}/revisions`, "POST", change(1, { "track/drums": section({ id: "drums", gain: .7 }) })),
    ]);
    assert.deepEqual(edits.map(result => result.revision).sort(), [2, 3]);
    const conflicted = await dispatch("editor", `${path}/revisions`, "POST", change(1, { "track/drums": section({ id: "drums", gain: 0 }) }));
    assert.equal(conflicted.status, 409);
    assert.deepEqual((await conflicted.json() as { detail: unknown }).detail, { head: 3, sections: ["track/drums"] });
    assert.equal(await code("editor", `${path}/revisions`, "POST", { baseRevision: 3, operationId: randomUUID(), undoRevision: edits[1]!.revision }), 403);
    assert.equal((await response("editor", `${path}/revisions`, "POST", { baseRevision: 3, operationId: randomUUID(), undoRevision: edits[0]!.revision })).revision, 4);
    const document = (await response<{ document: Record<string, { value: { gain: number } }> }>("owner", `${path}/document`)).document;
    assert.equal(document["track/keys"]!.value.gain, 1);
    assert.equal(document["track/drums"]!.value.gain, .7);
    await response("editor", `${path}/presence`, "POST", { trackId: "drums", beat: 1.25 });
    await response("editor", `${path}/messages`, "POST", { message: "Refine this take.", trackId: "keys", clipId: "take", beat: 2 });
    const a = await response<{ online: unknown[]; messages: unknown[] }>("owner", `${path}/activity`);
    assert.equal(a.online.length, 1);
    assert.equal(a.messages.length, 1);
    await response("owner", `${path}/members/${identities.editor!.id}`, "DELETE");
    assert.equal(await code("editor", asset), 404);
    assert.equal((await response<{ online: unknown[] }>("owner", `${path}/activity`)).online.length, 0);
    await response("owner", "/account/data", "DELETE", { confirmation: "DELETE CLOUD DATA" });
    assert.equal(await code("listener", `${path}/activity`), 404);
    assert.equal(await code("owner", asset), 404);
  } finally {
    auth.close();
    server.close();
    const { pool } = await import("@workspace/db");
    await pool.end();
  }
});
