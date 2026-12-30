import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer, type RequestListener } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import {
  createStaticReleaseHandler,
  readDeployment,
} from "../scripts/static-release-server.mjs";

const repositoryRoot = fileURLToPath(new URL("../../../", import.meta.url));
const predecessorDir = process.env.STUDIO_PREVIOUS_PUBLIC_DIR;
const previousReleaseMeta = 'meta[name="studio-test-previous-release"]';

// The client accepting the update writes the one-use project selection.
// Only older releases, through rc.19, relied on the shared last save.
async function usesLegacySelection() {
  if (!predecessorDir) return false;
  const { version } = JSON.parse(await readFile(path.join(predecessorDir, "studio-build.json"), "utf8"));
  if (typeof version !== "string" || !version) throw new Error("Missing predecessor build version");
  const match = /^4\.6\.0-rc\.(\d+)$/.exec(version);
  return match !== null && Number(match[1]) < 20;
}

test.skip(
  process.env.STUDIO_PRODUCTION_TEST !== "1",
  "Built static release verification",
);

function sha256(bytes: Buffer) {
  return createHash("sha256").update(bytes).digest("hex");
}

function serveBytes(response: Parameters<RequestListener>[1], body: Buffer, contentType: string, headOnly: boolean) {
  response.writeHead(200, {
    "Content-Type": `${contentType}; charset=utf-8`,
    "Content-Length": body.length,
    "Cache-Control": "no-store",
  }).end(headOnly ? undefined : body);
}

async function readRelease(publicDir: string) {
  const [html, worker] = await Promise.all([
    readFile(path.join(publicDir, "index.html"), "utf8"),
    readFile(path.join(publicDir, "sw.js"), "utf8"),
  ]);
  const entry = html.match(/<script[^>]+src="([^"?]+\/index-[^"?]+\.js)"/)?.[1];
  const version = worker.match(/^const CACHE_VERSION = "([^"\r\n]+)";/m)?.[1];
  if (!entry || !version) throw new Error(`Missing built entry or worker version in ${publicDir}`);
  return { html, worker, entry, version, bytes: await readFile(path.join(publicDir, entry)) };
}

async function startVersionedHost() {
  const deployment = readDeployment(
    await readFile(path.join(repositoryRoot, ".replit"), "utf8"),
    repositoryRoot,
  );
  const candidate = await readRelease(deployment.publicDir);
  const candidateHandler: RequestListener = createStaticReleaseHandler(deployment);
  let predecessor: Awaited<ReturnType<typeof readRelease>>;
  let requestListener: RequestListener;
  if (predecessorDir) {
    const publicDir = path.resolve(predecessorDir);
    predecessor = await readRelease(publicDir);
    requestListener = createStaticReleaseHandler({ ...deployment, publicDir });
  } else {
    // CI has one build. Give its document a fixture-only release marker and
    // worker generation while retaining the compiled asset graph unchanged.
    const version = `${candidate.version}-predecessor`;
    const worker = candidate.worker.replace(`"${candidate.version}"`, `"${version}"`);
    const html = candidate.html.replace("</head>", `<meta name="studio-test-previous-release" content="${version}"></head>`);
    predecessor = { ...candidate, version, worker, html };
    const markedHtml = Buffer.from(html);
    const aliases = new Map<string, [Buffer, string]>([
      ["/sw.js", [Buffer.from(worker), "text/javascript"]],
      ...["/", "/index.html", "/studio", "/studio/"].map(
        (route): [string, [Buffer, string]] => [route, [markedHtml, "text/html"]],
      ),
    ]);
    requestListener = (request, response) => {
      const override = aliases.get(new URL(request.url ?? "/", "http://localhost").pathname);
      if (!override) return candidateHandler(request, response);
      const [body, contentType] = override;
      serveBytes(response, body, contentType, request.method === "HEAD");
    };
  }
  if (candidate.version === predecessor.version || (predecessorDir && candidate.entry === predecessor.entry)) {
    throw new Error("The predecessor must use a different worker version and entry URL");
  }
  const server = createServer((request, response) => requestListener(request, response));
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing release server address");
  return {
    candidate,
    predecessor,
    origin: `http://127.0.0.1:${address.port}`,
    publish: () => { requestListener = candidateHandler; },
    close: () => new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    }),
  };
}

async function expectEntry(page: Page, { entry, bytes }: Awaited<ReturnType<typeof readRelease>>) {
  await expect(page.locator(`script[type="module"][src="${entry}"]`)).toHaveCount(1);
  const digest = await page.evaluate(async (pathname) => {
    const loaded = performance.getEntriesByName(new URL(pathname, location.origin).href, "resource");
    if (!loaded.length) return null;
    const resource = await fetch(pathname);
    if (!resource.ok) return null;
    const hash = await crypto.subtle.digest("SHA-256", await resource.arrayBuffer());
    return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
  }, entry);
  expect(digest, `Loaded entry ${entry}`).toBe(sha256(bytes));
}

function updateButton(page: Page) {
  return page.getByRole("button", { name: /^(reload to update|save and reload)$/i });
}

async function expectControllerGeneration(page: Page, version: string, allowActivating = false) {
  await expect.poll(() => page.evaluate(async (allowActivating) => {
    const registration = await navigator.serviceWorker.getRegistration();
    const controller = navigator.serviceWorker.controller;
    const activeState = controller?.state === "activated" || (allowActivating && controller?.state === "activating");
    return {
      controlled: activeState && controller === registration?.active,
      shells: (await caches.keys()).filter((key) => key.startsWith("sn-studio-shell-")),
    };
  }, allowActivating)).toEqual({ controlled: true, shells: [`sn-studio-shell-${version}`] });
}

async function acceptUpdate(
  page: Page,
  release: Awaited<ReturnType<typeof readRelease>>,
  isChromium: boolean,
  options: { allowActivating?: boolean; phoneAdvanced?: boolean } = {},
) {
  const [response] = await Promise.all([
    page.waitForResponse(
      (received) => received.request().isNavigationRequest() && new URL(received.url()).pathname === "/studio",
      { timeout: 20_000 },
    ),
    page.waitForEvent("framenavigated", {
      predicate: (frame) => frame === page.mainFrame() && new URL(frame.url()).pathname === "/studio",
      timeout: 20_000,
    }),
    updateButton(page).click(),
  ]);
  expect(response.status()).toBe(200);
  // Playwright reports worker-backed responses through Chromium's transport.
  if (isChromium) expect(response.fromServiceWorker()).toBe(true);
  const studio = options.phoneAdvanced
    ? page.getByRole("button", { name: "Menu", exact: true })
    : page.getByTestId("basic-studio");
  await expect(studio).toBeVisible();
  await expectControllerGeneration(page, release.version, options.allowActivating);
  await expect(page.locator(previousReleaseMeta)).toHaveCount(0);
  await expectEntry(page, release);
  await expect(updateButton(page)).toHaveCount(0);
}

test("two Studio tabs update after individual consent and keep the local project", async ({ context, browserName }, testInfo) => {
  test.setTimeout(120_000);
  const legacySelection = await usesLegacySelection();
  const host = await startVersionedHost();
  const title = `Service worker release ${randomUUID()}`;
  const titleB = `Second song ${randomUUID()}`;
  const errors: string[] = [];
  const isChromium = browserName === "chromium";
  // Exercise Firefox and WebKit startup with the normal audio configuration.
  const studioUrl = `${host.origin}/studio?${isChromium ? "disableAudio=1&" : ""}swTab=A#arrangement`;
  const landingUrl = `${host.origin}/${isChromium ? "?disableAudio=1" : ""}`;
  try {
    await context.addInitScript(() => {
      if (!localStorage.getItem("studio.settings.v1")) {
        localStorage.setItem("studio.settings.v1", JSON.stringify({
          uiMode: "beginner", tutorEnabled: false, autosaveEnabled: false,
        }));
      }
    });
    const a = await context.newPage();
    const b = await context.newPage();
    const landing = predecessorDir ? await context.newPage() : null;
    const watched = [["A", a], ["B", b], ["Landing", landing]] as const;
    for (const [label, page] of watched) {
      if (!page) continue;
      page.on("pageerror", (error) => errors.push(`${label}: ${error.message}`));
      page.on("response", (response) => {
        if (response.url().startsWith(`${host.origin}/`) && response.status() >= 400) {
          errors.push(`${label}: HTTP ${response.status()} ${response.url()}`);
        }
      });
    }
    await a.goto(studioUrl);
    await expect(a.getByTestId("onboarding-version-beginner")).toBeVisible();
    await a.getByTestId("starting-mode-blank-project").click();
    await a.getByRole("button", { name: /let.?s go/i }).click();
    await expect(a.getByTestId("basic-studio")).toBeVisible();
    await expectControllerGeneration(a, host.predecessor.version);
    await expectEntry(a, host.predecessor);
    if (!predecessorDir) await expect(a.locator(previousReleaseMeta)).toHaveCount(1);

    // The previous app mounted update UI only in Studio. Entering from the
    // landing page also covers the worker's document-creation URL behavior.
    await b.goto(landingUrl);
    await b.getByRole("button", { name: /launch studio/i }).first().click();
    await expect(b.getByTestId("basic-studio")).toBeVisible();
    await expectEntry(b, host.predecessor);
    if (!predecessorDir) await expect(b.locator(previousReleaseMeta)).toHaveCount(1);
    const documentB = await b.evaluate(() => performance.timeOrigin);
    if (landing) {
      await landing.goto(landingUrl);
      await expect(landing.getByRole("button", { name: /launch studio/i }).first()).toBeVisible();
      await expectEntry(landing, host.predecessor);
    }

    // Name B so losing its selection and booting a fresh demo cannot pass.
    // A saves last and must remain the ordinary launch target.
    if (!legacySelection) {
      await b.getByTestId("project-name-input").fill(titleB);
      await b.getByTestId("basic-save").click();
      await expect(b.getByRole("status").filter({ hasText: "Project saved" }).first()).toBeVisible();
    }
    await a.getByTestId("project-name-input").fill(title);
    await a.getByTestId("basic-save").click();
    await expect(a.getByRole("status").filter({ hasText: "Project saved" }).first()).toBeVisible();
    const installedVersion = await a.evaluate(() => localStorage.getItem("studio.lastSeenVersion"));

    host.publish();
    await a.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.update());
    await expect(updateButton(a)).toBeVisible();
    await expect(updateButton(b)).toBeVisible();
    // Older clients reload on controllerchange. In WebKit that document can
    // retain a stale "activating" state while the second tab sees "activated".
    const legacyWebKit = browserName === "webkit" && Boolean(predecessorDir);
    await acceptUpdate(a, host.candidate, isChromium, { allowActivating: legacyWebKit });
    const firstReloadControllerState = await a.evaluate(() => navigator.serviceWorker.controller?.state);
    await expect(a).toHaveURL(studioUrl);
    await expect(a.getByTestId("project-name-input")).toHaveValue(title);
    const updatedDocumentA = await a.evaluate(() => performance.timeOrigin);
    await expectControllerGeneration(b, host.candidate.version);
    expect(await b.evaluate(() => performance.timeOrigin)).toBe(documentB);
    if (!predecessorDir) await expect(b.locator(previousReleaseMeta)).toHaveCount(1);
    await expect(b.getByTestId("project-name-input")).toBeEditable();
    await expect(updateButton(b)).toBeVisible();
    if (!legacySelection) await expect(b.getByTestId("project-name-input")).toHaveValue(titleB);
    const savedTitle = legacySelection ? title : titleB;
    const titleAfterUpdate = predecessorDir ? savedTitle : `${titleB} edited in B`;
    if (!predecessorDir) {
      // Autosave is disabled in this context. The update button must save this
      // edit before it reloads the document under the newly active worker.
      await b.getByTestId("project-name-input").fill(titleAfterUpdate);
    }
    await acceptUpdate(b, host.candidate, isChromium);
    await expect(b.getByTestId("project-name-input")).toHaveValue(titleAfterUpdate);
    await expect(a.getByTestId("project-name-input")).toHaveValue(title);
    expect(await a.evaluate(() => performance.timeOrigin)).toBe(updatedDocumentA);
    if (landing) {
      const document = await landing.evaluate(() => performance.timeOrigin);
      const updatedVersion = await landing.evaluate(() => localStorage.getItem("studio.lastSeenVersion"));
      const [studioChunk] = await Promise.all([
        landing.waitForResponse(
          (response) => /\/assets\/App-[^/?]+\.js$/.test(response.url()),
          { timeout: 20_000 },
        ),
        landing.getByRole("button", { name: /launch studio/i }).first().click(),
      ]);
      expect(studioChunk.status()).toBe(200);
      if (isChromium) expect(studioChunk.fromServiceWorker()).toBe(true);
      await expect(landing.getByTestId("basic-studio")).toBeVisible();
      expect(await landing.evaluate(() => performance.timeOrigin)).toBe(document);
      // The still-open landing page starts the old Studio after another tab
      // has recorded the new version. A genuine version change opens its
      // release notes over the update prompt. Follow the visible UI.
      if (installedVersion && updatedVersion && installedVersion !== updatedVersion) {
        const notes = landing.getByRole("dialog", { name: "What's new" });
        await expect(notes.getByText("v" + installedVersion, { exact: true })).toBeVisible();
        await notes.getByRole("button", { name: "Close", exact: true }).click();
        await expect(notes).toBeHidden();
      }
      await acceptUpdate(landing, host.candidate, isChromium);
      await expect(landing.getByTestId("project-name-input")).toHaveValue(title);
    }
    expect(errors).toEqual([]);
    await testInfo.attach("worker-generations", {
      contentType: "application/json",
      body: JSON.stringify({
        predecessor: { version: host.predecessor.version, entry: host.predecessor.entry },
        candidate: { version: host.candidate.version, entry: host.candidate.entry, sha256: sha256(host.candidate.bytes) },
        exactPredecessor: Boolean(predecessorDir),
        legacySelection,
        firstReloadControllerState,
        legacyPrecacheThrottleDisabled: process.env.STUDIO_ALLOW_LEGACY_PRECACHE_BURST === "1",
      }, null, 2),
    });
  } finally {
    await host.close();
  }
});

test("Advanced phone tabs can save and accept an update independently", async ({ context, browserName }) => {
  test.skip(Boolean(predecessorDir), "Archived releases may predate the update prompt in Advanced phone mode");
  test.setTimeout(120_000);
  const host = await startVersionedHost();
  const isChromium = browserName === "chromium";
  const studioUrl = `${host.origin}/studio${isChromium ? "?disableAudio=1" : ""}`;
  const projectName = (page: Page) => page.getByRole("textbox", { name: "Project name", exact: true });
  try {
    await context.addInitScript(() => {
      if (!localStorage.getItem("studio.settings.v1")) {
        localStorage.setItem("studio.settings.v1", JSON.stringify({
          uiMode: "expert", tutorEnabled: false, autosaveEnabled: false,
        }));
      }
    });
    const a = await context.newPage();
    const b = await context.newPage();
    await a.setViewportSize({ width: 390, height: 844 });
    await b.setViewportSize({ width: 390, height: 844 });
    await a.goto(studioUrl);
    await a.getByTestId("onboarding-version-expert").click();
    await a.getByTestId("starting-mode-blank-project").click();
    await a.getByRole("button", { name: /let.?s go/i }).click();
    await expect(projectName(a)).toBeEditable();
    await expectControllerGeneration(a, host.predecessor.version);
    await b.goto(studioUrl);
    await expect(projectName(b)).toBeEditable();
    await expectControllerGeneration(b, host.predecessor.version);

    const documentB = await b.evaluate(() => performance.timeOrigin);
    const title = `Advanced phone ${randomUUID()}`;
    await projectName(b).fill(title);
    host.publish();
    await a.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.update());
    await expect(updateButton(a)).toBeVisible();
    await expect(updateButton(b)).toBeVisible();
    await acceptUpdate(a, host.candidate, isChromium, { phoneAdvanced: true });
    await expectControllerGeneration(b, host.candidate.version);
    expect(await b.evaluate(() => performance.timeOrigin)).toBe(documentB);
    await expect(projectName(b)).toHaveValue(title);
    await acceptUpdate(b, host.candidate, isChromium, { phoneAdvanced: true });
    await expect(projectName(b)).toHaveValue(title);
  } finally {
    await host.close();
  }
});

test("Save and reload keeps each tab's project once when launch restore is off", async ({ context, browserName }) => {
  test.skip(await usesLegacySelection(), "Clients through rc.19 cannot write the one-use selection");
  test.setTimeout(90000);
  const host = await startVersionedHost();
  const isChromium = browserName === "chromium";
  const url = host.origin + "/studio";
  try {
    await context.addInitScript(() => {
      if (localStorage.getItem("studio.settings.v1")) return;
      localStorage.setItem("studio.onboardingShown", "1");
      localStorage.setItem("studio.settings.v1", JSON.stringify({
        uiMode: "beginner", tutorEnabled: false, autosaveEnabled: false,
        restoreLastProjectOnLaunch: false,
      }));
    });
    const a = await context.newPage();
    const b = await context.newPage();
    for (const [tab, name] of [[a, "Session A"], [b, "Session B"]] as const) {
      await tab.goto(url);
      await expect(tab.getByTestId("basic-studio")).toBeVisible();
      await expectControllerGeneration(tab, host.predecessor.version);
      await tab.getByTestId("project-name-input").fill(name);
      await tab.getByTestId("basic-save").click();
      await expect(tab.getByRole("status").filter({ hasText: "Project saved" }).first()).toBeVisible();
    }
    // A is clean and the shared pointer now names B. B must also save its
    // uncommitted edit when it accepts the update independently.
    await b.getByTestId("project-name-input").fill("Edited session B");
    host.publish();
    await a.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.update());
    await expect(updateButton(a)).toBeVisible();
    await expect(updateButton(b)).toBeVisible();
    await acceptUpdate(a, host.candidate, isChromium);
    if (predecessorDir) await expectEntry(b, host.predecessor);
    else await expect(b.locator(previousReleaseMeta)).toHaveCount(1);
    await acceptUpdate(b, host.candidate, isChromium);
    await expect.soft(a.getByTestId("project-name-input")).toHaveValue("Session A");
    await expect.soft(b.getByTestId("project-name-input")).toHaveValue("Edited session B");
    await b.reload({ waitUntil: "domcontentloaded" });
    await expect(b.getByTestId("project-name-input")).toHaveValue("Cyber Dojo Demo");
  } finally {
    await host.close();
  }
});
