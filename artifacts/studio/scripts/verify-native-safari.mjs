import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { createStaticReleaseHandler, readDeployment } from "./static-release-server.mjs";
import {
  SafariWaitTimeout, canProbeTouchPersistence, checkDesktopEntry, drumGridSignature,
  finishSafariChecks, observeSimulatorInput,
  performSimulatorTap, readRecoveryState, recoveryMismatch, startSafariSession, trustedControlClick, trustedGridTouch,
} from "./safari-session.mjs";

const execFileAsync = promisify(execFile);
const repository = fileURLToPath(new URL("../../../", import.meta.url));
const reportFile = process.env.STUDIO_SAFARI_RESULT ?? path.join(
  repository, "artifacts/studio/test-results-native-safari/result.json",
);
const elementKey = "element-6066-11e4-a52e-4f735466cecf";
const testId = (name) => `[data-testid="${name}"]`;
const previousMarker = 'meta[name="studio-safari-predecessor"]';
const diagnosticTimeoutMs = 10_000;
const result = { passed: false, phase: "runner setup" };
const storageMarker = randomUUID();
const driverStopped = new AbortController();
let server;
let driver;
let driverOrigin;
let session;

async function listen(httpServer) {
  await new Promise((resolve, reject) => {
    httpServer.once("error", reject).listen(0, "127.0.0.1", resolve);
  });
  return httpServer.address().port;
}

function close(httpServer) {
  return new Promise((resolve) => {
    httpServer.close(resolve);
    httpServer.closeAllConnections();
  });
}

async function request(method, endpoint, body, timeout = 90_000) {
  const reply = await fetch(driverOrigin + endpoint, {
    method,
    ...(body === undefined ? {} : {
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    signal: AbortSignal.any([driverStopped.signal, AbortSignal.timeout(timeout)]),
  });
  const { value } = await reply.json();
  if (!reply.ok || value?.error) {
    const error = new Error(value?.message ?? `SafariDriver HTTP ${reply.status}`);
    error.driverCode = value?.error;
    throw error;
  }
  return value;
}

const command = (method, endpoint, body, timeout) => request(method, `/session/${session}${endpoint}`, body, timeout);
const execute = (script, ...args) => command("POST", "/execute/sync", { script, args });
const executeAsync = (script, ...args) => command("POST", "/execute/async", { script, args });
const go = (url) => command("POST", "/url", { url });
const switchTab = (handle) => command("POST", "/window", { handle });
// Safari can round performance.timeOrigin differently between reads. A marker
// on this Document survives tab switches and disappears on navigation.
const markDocument = () => execute(
  "return document.__studioSafariFixtureId ??= arguments[0];", randomUUID(),
);

async function until(label, check, timeout = 30_000, signal) {
  const expires = Date.now() + timeout;
  let last;
  while (Date.now() < expires) {
    signal?.throwIfAborted();
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      last = error;
    }
    await delay(200);
  }
  signal?.throwIfAborted();
  throw new SafariWaitTimeout(`Timed out waiting for ${label}${last ? `: ${last.message}` : ""}`, { cause: last });
}

function find(selector, text = null) {
  return until(text ?? selector, () => execute(`
    const [selector, text] = arguments;
    return Array.from(document.querySelectorAll(selector)).find((element) => {
      if (!element.getClientRects().length || element.disabled) return false;
      if (text === null) return true;
      return [element.getAttribute('aria-label'), element.textContent.trim()]
        .some((value) => value && value.replace(/\\s+/g, ' ') === text);
    }) || null;
  `, selector, text));
}

// A layout rectangle can be entirely outside the scrollable phone dialog.
// Center the target and verify hit testing before the real WebDriver click.
async function nativeClick(element, touchOnly = false) {
  if (result.simulator) {
    // Let the dialog settle after scrolling. Centering a moving element and
    // immediately issuing an element click can leave iOS without a tap.
    await execute("arguments[0].scrollIntoView({block:'center',inline:'center',behavior:'instant'})", element);
    // Sample the visible part twice on the page. Two separate SafariDriver
    // commands can take longer than the entire readiness deadline on cold iOS.
    const point = await until("stable iPhone touch target", async () => {
      const check = await executeAsync(`
        const [button, done] = arguments;
        function sample() {
          const rect = button.getBoundingClientRect();
          const left = Math.max(0, rect.left), right = Math.min(innerWidth, rect.right);
          const top = Math.max(0, rect.top), bottom = Math.min(innerHeight, rect.bottom);
          if (!button.isConnected || button.disabled || right-left < 2 || bottom-top < 2)
            return { unavailable: true };
          const x = Math.round((left+right)/2);
          for (const fraction of [0.5, 0.25, 0.75]) {
            const y = Math.round(top+(bottom-top)*fraction);
            if (button.contains(document.elementFromPoint(x, y))) return { x, y };
          }
          return { obscured: true, left, right, top, bottom };
        }
        const first = sample();
        setTimeout(() => {
          const next = sample();
          done({ next, stable: first.x != null && first.x === next.x && first.y === next.y });
        }, 180);
      `, element);
      result.simulator.lastTarget = check;
      return check.stable ? check.next : null;
    }, 60_000, driverStopped.signal);
    const target = { phase: result.phase, ...point };
    (result.touchTargets ??= []).push(target);
    const started = performance.now();
    try {
      target.method = await performSimulatorTap(command, point, element[elementKey], touchOnly);
    } catch (error) {
      target.error = String(error.message).slice(0, 300);
      throw error;
    } finally {
      target.elapsedMs = Math.round(performance.now() - started);
    }
    return;
  }
  await command("POST", `/element/${element[elementKey]}/click`, {});
}

async function click(selector, text) {
  await nativeClick(await find(selector, text));
}

// SafariDriver's Clear Element can modify the displayed value without
// delivering an input event to a controlled field. Exercise actual keyboard
// input on both a plain HTML field and the React editor. Only selection uses
// script. A failure to type must never be recovered by assigning a value.
async function typeOnSimulator(selector, text, stage) {
  const el = await find(selector);
  const probe = { stage, expected: text };
  (result.simulator.typing ??= []).push(probe);
  await nativeClick(el);
  await until("native focus for " + stage,
    () => execute("return document.activeElement === arguments[0]", el), 15000, driverStopped.signal);
  probe.initial = await execute(`
    const field = arguments[0];
    window.__typingEvents = [];
    field.addEventListener("input", e => {
      window.__typingEvents.push([e.isTrusted, e.inputType, field.value.length]);
    }, { passive: true });
    field.setSelectionRange(0, field.value.length);
    return field.value;
  `, el);
  probe.initialLength = probe.initial.length;
  try {
    await command("POST", `/element/${el[elementKey]}/value`, { text });
    const blocked = await observeSimulatorInput(selector, probe,
      check => until("native input for " + stage, check, 15000, driverStopped.signal),
      () => execute(`
        const field = arguments[0];
        return { value: field.value, focused: document.activeElement === field,
          events: window.__typingEvents };
      `, el));
    if (blocked) return blocked;
    await execute("arguments[0].blur()", el);
    await until("committed name for " + stage,
      () => execute("return arguments[0].value === arguments[1]", el, text), 5000, driverStopped.signal);
  } finally {
    console.log("Simulator text input", JSON.stringify(probe));
  }
}

async function setProjectName(name) {
  if (result.simulator) {
    await typeOnSimulator(testId("project-name-input"), name, "Studio project name");
    await expectProjectName(name);
    return;
  }
  const selector = testId("project-name-input");
  const { [elementKey]: input } = await find(selector);
  const probe = { phase: result.phase, expectedLength: name.length };
  (result.desktopTyping ??= []).push(probe);
  await command("POST", `/element/${input}/clear`, {});
  await checkDesktopEntry(probe,
    () => command("POST", "/execute/sync", {
      script: `const field = document.querySelector(arguments[0]);
        return { length: field?.value.length ?? null, focused: !!field && field === document.activeElement };`,
      args: [selector],
    }, diagnosticTimeoutMs),
    async () => {
      await command("POST", `/element/${input}/value`, { text: name });
      await expectProjectName(name);
    });
}

const expectProjectName = (name) => until(`saved project ${name}`, () => execute(
  "return document.querySelector(arguments[0])?.value === arguments[1];",
  testId("project-name-input"), name,
));

async function worker(version) {
  await until(`activated service worker ${version}`, () => executeAsync(`
    const [version, done] = arguments;
    Promise.all([navigator.serviceWorker.getRegistration(), caches.keys()]).then(([registration, keys]) => {
      const controller = navigator.serviceWorker.controller;
      const shells = keys.filter((key) => key.startsWith('sn-studio-shell-'));
      done(controller?.state === 'activated' && controller === registration?.active &&
        shells.length === 1 && shells[0] === 'sn-studio-shell-' + version);
    }, () => done(false));
  `, version));
}

async function openSecondTab(activate = click) {
  const before = await command("GET", "/window/handles");
  try {
    const { handle } = await command("POST", "/window/new", { type: "tab" });
    return handle;
  } catch (error) {
    if (!["unknown command", "unsupported operation"].includes(error.driverCode)) throw error;
    // Older SafariDriver builds lack the New Window endpoint. A real UI click
    // opens a test-only link and lets Safari apply its normal popup policy.
    await execute(`
      const link = document.createElement('a');
      link.id = 'safari-fixture-new-tab';
      link.href = 'about:blank';
      link.target = '_blank';
      link.textContent = 'Open test tab';
      link.style = 'position:fixed;top:0;left:0;z-index:2147483647;background:white;color:black';
      document.body.appendChild(link);
    `);
    await activate("#safari-fixture-new-tab");
    return until("new Safari tab", async () => {
      const handles = await command("GET", "/window/handles");
      return handles.find((handle) => !before.includes(handle));
    });
  }
}

// Both paths require a new tab to find the exact committed revision. A matching
// title alone could be a starter, and a missing grid need not mean a lost save.
async function reopenSavedTab(a, studioUrl, activate = click) {
  const read = () => executeAsync(`
    const [marker, done] = arguments;
    (${readRecoveryState.toString()})(marker).then(done, error => done({ error: error.name }));
  `, storageMarker);
  const recovery = result.recovery = { savedA: await read() };
  await saveReport();
  const b = await openSecondTab(activate);
  assert.notEqual(b, a, "Expected a separate Safari tab");
  await switchTab(b);
  await go(studioUrl);
  await find(testId("basic-studio"));
  recovery.openedB = await read();
  recovery.mismatch = recoveryMismatch(recovery.savedA, recovery.openedB);
  await saveReport();
  if (recovery.mismatch) throw Error(recovery.mismatch);
  return b;
}

async function acceptUpdate(oldDocument, version, entry, activate = click) {
  await activate("button", "Save and reload");
  await until("new Studio document", () => execute(`
    return document.__studioSafariFixtureId !== arguments[0] && location.pathname === '/studio' &&
      !document.querySelector(arguments[1]) && !!document.querySelector(arguments[2]);
  `, oldDocument, previousMarker, testId("basic-studio")));
  await worker(version);
  assert.equal(await execute(`
    return Array.from(document.querySelectorAll('script[type="module"]')).some(
      (script) => script.getAttribute('src') === arguments[0]);
  `, entry), true, "Updated Studio loaded the expected entry");
}

async function requestWorkerUpdate() {
  await executeAsync(`
    const done = arguments[0];
    navigator.serviceWorker.getRegistration().then((registration) => registration.update()).then(
      () => done(true), (error) => done(String(error)));
  `).then((outcome) => assert.equal(outcome, true));
}

// Require hardware-style touch actions for this diagnostic, even where
// SafariDriver supports only the element-click endpoint.
async function touchOnly(selector, text) {
  await nativeClick(await find(selector, text), true);
}

async function witnessedTouch(proof, id) {
  const button = await find(testId(id));
  await execute(`
    const events = window.__gridGesture = [];
    for (const name of ["touchstart", "touchend", "touchcancel", "click"]) {
      arguments[0].addEventListener(name, event => events.push([name, event.isTrusted]),
        { capture: true, passive: true, once: true });
    }
  `, button);
  await nativeClick(button, true);
  await until("trusted touch and click on " + id, async () => {
    const events = proof.gestures[id] = await execute("return window.__gridGesture");
    return trustedGridTouch(events);
  }, 15000, driverStopped.signal);
}

async function readDrumGrid(proof, label, expected) {
  return until("complete first drum bar at " + label, async () => {
    const { track, cells } = await execute(`
      const grid = document.querySelector('[aria-labelledby="basic-beat-heading"]');
      const track = grid?.querySelector('select[aria-label="Drum track"]')?.value;
      const cells = Array.from(grid?.querySelectorAll('button[data-testid^="basic-step-"]') ?? [])
        .filter(button => !button.disabled && button.getClientRects().length &&
          button.getAttribute("aria-label")?.includes(", clip bar 1, step "))
        .map(button => [button.dataset.testid, button.getAttribute("aria-pressed")]);
      return { track, cells };
    `);
    if (!track || (proof.trackId && track !== proof.trackId)) return false;
    const signature = proof.grids[label] = drumGridSignature(cells);
    proof.trackId = track;
    return expected === undefined || signature === expected ? cells : false;
  }, 30000, driverStopped.signal);
}

// This independent diagnostic can only run inside a failed title assertion.
// Use the same worker, reload, entry and old-document checks as the main test.
async function probeTouchPersistence(proof, { a, studioUrl, previousVersion, version, entry, failures, publish }) {
  const phase = name => { result.phase = "Touch persistence · " + name; proof.phase = name; };
  phase("edit in A");
  const initial = await readDrumGrid(proof, "initial");
  const expectedA = proof.expectedA = drumGridSignature(initial, "basic-step-kick-0");
  await witnessedTouch(proof, "basic-step-kick-0");
  await readDrumGrid(proof, "editedA", expectedA);

  phase("manual save in A");
  await witnessedTouch(proof, "basic-save");
  await find('[role="status"]', "Project saved");
  proof.saveAcknowledged = true;
  const oldA = await markDocument();
  phase("reopen in B");
  const b = await reopenSavedTab(a, studioUrl, touchOnly);
  await worker(previousVersion);
  await readDrumGrid(proof, "openedB", expectedA);
  const oldB = await markDocument();
  assert.notEqual(oldB, oldA, "Expected a separate Studio document");
  await saveReport();

  phase("update A");
  publish();
  await switchTab(a);
  assert.equal(await markDocument(), oldA, "Tab A navigated before consent");
  await requestWorkerUpdate();
  await acceptUpdate(oldA, version, entry, touchOnly);
  await readDrumGrid(proof, "updatedA", expectedA);
  const updatedA = await markDocument();

  phase("edit in pending B");
  await switchTab(b);
  await worker(version);
  assert.equal(await markDocument(), oldB, "Tab B navigated before consent");
  assert.equal(await execute("return !!document.querySelector(arguments[0]);", previousMarker), true);
  const restored = await readDrumGrid(proof, "pendingB", expectedA);
  const expectedB = proof.expectedB = drumGridSignature(restored, "basic-step-snare-1");
  await witnessedTouch(proof, "basic-step-snare-1");
  await readDrumGrid(proof, "editedB", expectedB);
  assert.equal(await markDocument(), oldB, "Tab B navigated during its edit");

  phase("save and reload B");
  // No manual save here. Autosave is off and the update must retain the edit.
  await acceptUpdate(oldB, version, entry, touchOnly);
  await readDrumGrid(proof, "updatedB", expectedB);
  const updatedB = await markDocument();
  await switchTab(a);
  assert.equal(await markDocument(), updatedA, "Tab A navigated during Tab B's update");
  assert.deepEqual(failures, [], "All requested JS and CSS loaded");
  proof.documents = { oldA, updatedA, oldB, updatedB };
  proof.phase = "complete";
  proof.passed = true;
}

async function launchSimulatorSafari(deviceUDID) {
  result.phase = "iPhone simulator boot";
  assert.match(deviceUDID, /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i,
    "Set safari:deviceUDID to the selected simulator UUID");
  const options = { killSignal: "SIGKILL", signal: driverStopped.signal };
  result.simulator = { deviceUDID };
  console.log(`Waiting for simulator ${deviceUDID} to boot`);
  const bootStarted = performance.now();
  const boot = await execFileAsync("xcrun", ["simctl", "bootstatus", deviceUDID, "-b"], {
    ...options, timeout: 240_000,
  });
  result.simulator.bootMs = Math.round(performance.now() - bootStarted);
  if (boot.stdout.trim()) console.log(boot.stdout.trim());

  // Use the booted device by UDID without rendering a second copy of the
  // whole display in a Simulator.app window on the shared runner.
  result.phase = "MobileSafari launch";
  const launchStarted = performance.now();
  // On a cold runner, bootstatus can finish before the iOS application
  // services respond. Bound this startup phase separately from app checks.
  console.log("Launching MobileSafari on the selected simulator");
  await execFileAsync("xcrun", ["simctl", "launch", deviceUDID, "com.apple.mobilesafari"], {
    ...options, timeout: 180_000,
  });
  result.simulator.launchMs = Math.round(performance.now() - launchStarted);
  console.log(`MobileSafari launched in ${result.simulator.launchMs} ms`);
}

// Measure the same input on a plain document before loading any Studio code.
// Both the independent control and the distinct, trusted app click are required.
// A partial press here stops the simulator job before loading any Studio code.
async function measureSimulatorTouch() {
  result.phase = "iPhone plain HTML control";
  const control = result.simulator.plainButton = {};
  const start = performance.now();
  await execute(`
    window.controlEvents = [];
    for (const name of ["pointerdown", "pointerup", "touchstart", "touchend", "touchcancel", "pointercancel", "click"]) {
      document.addEventListener(name, event => {
        window.controlEvents.push([name, event.isTrusted, event.target.id, Math.round(event.timeStamp)]);
      }, {capture:true, passive:true});
    }
  `);
  try {
    await click("#plain-button");
    // A cold simulator may deliver the click well after the WebDriver response.
    await until("trusted click on the independent iPhone control", async () => {
      control.events = await command("POST", "/execute/sync", {
        script: "return window.controlEvents", args: [],
      }, diagnosticTimeoutMs);
      control.trusted = trustedControlClick(control.events);
      return control.trusted;
    }, 15_000, driverStopped.signal);
  } catch (error) {
    control.error = String(error.message).slice(0, 300);
    throw error;
  } finally {
    control.elapsedMs = Math.round(performance.now() - start);
    control.status = control.trusted ? "trusted-click" : control.events?.some(([name]) => name === "touchstart")
      ? "incomplete-simulator-gesture" : "control-unverified";
    console.log("Simulator plain button", JSON.stringify(control));
  }
  result.phase = "iPhone plain HTML text entry";
  return typeOnSimulator("#plain-name", "Safari upgrade 18ab", "independent field");
}

async function startSimulatorOnboarding(studioUrl) {
  result.iosStartup = {};
  const selector = testId("starting-mode-blank-project");
  result.phase = "iPhone Studio document readiness";
  // readyState may be complete while the lazy onboarding chunk is still loading.
  // Wait in the page instead of queuing expensive /element lookups on a cold simulator.
  const started = performance.now();
  const element = await until("interactive blank-project button", async () => {
    const state = await command("POST", "/execute/sync", {
      script: `const button = document.querySelector(arguments[0]);
        return { url: location.href, state: document.readyState, root: !!document.getElementById('root'),
          onboarding: !!button, element: button && !button.disabled && button.getClientRects().length ? button : null };`,
      args: [selector],
    }, 30_000);
    const { url, element, ...documentState } = state;
    result.iosStartup.url = url;
    result.iosStartup.document = documentState;
    return element;
  }, 90_000, driverStopped.signal);
  assert.equal(result.iosStartup.url, studioUrl, "Safari reached the expected Studio URL");
  result.iosStartup.readyMs = Math.round(performance.now() - started);
  result.phase = "iPhone Studio onboarding click";
  await execute(`
    window.__studioTapEvents = [];
    for (const name of ["touchstart", "touchend", "pointerdown", "pointerup", "pointercancel", "touchcancel", "contextmenu", "click"]) {
      document.addEventListener(name, event => {
        window.__studioTapEvents.push([name, event.isTrusted, event.target.closest("button")?.dataset.testid, Math.round(event.timeStamp)]);
      }, {capture:true, once:true, passive:true});
    }
    document.addEventListener('click', event => {
      const target = event.target.closest("button");
      window.__studioFirstTap = { trusted: event.isTrusted, button: target?.dataset.testid ?? null };
    }, { capture: true, once: true });
  `);
  await nativeClick(element);
  result.phase = "iPhone quick-start";
  await until("blank starter to open the quick-start", async () => {
    result.iosStartup.afterTap = await execute(`
      const dialog = document.querySelector('[data-testid="help-dialog"]');
      return {
        tap: window.__studioFirstTap ?? null, events: window.__studioTapEvents,
        visibility: document.visibilityState, focused: document.hasFocus(),
        mode: !!dialog?.querySelector('[data-testid="onboarding-mode-step"]'),
        coach: !!dialog?.querySelector('[data-testid="onboarding-coach-step"]'),
        alert: dialog?.querySelector('[role="alert"]')?.textContent ?? null
      };
    `);
    const { tap, coach } = result.iosStartup.afterTap;
    return coach && tap?.trusted && tap.button === "starting-mode-blank-project";
  }, 90_000, driverStopped.signal);
}

async function saveReport() {
  await mkdir(path.dirname(reportFile), { recursive: true });
  await writeFile(reportFile, JSON.stringify(result, null, 2) + "\n");
}

async function captureSimulatorScreenshot(target = result.simulator, filename = "iphone-simulator.png") {
  const screenshot = path.join(path.dirname(reportFile), filename);
  try {
    await mkdir(path.dirname(screenshot), { recursive: true });
    await execFileAsync("xcrun", ["simctl", "io", result.simulator.deviceUDID, "screenshot", screenshot], {
      timeout: 45000, killSignal: "SIGKILL",
    });
    target.screenshot = path.basename(screenshot);
  } catch (error) {
    target.screenshotError = error.message;
  }
}

try {
  assert.equal(process.platform, "darwin", "Native Safari verification requires macOS");
  const deployment = readDeployment(await readFile(path.join(repository, ".replit"), "utf8"), repository);
  const [html, script] = await Promise.all(["index.html", "sw.js"].map(
    (file) => readFile(path.join(deployment.publicDir, file), "utf8"),
  ));
  const version = script.match(/^const CACHE_VERSION = "([^"\r\n]+)";/m)?.[1];
  const entry = html.match(/<script[^>]+src="([^"?]+\/index-[^"?]+\.js)"/)?.[1];
  assert.ok(version && entry, "Build the production Studio artifact before running Safari verification");
  const previousVersion = `${version}-safari-predecessor`;
  const previousHtml = html.replace("</head>", `<meta name="studio-safari-predecessor" content="${previousVersion}"></head>`);
  const previousScript = script.replace(`"${version}"`, `"${previousVersion}"`);
  const staticHandler = createStaticReleaseHandler(deployment);
  const failures = [];
  // A retry must prove that the simulator can render a document before asking
  // SafariDriver for another session. This route never loads Studio or its SW.
  const warmup = `/__safari_warmup/${randomUUID()}`;
  let safariReady = false;
  let updated = false;
  result.studioRequests = [];
  server = createServer((req, res) => {
    const pathname = new URL(req.url, "http://127.0.0.1").pathname;
    res.on("finish", () => {
      if (pathname === "/studio" || pathname === entry) {
        result.studioRequests.push({ pathname, method: req.method, status: res.statusCode, phase: result.phase });
      }
      if (res.statusCode >= 400 && pathname.startsWith("/assets/")) failures.push({ pathname, status: res.statusCode });
    });
    if (pathname === warmup) {
      return res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" })
        .end(`<!doctype html><title>Safari startup</title><script>fetch("${warmup}/ready")</script>`);
    }
    if (pathname === `${warmup}/ready`) {
      safariReady = true;
      return res.writeHead(204, { "cache-control": "no-store" }).end();
    }
    if (pathname === "/__safari_setup") {
      return res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(`<!doctype html>
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>Safari test setup</title>
        <button id="plain-button" style="display:block;margin:25vh auto 12px;width:200px;height:60px;touch-action:manipulation">Tap control</button>
        <input id="plain-name" aria-label="Test name" value="Untitled project" autocorrect="off"
           style="display:block;margin:0 auto;width:200px;font-size:16px;height:40px">`);
    }
    if (!updated && pathname === "/sw.js") {
      return res.writeHead(200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store" }).end(previousScript);
    }
    if (!updated && ["/", "/index.html", "/studio", "/studio/"].includes(pathname)) {
      return res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }).end(previousHtml);
    }
    return staticHandler(req, res);
  });
  const origin = `http://127.0.0.1:${await listen(server)}`;
  result.artifact = {
    entry,
    sha256: createHash("sha256").update(await readFile(path.join(deployment.publicDir, entry))).digest("hex"),
    previousVersion,
    version,
  };

  const capabilities = JSON.parse(process.env.STUDIO_SAFARI_CAPABILITIES ?? "{}");
  const usesSimulator = capabilities["safari:useSimulator"] === true;
  const readinessTimeoutMs = usesSimulator ? 90_000 : 20_000;
  const statusTimeoutMs = 2_000;
  result.phase = "SafariDriver readiness";
  const socket = createServer();
  const driverPort = await listen(socket);
  await close(socket);
  driverOrigin = `http://127.0.0.1:${driverPort}`;
  result.driver = { port: driverPort, readinessTimeoutMs, statusTimeoutMs };
  const launchStarted = performance.now();
  driver = spawn("/usr/bin/safaridriver", ["--port", String(driverPort)], { stdio: "inherit" });
  driver.once("error", (error) => {
    driverStopped.abort(new Error("Could not start SafariDriver", { cause: error }));
  });
  driver.once("exit", (code, signal) => {
    driverStopped.abort(new Error(`SafariDriver exited (${signal ? `signal ${signal}` : `code ${code}`})`));
  });
  await until("SafariDriver readiness", async () => {
    const status = await request("GET", "/status", undefined, statusTimeoutMs);
    if (status?.ready) return true;
    throw new Error(status?.message || "SafariDriver reported it was not ready");
  }, readinessTimeoutMs, driverStopped.signal);
  result.driver.readyAfterMs = Math.round(performance.now() - launchStarted);

  if (usesSimulator) await launchSimulatorSafari(capabilities["safari:deviceUDID"]);

  result.phase = "SafariDriver session creation";
  const openSession = () => request("POST", "/session", {
    capabilities: { alwaysMatch: {
      browserName: "safari",
      ...capabilities,
    } },
  }, usesSimulator ? 240_000 : 90_000);
  const opened = await startSafariSession(openSession, usesSimulator, async message => {
    result.simulator.firstSessionError = message;
    console.warn("MobileSafari was still starting. Checking a blank document before one more session attempt.", message);
    result.phase = "iPhone simulator cold-start recovery";
    const started = performance.now();
    await execFileAsync("xcrun", ["simctl", "openurl", result.simulator.deviceUDID, origin + warmup], {
      timeout: 90_000, killSignal: "SIGKILL", signal: driverStopped.signal,
    });
    await until("MobileSafari to load its startup document", () => safariReady, 60_000, driverStopped.signal);
    result.simulator.warmupMs = Math.round(performance.now() - started);
    await until("SafariDriver after simulator startup", async () =>
      (await request("GET", "/status", undefined, statusTimeoutMs))?.ready, readinessTimeoutMs, driverStopped.signal);
    result.phase = "SafariDriver session creation after recovery";
  });
  session = opened.sessionId;
  result.safari = opened.capabilities;
  if (usesSimulator) {
    assert.equal(result.safari.platformName?.toLowerCase(), "ios", "SafariDriver must use iOS");
    assert.equal(result.safari["safari:useSimulator"], true, "SafariDriver must use the simulator");
  }
  await command("POST", "/timeouts", { script: 8_000, pageLoad: 35_000 });

  result.phase = "Studio startup and playback";
  const a = await command("GET", "/window");
  await go(origin + "/__safari_setup");
  const blockedInput = usesSimulator ? await measureSimulatorTouch() : undefined;
  if (blockedInput) {
    // Keep the original failure even if a separate Studio assertion fails or
    // the driver dies later. No replacement text or simulated DOM events.
    process.exitCode = 1;
    const failure = result.simulator.plainInputFailure = {
      phase: result.phase, error: blockedInput.stack ?? String(blockedInput),
    };
    console.error("Independent simulator input failed. Continuing Studio diagnostics.", failure);
    await saveReport();
    await captureSimulatorScreenshot(failure, "iphone-plain-input.png");
  }
  const checks = usesSimulator ? {
    startupPlayback: "running", rename: "blocked", save: "blocked", twoTabUpdate: "blocked",
  } : undefined;
  if (checks) {
    result.simulator.studioChecks = checks;
    result.phase = "iPhone Studio navigation";
  }
  await execute(`
    localStorage.setItem('studio.settings.v1', arguments[0]);
    localStorage.setItem('studio.safari.fixture', arguments[1]);
  `, JSON.stringify({
    uiMode: "beginner", tutorEnabled: false, autosaveEnabled: false,
  }), storageMarker);
  const studioUrl = origin + "/studio";
  await go(studioUrl);
  if (usesSimulator) {
    await startSimulatorOnboarding(studioUrl);
    result.phase = "Studio startup and playback";
  } else {
    await click(testId("starting-mode-blank-project"));
  }
  await click("button", "Let's go");
  await find(testId("basic-studio"));
  await worker(previousVersion);
  assert.equal(await execute("return !!document.querySelector(arguments[0]);", previousMarker), true);
  await click(testId("basic-starter-beat"));
  await click("button", "Tap to Enable Audio");
  await click("button", "Play");
  result.masterPeakDb = await until("nonzero master output", () => execute(`
    const playback = window.__SN_AUDIO_ENGINE_STATUS__?.playback();
    if (playback?.contextState !== 'running') return null;
    const peak = Math.max(...playback.masterLevels.peakDb);
    return peak > -65 ? peak : null;
  `));
  await click("button", "Stop");
  result.phase = "Save and open a second tab";
  if (checks) {
    checks.startupPlayback = "passed";
    checks.rename = "running";
    if (blockedInput) await saveReport();
  }

  const title = `Safari upgrade ${randomUUID().slice(0, 8)}`;
  try {
    await setProjectName(title);
  } catch (titleError) {
    if (checks && canProbeTouchPersistence(result.simulator.typing, blockedInput, titleError)) {
      const titlePhase = result.phase;
      checks.rename = "failed";
      const proof = result.simulator.touchPersistence = {
        passed: false, phase: "starting", grids: {}, gestures: {},
        titleError: titleError.stack ?? String(titleError),
      };
      try {
        await saveReport();
        await captureSimulatorScreenshot(proof, "iphone-title-input.png");
        await probeTouchPersistence(proof, {
          a, studioUrl, previousVersion, version, entry, failures, publish: () => { updated = true; },
        });
      } catch (error) {
        proof.error = error.stack ?? String(error);
        console.error("Independent drum-grid persistence probe failed", error);
      } finally {
        result.phase = titlePhase;
      }
    }
    throw titleError;
  }
  if (checks) { checks.rename = "passed"; checks.save = "running"; }
  await click(testId("basic-save"));
  await find('[role="status"]', "Project saved");
  if (checks) { checks.save = "passed"; checks.twoTabUpdate = "running"; }
  const oldA = await markDocument();
  const b = await reopenSavedTab(a, studioUrl);
  await expectProjectName(title);
  const oldB = await markDocument();

  result.phase = "First tab accepts";
  updated = true;
  await switchTab(a);
  await requestWorkerUpdate();
  await acceptUpdate(oldA, version, entry);
  await expectProjectName(title);
  const updatedA = await markDocument();

  result.phase = "Second tab stays editable until consent";
  await switchTab(b);
  await worker(version);
  assert.equal(await markDocument(), oldB, "Tab B navigated before consent");
  assert.equal(await execute("return !!document.querySelector(arguments[0]);", previousMarker), true);
  const edited = `${title} edited in B`;
  await setProjectName(edited);
  await acceptUpdate(oldB, version, entry);
  await expectProjectName(edited);
  const updatedB = await markDocument();
  await switchTab(a);
  assert.equal(await markDocument(), updatedA, "Tab A navigated during Tab B's update");
  assert.deepEqual(failures, [], "All requested JS and CSS loaded");
  result.documents = { oldA, updatedA, oldB, updatedB };
  if (checks) checks.twoTabUpdate = "passed";
  finishSafariChecks(result, blockedInput);
} catch (error) {
  const checks = result.simulator?.studioChecks;
  for (const key of Object.keys(checks ?? {})) if (checks[key] === "running") checks[key] = "failed";
  result.error = error.stack ?? String(error);
  result.driverCode = error.driverCode ?? error.cause?.driverCode;
  console.error(error);
  if (error.cause instanceof Error) {
    result.errorCauses = [];
    for (let cause = error.cause; cause instanceof Error; cause = cause.cause) {
      result.errorCauses.push({ name: cause.name, message: cause.message, code: cause.code });
    }
  }
  process.exitCode = 1;
  if (result.simulator) await captureSimulatorScreenshot();
  if (session) {
    result.page = await command("POST", "/execute/sync", { script: `
      return { url: location.href, text: document.body.innerText.slice(0, 2000),
        plainControlEvents: window.controlEvents, onboardingEvents: window.__studioTapEvents,
        buttons: Array.from(document.querySelectorAll('button')).filter((x) => x.getClientRects().length)
          .map((x) => x.getAttribute('aria-label') || x.textContent.trim()).slice(0, 60),
        controller: navigator.serviceWorker?.controller?.state };
    `, args: [] }, diagnosticTimeoutMs).catch(() => undefined);
  }
} finally {
  if (session) await command("DELETE", "", undefined, diagnosticTimeoutMs).catch(() => undefined);
  driver?.kill();
  if (server) await close(server);
  await saveReport();
  console.log(JSON.stringify(result, null, 2));
}
