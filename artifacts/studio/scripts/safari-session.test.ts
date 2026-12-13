import assert from "node:assert/strict";
import test from "node:test";
import { startSafariSession } from "./safari-session.mjs";

const cold = Object.assign(new Error("Could not create a session: The session timed out while connecting to a Safari instance."), {
  driverCode: "session not created",
});

test("a cold simulator gets one retry only after a definite SafariDriver rejection", async () => {
  const steps: string[] = [];
  const ok = await startSafariSession(async () => {
    steps.push("open");
    if (steps.length === 1) throw cold;
    return { sessionId: "ready" };
  }, true, async () => steps.push("ready"));
  assert.equal(ok.sessionId, "ready");
  assert.deepEqual(steps, ["open", "ready", "open"]);
  let calls = 0;
  await assert.rejects(startSafariSession(async () => { calls++; throw cold; }, true, async () => {}), cold);
  assert.equal(calls, 2);
});

test("desktop, client timeouts, invalid capabilities and other failures are never retried", async () => {
  for (const [simulator, error] of [
    [false, cold], [true, new Error(cold.message)],
    [true, Object.assign(new Error("invalid capabilities"), { driverCode: cold.driverCode })],
  ] as const) {
    await assert.rejects(startSafariSession(async () => { throw error; }, simulator, () => assert.fail("unexpected retry")), error);
  }
});
