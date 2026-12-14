import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createCompanion } from "./companion.mjs";
import { createModels } from "./models.mjs";

const prompt = "Quiero un ritmo oscuro de trap, 145 bpm en fa menor";
const plan = { provider: "cloud", consent: true, prompt };
const model = "example:small";
const settings = {
  NINJA_OPENAI_KEY: "test-fixture-never-sent",
  NINJA_LIMIT_CENTS: "1",
};
const intent = { intent: "dark trap beat", bpm: 145, key: "F minor" };
const content = JSON.stringify(intent);
const usage = { prompt_tokens: 501, completion_tokens: 32 };
const complete = (text = content, counts = usage) =>
  Response.json({
    choices: [{ finish_reason: "stop", message: { content: text } }],
    usage: counts,
  });
const signal = () => new AbortController().signal;
const directoryFor = async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "ninja-provider-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
};

test("empty or incomplete configuration cannot initiate a provider request", async (t) => {
  const directory = await directoryFor(t);
  let sent = 0;
  for (const env of [
    {},
    { NINJA_OPENAI_KEY: settings.NINJA_OPENAI_KEY },
    { ...settings, NINJA_LIMIT_CENTS: "0" },
    { ...settings, NINJA_LIMIT_CENTS: "1e8" },
    { ...settings, NINJA_LIMIT_CENTS: "NaN" },
    { NINJA_OLLAMA_MODEL: "example:cloud" },
  ]) {
    const models = createModels({ directory, env, fetchImpl: () => sent++ });
    assert.deepEqual(await models.status(signal()), {
      local: false,
      cloud: false,
      requests: 0,
      usedCents: 0,
      limitCents: 0,
    });
    for (const provider of ["local", "cloud"]) {
      await assert.rejects(models.plan({ ...plan, provider }, signal()), {
        status: 503,
      });
    }
  }
  assert.equal(sent, 0);
});

test("rejects missing consent, unknown fields, embedded media and oversized input before network access", async (t) => {
  const directory = await directoryFor(t);
  let sent = 0;
  const models = createModels({
    directory,
    env: settings,
    fetchImpl: () => sent++,
  });
  for (const request of [
    null,
    [],
    {},
    { ...plan, consent: false },
    { ...plan, consent: 1 },
    { ...plan, provider: "external" },
    { ...plan, audio: [0, 1] },
    { ...plan, project: {} },
    { ...plan, prompt: "data:audio/wav;base64,AA" },
    { ...plan, prompt: "a".repeat(90) },
    { ...plan, prompt: "♭".repeat(280) },
    { ...plan, prompt: ["beat"] },
  ]) {
    await assert.rejects(models.plan(request, signal()), { status: 400 });
  }
  assert.equal(sent, 0);
});

test("Ollama requires a present model and disabled cloud at request time", async () => {
  const localRequest = { ...plan, provider: "local" };
  const calls = [];
  let disabled = true;
  let tags = [];
  const models = createModels({
    env: { NINJA_OLLAMA_MODEL: model },
    fetchImpl: async (url, options) => {
      calls.push(url);
      assert.equal(options.headers.Authorization, undefined);
      assert.equal(options.redirect, "error");
      if (url === "http://127.0.0.1:11434/api/status")
        return Response.json({ cloud: { disabled } });
      if (url === "http://127.0.0.1:11434/api/tags")
        return Response.json({ models: tags });
      assert.equal(url, "http://127.0.0.1:11434/api/chat");
      const body = JSON.parse(options.body);
      assert.equal(body.model, model);
      assert.equal(body.messages[1].content, prompt);
      assert.equal(body.stream, false);
      assert.equal(body.format.additionalProperties, false);
      return Response.json({ done: true, message: { content } });
    },
  });
  assert.equal((await models.status(signal())).local, false);
  tags = [{ name: model, size: 111, remote_host: "https://example.org" }];
  await assert.rejects(models.plan(localRequest, signal()), { status: 503 });
  tags = [{ name: model, size: 111 }];
  assert.equal((await models.status(signal())).local, true);
  disabled = false;
  await assert.rejects(models.plan(localRequest, signal()), { status: 503 });
  disabled = true;
  assert.equal(
    await models.plan(localRequest, signal()),
    "dark trap beat at 145 BPM in F minor",
  );
  assert.equal(calls.filter((url) => url.endsWith("/chat")).length, 1);
});

test("structured cloud output is reduced to one deterministic instruction and usage persists", async (t) => {
  const directory = await directoryFor(t);
  const models = createModels({
    directory,
    env: settings,
    fetchImpl: async (url, options) => {
      assert.equal(
        options.headers.Authorization,
        "Bearer " + settings.NINJA_OPENAI_KEY,
      );
      assert.equal(options.redirect, "error");
      assert.equal(url, "https://api.openai.com/v1/chat/completions");
      const body = JSON.parse(options.body);
      assert.deepEqual(body.messages.slice(1), [
        { role: "user", content: prompt },
      ]);
      assert.equal(body.response_format.json_schema.strict, true);
      assert.equal(body.store, false);
      assert.equal(body.max_completion_tokens, 128);
      assert.equal(body.tools, undefined);
      return complete();
    },
  });
  assert.equal(
    await models.plan(plan, signal()),
    "dark trap beat at 145 BPM in F minor",
  );
  const state = await createModels({ directory, env: settings }).status(
    signal(),
  );
  assert.deepEqual(state, {
    local: false,
    cloud: true,
    limitCents: 1,
    usedCents: 0.0141,
    requests: 1,
  });
  const totals = JSON.parse(
    await readFile(join(directory, "external-usage.json"), "utf8"),
  );
  assert.deepEqual(totals, {
    calls: 1,
    input: 501,
    output: 32,
    unconfirmed: 0,
  });
});

test("a cancelled request cannot start an external call or reserve money", async (t) => {
  const directory = await directoryFor(t);
  let sent = 0;
  const models = createModels({
    directory,
    env: settings,
    fetchImpl: () => sent++,
  });
  await assert.rejects(models.plan(plan, AbortSignal.abort()), {
    name: "AbortError",
  });
  assert.equal(sent, 0);
  const totals = await models.status(signal());
  assert.equal(totals.requests, 0);
  assert.equal(totals.usedCents, 0);
});

test("a malformed model response cannot introduce commands or unsupported musical arguments", async (t) => {
  const directory = await directoryFor(t);
  for (const reply of [
    { ...intent, extra: "code" },
    { ...intent, intent: "code" },
    { ...intent, bpm: 480 },
    { ...intent, bpm: "120" },
    { ...intent, key: "F; run" },
    { ...intent, intent: "unsupported" },
    null,
  ]) {
    const models = createModels({
      directory,
      env: settings,
      fetchImpl: async () => complete(JSON.stringify(reply)),
    });
    await assert.rejects(models.plan(plan, signal()), { status: 422 });
  }
});

test("interrupted calls keep their reservation, and overlapping tabs cannot double-spend", async (t) => {
  const directory = await directoryFor(t);
  let sent = 0;
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const options = {
    directory,
    env: settings,
    fetchImpl: async () => {
      sent++;
      await gate;
      return complete(content, null);
    },
  };
  const models = createModels(options);
  const pending = models.plan(plan, signal());
  await assert.rejects(models.plan(plan, signal()), { status: 409 });
  release();
  await assert.rejects(pending, { status: 502 });
  for (let i = 1; i < 5; i++)
    await assert.rejects(createModels(options).plan(plan, signal()), {
      status: 502,
    });
  assert.equal((await models.status(signal())).cloud, false);
  await assert.rejects(createModels(options).plan(plan, signal()), {
    status: 429,
  });
  await writeFile(join(directory, "external-usage.json"), "invalid");
  await assert.rejects(createModels(options).plan(plan, signal()));
  assert.equal(sent, 5);
});

test("same-origin companion pairing and browser boundaries protect the text endpoint", async (t) => {
  const directory = await directoryFor(t);
  let calls = 0;
  const { server, pairing } = createCompanion(
    { publicDir: directory, rewrites: [] },
    {
      env: settings,
      directory,
      fetchImpl: async () => {
        calls++;
        if (calls === 1) return complete();
        throw new Error("Private " + settings.NINJA_OPENAI_KEY);
      },
    },
  );
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const origin = "http://127.0.0.1:" + server.address().port;
  const pair = () => fetch(origin + pairing, { redirect: "manual" });
  const handshake = await pair();
  assert.equal(handshake.status, 303);
  assert.equal(handshake.headers.get("location"), "/studio");
  const auth = handshake.headers.get("set-cookie");
  assert.match(auth, /HttpOnly; SameSite=Strict/);
  assert.equal((await pair()).status, 403);
  const headers = {
    Origin: origin,
    Cookie: auth.split(";")[0],
    "X-Studio-Producer": "1",
    "Content-Type": "application/json",
  };
  const post = (body, changes = {}, path = "plan") =>
    fetch(origin + "/api/producer/" + path, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { ...headers, ...changes },
    });
  assert.equal((await post(plan, { Cookie: "" })).status, 403);
  assert.equal(
    (await post(plan, { Origin: "https://example.org" })).status,
    403,
  );
  assert.equal((await post(plan, { "X-Studio-Producer": "0" })).status, 403);
  assert.equal(
    (await post(plan, { "Content-Type": "text/plain" })).status,
    400,
  );
  assert.equal((await post({ ...plan, prompt: "a".repeat(2500) })).status, 400);
  assert.equal(calls, 0);
  const response = await post(plan);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("access-control-allow-origin"), null);
  assert.deepEqual(await response.json(), {
    intent: "dark trap beat at 145 BPM in F minor",
  });
  const failure = await post(plan);
  assert.equal(failure.status, 502);
  assert.equal(await failure.text(), "");
  const status = await (await post({}, {}, "status")).json();
  assert.equal(status.requests, 2);
  assert.equal(
    JSON.stringify(status).includes(settings.NINJA_OPENAI_KEY),
    false,
  );
});
