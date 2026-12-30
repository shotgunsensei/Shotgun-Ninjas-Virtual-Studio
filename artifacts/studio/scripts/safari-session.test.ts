import assert from "node:assert/strict";
import test from "node:test";
import {
  SafariWaitTimeout, canProbeTouchPersistence, checkDesktopEntry, drumGridSignature, recoveryMismatch,
  finishSafariChecks, observeSimulatorInput, performSimulatorTap, trustedGridTouch,
  simulatorInputStatus, simulatorStartupPage, startSafariSession, trustedControlClick,
} from "./safari-session.mjs";

test("each simulator launch needs a fresh page acknowledgement before session creation", () => {
  const first = simulatorStartupPage();
  const retry = simulatorStartupPage();
  assert.notEqual(first.path, retry.path);
  assert.equal(first.ready(), false);
  assert.equal(first.acknowledge("GET", first.path), false);
  assert.equal(first.acknowledge("GET", first.path + "/ready"), false);
  assert.equal(first.acknowledge("POST", "/studio"), false);
  assert.equal(first.ready(), false);
  assert.equal(first.acknowledge("POST", first.path + "/ready"), true);
  assert.equal(first.ready(), true);
  assert.equal(retry.acknowledge("POST", first.path + "/ready"), false);
  assert.equal(retry.ready(), false);
  assert.equal(retry.acknowledge("POST", retry.path + "/ready"), true);
  assert.equal(retry.ready(), true);
});

test("Safari reopen distinguishes a fresh storage context from a missing or stale project", () => {
  const saved = {
    marker: true, origin: "http://127.0.0.1:1234", restore: true, onboarding: false,
    database: true, project: "song-A", row: true, saved: "song-A", revision: 3,
  };
  assert.equal(recoveryMismatch(saved, { ...saved }), null);
  assert.match(recoveryMismatch(saved, { ...saved, origin: "http://127.0.0.1:1235" }), /origin/);
  assert.match(recoveryMismatch(saved, { ...saved, marker: false, project: null }), /marker/);
  assert.match(recoveryMismatch(saved, { ...saved, restore: false }), /restore/);
  assert.match(recoveryMismatch(saved, { ...saved, database: false }), /database/);
  assert.match(recoveryMismatch(saved, { ...saved, project: null }), /pointer/);
  assert.match(recoveryMismatch(saved, { ...saved, row: false }), /record/);
  assert.match(recoveryMismatch(saved, { ...saved, project: "song-B", saved: "song-B" }), /different/);
  assert.match(recoveryMismatch(saved, { ...saved, revision: 2 }), /revision/);
  assert.match(recoveryMismatch(saved, { ...saved, saved: "song-B" }), /Save/);
  assert.match(recoveryMismatch(saved, { ...saved, onboarding: true }), /onboarding/);
  assert.match(recoveryMismatch(saved, { ...saved, error: "SecurityError" }), /SecurityError/);
  assert.match(recoveryMismatch({ ...saved, row: false }, saved), /A.*record/);
  assert.match(recoveryMismatch({ ...saved, revision: null }, saved), /A.*revision/);
});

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

const initial = "Untitled project";
const expected = "Safari upgrade 18ab";
const silent = { value: initial, focused: true, events: [] };
const typed = { value: expected, focused: true, events: [[true, "insertText", expected.length]] };
const timeout = new SafariWaitTimeout("Timed out waiting for native input for independent field");

test("key events alone cannot qualify typing even if they include beforeinput", () => {
  const keyboard = { keydown: 1, keypress: 1, keyup: 1, beforeinput: 1, compositionstart: 0 };
  const observed = { ...silent, keyboard };
  assert.equal(simulatorInputStatus({ expected, initial, observed }), "unchanged");
  assert.equal(simulatorInputStatus({ expected, initial, observed: { ...observed, value: expected } }), "unverified");
  assert.equal(simulatorInputStatus({ expected, initial, observed: { ...typed, keyboard } }), "typed");
});

function runProbe(observations: unknown[], selector = "#plain-name", failure: Error = timeout) {
  const probe = { expected, initial, initialLength: initial.length };
  let i = 0;
  return observeSimulatorInput(selector, probe, async (check: () => Promise<boolean>) => {
    while (i < observations.length) if (await check()) return;
    throw failure;
  }, () => observations[i++]);
}

test("previous trusted input traces and delayed real typing keep the original success criterion", async () => {
  const previous = { stage: "independent field", expected, initialLength: initial.length, observed: typed };
  assert.equal(simulatorInputStatus(previous), "typed");
  assert.equal(simulatorInputStatus({ ...previous, observed: silent }), "unverified");
  assert.equal(await runProbe([silent, typed]), undefined);
  assert.equal(await runProbe([typed], '[data-testid="project-name-input"]'), undefined);
  for (const report of [{ passed: false, phase: "last" }, { simulator: {}, passed: false, phase: "last" }]) {
    finishSafariChecks(report, undefined);
    assert.equal(report.phase, "complete");
    assert.equal(report.passed, true);
  }
});

test("only a silent focused plain input can defer the same error for subsequent Studio checks", async () => {
  const blocked = await runProbe([silent, silent]);
  assert.equal(blocked, timeout);
  const phase = "iPhone plain HTML text entry";
  const report = {
    passed: false, phase: "Second tab stays editable until consent",
    simulator: { plainInputFailure: { phase }, studioChecks: { startupPlayback: "passed", twoTabUpdate: "passed" } },
  };
  assert.throws(() => finishSafariChecks(report, blocked), error => error === timeout);
  assert.equal(report.passed, false);
  assert.equal(report.phase, phase);
  assert.equal(report.simulator.studioChecks.twoTabUpdate, "passed");
  await assert.rejects(runProbe([silent], '[data-testid="project-name-input"]'), timeout);
});

test("a partial edit, focus loss or any input event cannot be hidden by a later silent poll", async () => {
  for (const observation of [
    { ...silent, value: "x".repeat(initial.length) },
    { ...silent, value: expected },
    { ...silent, focused: false },
    { ...silent, events: [[true, "deleteContentBackward", 0]] },
    { ...typed, events: [[false, "insertText", expected.length]] },
    { ...silent, events: null },
  ]) {
    await assert.rejects(runProbe([observation, silent]), timeout);
  }
});

test("a missing observation, driver error, abort or polling fault remains immediately fatal", async () => {
  await assert.rejects(runProbe([]), timeout);
  for (const error of [
    new Error(timeout.message), new DOMException("Abort", "AbortError"),
    new SafariWaitTimeout(timeout.message, { cause: new Error("poll failed") }),
  ]) {
    await assert.rejects(runProbe([silent], "#plain-name", error), cause => cause === error);
  }
});

test("desktop diagnostics observe the cleared field and retain the entry failure without retry", async () => {
  const probe = {};
  const cleared = { length: 0, focused: true };
  const after = { length: 4, focused: false };
  const observations = [cleared, after];
  let entries = 0;
  await assert.rejects(checkDesktopEntry(probe, () => observations.shift(), async () => {
    entries++;
    throw timeout;
  }), error => error === timeout);
  assert.equal(entries, 1);
  assert.deepEqual(probe, { afterClear: cleared, afterAttempt: after });
  const success = {};
  await checkDesktopEntry(success, () => cleared, async () => {});
  assert.deepEqual(success, { afterClear: cleared });
});

test("desktop observation errors cannot turn a failure into a pass or a pass into a failure", async () => {
  const disconnected = () => { throw Error("no driver"); };
  const success = {};
  await checkDesktopEntry(success, disconnected, async () => {});
  assert.deepEqual(success, { afterClear: { diagnosticError: "no driver" } });
  await assert.rejects(checkDesktopEntry({}, disconnected, async () => { throw timeout; }),
    error => error === timeout);
});

test("the grid diagnostic requires two exact silent waits on the independent field then Studio", async () => {
  const field = "#plain-name";
  const title = '[data-testid="project-name-input"]';
  async function attempt(selector: string, observations: unknown[], fault?: Error) {
    const probe = { initial, expected };
    const failure = new SafariWaitTimeout("native entry", { cause: fault });
    const outcome = await observeSimulatorInput(selector, probe, async (check: () => Promise<boolean>) => {
      for (let i = 0; i < observations.length; i++) if (await check()) return;
      throw failure;
    }, () => observations.shift()).catch((error: Error) => error);
    return { probe, outcome };
  }
  const plain = await attempt(field, [silent]);
  const studio = await attempt(title, [silent]);
  const probes = [plain.probe, studio.probe];
  assert.equal(canProbeTouchPersistence(probes, plain.outcome, studio.outcome), true);
  assert.equal(canProbeTouchPersistence(probes, plain.outcome, new SafariWaitTimeout("native entry")), false);
  assert.equal(canProbeTouchPersistence(probes.slice().reverse(), studio.outcome, plain.outcome), false);
  assert.equal(canProbeTouchPersistence([...probes, studio.probe], plain.outcome, studio.outcome), false);
  assert.equal(canProbeTouchPersistence(probes, undefined, studio.outcome), false);
  for (const bad of [
    await attempt(title, []),
    await attempt(title, [typed]),
    await attempt(title, [silent], new Error("poll failed")),
    await attempt(title, [{ ...silent, focused: false }, silent]),
    await attempt(title, [{ ...silent, value: "changed" }, silent]),
    await attempt(title, [{ ...silent, events: [[false, "insertText", 5]] }, silent]),
    await attempt("#another-field", [silent]),
  ]) {
    assert.equal(canProbeTouchPersistence([plain.probe, bad.probe], plain.outcome, bad.outcome), false);
  }
});

test("the touch diagnostic never falls back to element click and requires a trusted sequence", async () => {
  const calls: string[] = [];
  const unsupported = Object.assign(new Error("unsupported"), { driverCode: "unknown command" });
  await assert.rejects(performSimulatorTap(async (method: string, target: string) => {
    calls.push(method + " " + target);
    throw unsupported;
  }, center, "kick", true), unsupported);
  assert.deepEqual(calls, ["POST /actions"]);
  const sequence = [["touchstart", true], ["touchend", true], ["click", true]];
  assert.equal(trustedGridTouch(sequence), true);
  assert.equal(trustedGridTouch(sequence.slice(0, 2)), false);
  assert.equal(trustedGridTouch([...sequence, ["touchcancel", true]]), false);
  assert.equal(trustedGridTouch([...sequence.slice(0, 2), ["click", false]]), false);
  assert.equal(trustedGridTouch(sequence.slice().reverse()), false);
});

test("full first-bar comparison catches lost, duplicated or extra edits across both reloads", () => {
  const cells = ["kick", "snare", "hat"].flatMap(row =>
    Array.from({ length: 16 }, (_, i) => ["basic-step-" + row + "-" + i, String(i % 4 === 0)]));
  const original = drumGridSignature(cells);
  assert.equal(original, "1000".repeat(12));
  const expectedA = drumGridSignature(cells, "basic-step-kick-0");
  assert.notEqual(original, expectedA);
  cells[0][1] = "false";
  assert.equal(drumGridSignature(cells.slice().reverse()), expectedA);
  const expectedB = drumGridSignature(cells, "basic-step-snare-1");
  assert.notEqual(expectedB, expectedA);
  cells[17][1] = "true";
  assert.equal(drumGridSignature(cells), expectedB);
  assert.equal(drumGridSignature(cells, "basic-step-snare-1"), expectedA);
  cells[47][1] = "true";
  assert.notEqual(drumGridSignature(cells), expectedB);
  assert.throws(() => drumGridSignature(cells, "basic-step-kick-16"));
  assert.throws(() => drumGridSignature(cells.slice(1)));
  assert.throws(() => drumGridSignature([cells[1], ...cells.slice(1)]));
  assert.throws(() => drumGridSignature([[cells[0][0], null], ...cells.slice(1)]));
});
