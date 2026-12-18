import assert from "node:assert/strict";
import test from "node:test";
import { performSimulatorTap, startSafariSession, trustedControlClick } from "./safari-session.mjs";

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

test("iOS 18 can retry the host-not-ready rejection once, only after the warm-up succeeds", async () => {
  const message = "Could not create a session: The host application never became ready, unable to create a WebDriver session.";
  const failure = Object.assign(new Error(message), { driverCode: "session not created" });
  const steps: string[] = [];
  const start = async () => {
    steps.push("open");
    if (steps.length === 1) throw failure;
    return { sessionId: "recovered" };
  };
  const session = await startSafariSession(start, true, async (reason: string) => {
    assert.equal(reason, message);
    steps.push("warm-up");
  });
  assert.equal(session.sessionId, "recovered");
  assert.deepEqual(steps, ["open", "warm-up", "open"]);

  steps.length = 0;
  await assert.rejects(startSafariSession(start, true, async () => {
    throw new Error("No WebContent response");
  }), /No WebContent response/);
  assert.deepEqual(steps, ["open"]);
  for (const error of [new Error(message), Object.assign(new Error(message), { driverCode: "unknown error" })]) {
    await assert.rejects(startSafariSession(async () => { throw error; }, true,
      () => assert.fail("ambiguous driver response")), error);
  }
});

const center = { x: 195, y: 289 };
test("iPhone submits one full gesture and releases it before returning for each target", async () => {
  const commands: unknown[][] = [];
  const driver = async (...args: unknown[]) => { commands.push(args); };
  for (const id of ["plain", "studio"]) {
    assert.equal(await performSimulatorTap(driver, center, id), "touch-and-release");
  }
  const gesture = [
    ["POST", "/actions", { actions: [{
      type: "pointer", id: "finger", parameters: { pointerType: "touch" },
      actions: [
        { type: "pointerMove", origin: "viewport", duration: 0, ...center },
        { type: "pointerDown", button: 0 },
        { type: "pause", duration: 100 },
        { type: "pointerUp", button: 0 },
      ],
    }] }],
    ["DELETE", "/actions", undefined, 15000],
  ];
  assert.deepEqual(commands, [...gesture, ...gesture]);
});

test("no duplicate tap follows a timed-out action or a failed release", async () => {
  for (const failedMethod of ["POST", "DELETE"]) {
    const commands: string[] = [];
    const driver = async (method: string, endpoint: string) => {
      commands.push(method + " " + endpoint);
      if (method === failedMethod) {
        if (method === "POST") throw new Error("ambiguous timeout");
        throw Object.assign(new Error("release unsupported"), { driverCode: "unsupported operation" });
      }
    };
    await assert.rejects(performSimulatorTap(driver, center, "button-1"),
      failedMethod === "POST" ? /ambiguous timeout/ : /failed to release/);
    assert.deepEqual(commands, failedMethod === "POST" ? ["POST /actions"] : ["POST /actions", "DELETE /actions"]);
  }
});

test("only an unsupported initial gesture uses the native element command", async () => {
  const commands: string[] = [];
  const driver = async (method: string, endpoint: string) => {
    commands.push(method + " " + endpoint);
    if (endpoint === "/actions") throw Object.assign(new Error("unsupported"), { driverCode: "unknown command" });
  };
  assert.equal(await performSimulatorTap(driver, center, "button-1"), "element-click");
  assert.deepEqual(commands, ["POST /actions", "POST /element/button-1/click"]);
});

test("the independent iOS control rejects PR 33's incomplete press, untrusted and off-target clicks", () => {
  const partial = [["pointerdown", true, "plain-button", 14546], ["touchstart", true, "plain-button", 14546]];
  assert.equal(trustedControlClick(undefined), false);
  assert.equal(trustedControlClick(partial), false);
  assert.equal(trustedControlClick([...partial, ["click", false, "plain-button"]]), false);
  assert.equal(trustedControlClick([...partial, ["click", true, "other-button"]]), false);
  assert.equal(trustedControlClick([...partial, ["touchend", true, "plain-button"], ["click", true, "plain-button"]]), true);
});
