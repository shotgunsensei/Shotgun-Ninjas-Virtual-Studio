import { randomUUID } from "node:crypto";
import express from "express";
import { cloudConfig, createCloudRouter } from "../src/routes/cloud";

const dsn = process.env.STUDIO_CLOUD_TEST_DATABASE_URL;
if (!dsn || new URL(dsn).hostname !== "127.0.0.1") throw new Error("Browser fixture requires a disposable loopback PostgreSQL database.");
const port = Number(process.env.STUDIO_CLOUD_FIXTURE_PORT);
const studioOrigin = process.env.STUDIO_CLOUD_WEB_ORIGIN;
if (!studioOrigin?.startsWith("http://127.0.0.1:") || !port) throw new Error("Configure loopback ports for the fixture and Vite.");
process.env.DATABASE_URL = dsn;
const key = "sb_publishable_fixture_only";
const app = express();
const origin = `http://127.0.0.1:${port}`;
const identities = new Map<string, { id: string; email: string; email_confirmed_at: string; role: string }>();
const config = cloudConfig({ ...process.env, STUDIO_CLOUD_ENABLED: "1", STUDIO_CLOUD_AUTH_ORIGIN: origin, STUDIO_CLOUD_AUTH_PUBLIC_KEY: key });
app.use("/api/cloud/v1", createCloudRouter(config));
app.use("/auth/v1", (req, res, next) => {
  res.set({ "Access-Control-Allow-Origin": studioOrigin, "Access-Control-Allow-Headers": "apikey,content-type,authorization", "Access-Control-Allow-Methods": "GET,POST,OPTIONS" });
  if (req.method === "OPTIONS") { res.status(204).end(); return; }
  if (req.header("apikey") !== key) { res.status(401).end(); return; }
  next();
}, express.json({ limit: "2kb" }));
app.post("/auth/v1/otp", (_req, res) => res.json({}));
app.post("/auth/v1/verify", (req, res) => {
  const email = String(req.body.email ?? "");
  if (!email.endsWith("@example.invalid") || req.body.token !== "123456") { res.status(401).end(); return; }
  const prior = [...identities.entries()].find(([, member]) => member.email === email);
  const token = prior?.[0] ?? `fixture_${randomUUID()}`;
  identities.set(token, prior?.[1] ?? { id: randomUUID(), email, email_confirmed_at: new Date().toISOString(), role: "authenticated" });
  res.json({ access_token: token, refresh_token: "fixture_unused", expires_at: Math.floor(Date.now() / 1000) + 86400 });
});
app.get("/auth/v1/user", (req, res) => {
  const user = identities.get((req.header("authorization") ?? "").slice(7));
  if (!user) { res.status(401).end(); return; }
  res.json(user);
});
app.post("/auth/v1/logout", (_req, res) => res.status(204).end());
const server = app.listen(port, "127.0.0.1", () => console.log(`Cloud browser fixture ready on ${port}`));
process.on("SIGTERM", () => server.close());
