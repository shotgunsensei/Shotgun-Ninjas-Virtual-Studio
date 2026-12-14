import { randomBytes } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createStaticReleaseHandler,
  readDeployment,
} from "../../artifacts/studio/scripts/static-release-server.mjs";
import { createModels, Refused } from "./models.mjs";

const secret = () => randomBytes(32).toString("hex");
const api = "/api/producer/";

async function bodyOf(request) {
  if (
    request.headers["content-type"] !== "application/json" ||
    request.headers["content-encoding"] ||
    !/^\d{1,4}$/.test(request.headers["content-length"] || "") ||
    Number(request.headers["content-length"]) > 2048
  )
    throw new Refused(400);
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new Refused(400);
  }
}

export function createCompanion(deployment, options) {
  const serve = createStaticReleaseHandler(deployment);
  const models = createModels(options);
  const session = "ninja_producer=" + secret();
  let pairing = api + "pair/" + secret();
  const server = createServer(
    { requestTimeout: 10_000, headersTimeout: 5000 },
    async (request, response) => {
      const authority = "127.0.0.1:" + server.address().port;
      const headers = request.headers;
      response.setHeader("Cache-Control", "no-store");
      response.setHeader("X-Frame-Options", "DENY");
      response.setHeader("Content-Security-Policy", "frame-ancestors 'none'");
      response.setHeader("Referrer-Policy", "no-referrer");
      response.setHeader("X-Content-Type-Options", "nosniff");
      if (headers.host !== authority) return response.writeHead(403).end();
      if (!request.url.startsWith(api)) return serve(request, response);
      if (request.method === "GET" && pairing && request.url === pairing) {
        pairing = null;
        response.setHeader(
          "Set-Cookie",
          session + "; Path=" + api + "; HttpOnly; SameSite=Strict",
        );
        return response.writeHead(303, { Location: "/studio" }).end();
      }
      if (
        request.method !== "POST" ||
        headers.origin !== "http://" + authority ||
        headers["x-studio-producer"] !== "1" ||
        (headers["sec-fetch-site"] &&
          headers["sec-fetch-site"] !== "same-origin") ||
        !headers.cookie?.split(/;\s*/).includes(session)
      ) {
        return response.writeHead(403).end();
      }
      const controller = new AbortController();
      response.on("close", () => controller.abort());
      try {
        const body = await bodyOf(request);
        let result;
        if (
          request.url === api + "status" &&
          body &&
          !Array.isArray(body) &&
          typeof body === "object" &&
          Object.keys(body).length === 0
        ) {
          result = await models.status(controller.signal);
        } else if (request.url === api + "plan") {
          result = { intent: await models.plan(body, controller.signal) };
        } else throw new Refused(400);
        response
          .writeHead(200, { "Content-Type": "application/json" })
          .end(JSON.stringify(result));
      } catch (error) {
        // Upstream bodies, credential errors and private text never enter logs
        // or the browser response.
        if (!response.destroyed)
          response
            .writeHead(error instanceof Refused ? error.status : 502)
            .end();
      }
    },
  );
  return { server, pairing };
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const deployment = readDeployment(
    await readFile(join(root, ".replit"), "utf8"),
    root,
  );
  if (
    !(
      await stat(join(deployment.publicDir, "index.html")).catch(() => null)
    )?.isFile()
  ) {
    throw new Error("Build Studio before starting the optional companion.");
  }
  const { server, pairing } = createCompanion(deployment);
  // Single loopback listener serializes the per-user allowance across tabs.
  server.listen(18426, "127.0.0.1", () => {
    console.log(
      "Open this one-time Studio link on this computer. Keep it private.",
    );
    console.log("http://127.0.0.1:18426" + pairing);
  });
}
