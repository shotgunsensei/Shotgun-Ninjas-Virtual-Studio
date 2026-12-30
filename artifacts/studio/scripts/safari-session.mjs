// A booted simulator can still be showing the home screen. Require a script
// in a blank document to answer, with a different URL for every launch.
export function simulatorStartupPage() {
  const path = "/__safari_warmup/" + crypto.randomUUID();
  let received = false;
  return {
    path,
    acknowledge(method, pathname) {
      if (method !== "POST" || pathname !== path + "/ready") return false;
      received = true;
      return true;
    },
    ready: () => received,
  };
}

// Retry only a definite driver rejection before there is a session.
// A client timeout is ambiguous and must never create a second session.
export async function startSafariSession(open, simulator, onRetry) {
  try {
    return await open();
  } catch (error) {
    if (!simulator || error?.driverCode !== "session not created" ||
        !/session timed out while connecting to a Safari instance|host application never became ready/i.test(error.message)) throw error;
    await onRetry(error.message);
    return open();
  }
}

// A single page-side check prepares the cold starter. No event is dispatched
// here. The driver still has to deliver a real gesture at the verified point.
export async function prepareSimulatorTarget(target) {
  const onboarding = typeof target === "string";
  const button = onboarding ? document.querySelector(target) : target;
  const page = onboarding ? {
    url: location.href, state: document.readyState, root: !!document.getElementById("root"),
    onboarding: !!button,
  } : undefined;
  if (!button || button.disabled || !button.getClientRects().length) return { page, stable: false };
  button.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
  function sample() {
    const rect = button.getBoundingClientRect();
    const left = Math.max(0, rect.left), right = Math.min(innerWidth, rect.right);
    const top = Math.max(0, rect.top), bottom = Math.min(innerHeight, rect.bottom);
    if (!button.isConnected || button.disabled || right - left < 2 || bottom - top < 2)
      return { unavailable: true };
    const x = Math.round((left + right) / 2);
    for (const fraction of [0.5, 0.25, 0.75]) {
      const y = Math.round(top + (bottom - top) * fraction);
      if (button.contains(document.elementFromPoint(x, y))) return { x, y };
    }
    return { obscured: true, left, right, top, bottom };
  }
  const first = sample();
  await new Promise(resolve => setTimeout(resolve, 180));
  const next = sample();
  const stable = first.x != null && first.x === next.x && first.y === next.y;
  if (stable && onboarding && !window.__studioTapEvents) {
    window.__studioTapEvents = [];
    for (const name of ["touchstart", "touchend", "pointerdown", "pointerup", "pointercancel", "touchcancel", "contextmenu", "click"]) {
      document.addEventListener(name, event => {
        const id = event.target.closest("button")?.dataset.testid ?? null;
        window.__studioTapEvents.push([name, event.isTrusted, id, Math.round(event.timeStamp)]);
        if (name === "click") window.__studioFirstTap = { trusted: event.isTrusted, button: id };
      }, { capture: true, once: true, passive: true });
    }
  }
  return { page, next, stable, element: stable ? button : null };
}

// Some Safari releases deliver the lift only on Release Actions. Never inspect
// the page between the gesture and release. Never retry an ambiguous gesture.
// https://github.com/garrytan/gstack/issues/3058
// https://bugs.webkit.org/show_bug.cgi?id=322937
export async function performSimulatorTap(command, point, elementId, touchOnly = false) {
  // A 100 ms hold stretched to 2408 ms on iOS 18 under load. Keep
  // down and up in consecutive ticks in one command to avoid a long press.
  try {
    await command("POST", "/actions", { actions: [{
      type: "pointer", id: "finger", parameters: { pointerType: "touch" },
      actions: [
        { type: "pointerMove", origin: "viewport", duration: 0, x: point.x, y: point.y },
        { type: "pointerDown", button: 0 },
        { type: "pointerUp", button: 0 },
      ],
    }] });
  } catch (error) {
    // Only an unsupported initial command guarantees the touch was not sent.
    if (touchOnly || !["unsupported operation", "unknown command"].includes(error?.driverCode)) throw error;
    await command("POST", `/element/${elementId}/click`, {});
    return "element-click";
  }
  // Keep this out of the fallback catch. A failed release could follow a real
  // click. A second tap might start playback twice or accept a different dialog.
  try {
    await command("DELETE", "/actions", undefined, 15_000);
  } catch (error) {
    throw new Error("SafariDriver failed to release the simulator touch", { cause: error });
  }
  return "touch-and-release";
}

export function trustedControlClick(events) {
  return Array.isArray(events) && events.some(([name, trusted, id]) =>
    name === "click" && trusted === true && id === "plain-button");
}

// A clean expiration of the polling loop is distinct from a driver timeout,
// aborted session, failed command or JavaScript exception.
export class SafariWaitTimeout extends Error {}

// Executed in the fixture page. Count trusted keyboard activity without
// logging keys. Only the separate input trace can qualify text entry.
export function watchSimulatorField(field) {
  const keyboard = { keydown: 0, keypress: 0, keyup: 0, beforeinput: 0, compositionstart: 0 };
  const events = [];
  field.__studioTyping = { keyboard, events };
  for (const name of Object.keys(keyboard)) {
    field.addEventListener(name, event => {
      if (event.isTrusted) keyboard[name]++;
    }, { passive: true });
  }
  field.addEventListener("input", event => {
    events.push([event.isTrusted, event.inputType, field.value.length]);
  }, { passive: true });
  field.setSelectionRange(0, field.value.length);
  return field.value;
}

export function readSimulatorField(field) {
  return { value: field.value, focused: document.activeElement === field, ...field.__studioTyping };
}

export function simulatorInputStatus({ expected, initial, observed }) {
  if (!observed || !Array.isArray(observed.events)) return "unverified";
  // Successful traces from earlier runs contain initialLength but no initial.
  if (typeof expected === "string" && observed.value === expected &&
      observed.events.some(event => event?.[0] === true)) return "typed";
  if (typeof initial === "string" && initial !== expected &&
      observed.focused === true && observed.value === initial &&
      observed.events.length === 0) return "unchanged";
  return "unverified";
}

// Tie the observed silence to this exact wait. A later failed blur, command
// or assertion cannot qualify based on a probe's last recorded value.
const silentInputs = new WeakMap();

// Called only after SafariDriver accepts Send Keys. Continue to gather Studio
// evidence only if every successful observation of the independent input was
// focused, byte-for-byte unchanged and silent. Never retry a key or a tap.
export async function observeSimulatorInput(selector, probe, wait, read) {
  let unchanged = true;
  let samples = 0;
  try {
    await wait(async () => {
      probe.observed = await read();
      samples++;
      const status = simulatorInputStatus(probe);
      if (status !== "unchanged") unchanged = false;
      return status === "typed";
    });
  } catch (error) {
    if (!unchanged || samples === 0 || !(error instanceof SafariWaitTimeout) ||
        error.cause !== undefined) throw error;
    silentInputs.set(probe, { selector, error });
    probe.silentTimeout = true;
    if (selector !== "#plain-name") throw error;
    return error;
  }
}

export function canProbeTouchPersistence(typing, plainError, titleError) {
  if (!Array.isArray(typing) || typing.length !== 2) return false;
  const matches = (probe, selector, error) => {
    const receipt = silentInputs.get(probe);
    return receipt?.selector === selector && receipt.error === error &&
      simulatorInputStatus(probe) === "unchanged";
  };
  return matches(typing[0], "#plain-name", plainError) &&
    matches(typing[1], '[data-testid="project-name-input"]', titleError);
}

export function trustedGridTouch(events) {
  if (!Array.isArray(events) || events.length !== 3) return false;
  return ["touchstart", "touchend", "click"].every((name, i) =>
    events[i]?.[0] === name && events[i]?.[1] === true);
}

const drumRows = ["kick", "snare", "hat"];
const drumCells = drumRows.flatMap(row =>
  Array.from({ length: 16 }, (_, i) => "basic-step-" + row + "-" + i));

// The signature encodes every cell, including off steps. Predict the exact
// post-edit state from the observed state before tapping a single button.
export function drumGridSignature(cells, toggle) {
  if (!Array.isArray(cells) || cells.length !== drumCells.length ||
      (toggle !== undefined && !drumCells.includes(toggle))) throw Error("Invalid Basic drum grid");
  const byId = new Map(cells);
  return drumCells.map(id => {
    const state = byId.get(id);
    if (state !== "true" && state !== "false") throw Error("Missing or invalid drum cell " + id);
    return (state === "true") !== (toggle === id) ? "1" : "0";
  }).join("");
}

// The fixture owns both documents. Give Safari a user-initiated, same-origin
// navigation from A, with no project selection, marker or other data in the URL.
export function addStudioTabLink() {
  const link = document.createElement("a");
  link.id = "safari-fixture-new-tab";
  link.href = location.origin + "/studio";
  link.target = "_blank";
  link.rel = "opener";
  link.textContent = "Open test tab";
  link.style.cssText = "position:fixed;top:20%;left:20%;z-index:2147483647;background:white;color:black;padding:16px";
  link.addEventListener("click", () => setTimeout(() => link.remove(), 0), { once: true });
  document.body.appendChild(link);
}

// Sent as a self-contained function to the fixture browser. Read only metadata
// and key existence. Don't load the project body, recordings or a draft.
export async function readRecoveryState(marker) {
  const state = {
    origin: location.origin,
    onboarding: !!document.querySelector('[data-testid="onboarding-mode-step"]'),
    track: document.querySelector('select[aria-label="Drum track"]')?.value ?? null,
  };
  let db;
  try {
    state.marker = localStorage.getItem("studio.safari.fixture") === marker;
    state.onboardingShown = localStorage.getItem("studio.onboardingShown") === "1";
    const settings = JSON.parse(localStorage.getItem("studio.settings.v1") ?? "{}");
    state.restore = settings.restoreLastProjectOnLaunch !== false;
    // WebKit can list an empty database after an aborted first open. Never
    // issue open against a clean profile. Keep the abort for a deletion race.
    if (typeof indexedDB.databases !== "function") return { ...state, error: "DatabaseListUnavailable" };
    const name = "shotgun-ninjas-studio";
    if (!(await indexedDB.databases()).some(info => info.name === name)) return { ...state, database: false };
    db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(name);
      request.onupgradeneeded = () => {
        request.transaction.abort();
        resolve(null);
      };
      request.onerror = event => { event.preventDefault(); reject(request.error); };
      request.onsuccess = () => resolve(request.result);
    });
    state.database = !!db;
    if (!db) return state;
    const tx = db.transaction(["meta", "projects"], "readonly");
    const meta = tx.objectStore("meta");
    await new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error("Metadata read aborted"));
      const saved = meta.get("lastSaved");
      saved.onsuccess = () => { state.saved = saved.result?.projectId ?? null; };
      const pointer = meta.get("lastProject");
      pointer.onsuccess = () => {
        state.project = pointer.result?.lastProjectId ?? null;
        if (typeof state.project !== "string" || !state.project) return;
        const count = tx.objectStore("projects").count(state.project);
        count.onsuccess = () => { state.row = count.result === 1; };
        const revision = meta.get("revision:" + state.project);
        revision.onsuccess = () => { state.revision = revision.result?.revision ?? null; };
      };
    });
  } catch (error) {
    state.error = error.name || "StorageError";
  } finally {
    db?.close();
  }
  return state;
}

export function recoveryMismatch(a, b) {
  if (a.error) return "A storage read failed: " + a.error;
  if (b.error) return "B storage read failed: " + b.error;
  if (a.origin !== b.origin) return "Studio origin changed between tabs";
  for (const [tab, state] of [["A", a], ["B", b]]) {
    if (!state.marker) return tab + " missing the fixture localStorage marker";
    if (!state.restore) return tab + " has automatic restore disabled";
    if (state.database === false) return tab + " has no Studio database";
    if (!state.project) return tab + " missing the last project pointer";
    if (!state.row) return tab + " missing the saved project record";
    if (state.project !== state.saved) return tab + " pointer disagrees with the last Save";
    if (!Number.isSafeInteger(state.revision) || state.revision < 1) return tab + " missing the saved revision";
  }
  if (a.project !== b.project) return "Tabs point to different projects";
  if (a.revision !== b.revision) return "Tabs see different saved revisions";
  if (b.onboarding) return "Tab B shows onboarding despite matching saved metadata";
  return null;
}

// A successful Studio run never compensates for a failed control.
export function finishSafariChecks(report, blockedInput) {
  if (blockedInput) {
    report.phase = report.simulator.plainInputFailure.phase;
    throw blockedInput;
  }
  report.phase = "complete";
  report.passed = true;
}

// Reading field state must neither satisfy a project-name assertion nor
// hide the original failure if SafariDriver stops responding.
export async function checkDesktopEntry(probe, observe, enterAndVerify) {
  const snapshot = async () => {
    try {
      return await observe();
    } catch (error) {
      return { diagnosticError: String(error.message).slice(0, 300) };
    }
  };
  probe.afterClear = await snapshot();
  try {
    await enterAndVerify();
  } catch (error) {
    probe.afterAttempt = await snapshot();
    throw error;
  }
}
