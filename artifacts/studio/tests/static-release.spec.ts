import { expect, test } from "@playwright/test";

test.skip(
  process.env.STUDIO_PRODUCTION_TEST !== "1",
  "Built static release verification",
);

test("static release identifies its source and UTC build", async ({request}) => {
  const response = await request.get("/studio-build.json");
  expect(response.ok()).toBeTruthy();
  const build = await response.json();
  expect(build.version).toMatch(/^\d+\.\d+\.\d+/);
  expect(build.revision).toMatch(/^[a-f0-9]{40}$/);
  expect(new Date(build.builtAt).toISOString()).toEqual(build.builtAt);
});

test("first Studio visit caches Basic for offline reload without opening Advanced panels", async ({ page, context }) => {
  const unexpected: string[] = [];
  page.on("request", request => {
    if (/\/(Timeline|LeftBrowser|MelodicInspector|NinjaProducer|SoundVault)-/.test(request.url()) ||
        /\/downloads\/afterglow-/.test(request.url()) ||
        new URL(request.url()).pathname.endsWith("/images/studio-workspace.png")) unexpected.push(request.url());
  });
  await page.addInitScript(() => localStorage.setItem("studio.onboardingShown", "1"));
  await page.goto("/studio");
  await expect(page.getByTestId("basic-studio")).toBeVisible();
  await expect(page.getByTestId("studio-cache-ready")).toBeVisible({ timeout: 15000 });
  await context.setOffline(true);
  try {
    await page.reload({waitUntil:"domcontentloaded"});
    await expect(page.getByTestId("basic-studio")).toBeVisible();
    await expect(page.getByTestId("project-name-input")).toBeEditable();
    expect(unexpected).toEqual([]);
  } finally {
    await context.setOffline(false);
  }
});

test("a missing shell revokes Offline readiness until an online reload repairs it", async ({ page, context }) => {
  await page.addInitScript(() => localStorage.setItem("studio.onboardingShown", "1"));
  await page.goto("/studio");
  const ready = page.getByTestId("studio-cache-ready");
  await expect(ready).toBeVisible({ timeout: 15000 });
  const removed = await page.evaluate(async () => {
    const name = (await caches.keys()).find(key => key.startsWith("sn-studio-shell-"));
    if (!name) throw new Error("Expected an installed shell");
    const shell = await caches.open(name);
    const removed = await Promise.all([shell.delete("/index.html"), shell.delete("/")]);
    window.dispatchEvent(new Event("online"));
    return removed;
  });
  expect(removed).toEqual([true, true]);
  await expect(ready).toBeHidden();
  await expect(page.getByTestId("project-name-input")).toBeEditable();
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(ready).toBeVisible({ timeout: 15000 });
  await context.setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("project-name-input")).toBeEditable();
});

test("a first save before the offline confirmation survives a connection cut", async ({ page, context }) => {
  // Delay the worker request to exercise the window between gaining control
  // and confirming that the current editor resources are in cache.
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    if (sessionStorage.getItem("cache-check-paused")) return;
    sessionStorage.setItem("cache-check-paused", "1");
    const send = ServiceWorker.prototype.postMessage;
    ServiceWorker.prototype.postMessage = function (...args: unknown[]) {
      if ((args[0] as { type?: string })?.type === "CHECK_STUDIO_CACHE") {
        document.documentElement.dataset.checkPending = "true";
        return;
      }
      return Reflect.apply(send, this, args);
    };
  });
  await page.goto("/studio");
  await page.getByTestId("project-name-input").fill("Before confirmation");
  await page.getByTestId("basic-save").click();
  await expect(page.getByText("Project saved", { exact: false }).first()).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-check-pending", "true", { timeout: 15000 });
  await expect(page.getByTestId("studio-cache-ready")).toBeHidden();
  await context.setOffline(true);
  try {
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("project-name-input").or(
      page.getByRole("button", { name: /Retry Studio|Check startup files/ }),
    ).first()).toBeVisible();
  } finally {
    await context.setOffline(false);
  }
  await page.reload();
  await expect(page.getByTestId("project-name-input")).toHaveValue("Before confirmation");
  await expect(page.getByTestId("studio-cache-ready")).toBeVisible({ timeout: 15000 });
});

test.describe("uncached startup", () => {
  test.use({ serviceWorkers: "block" });
  test("an interrupted editor import can reopen the saved song in a clean tab", async ({page, context}) => {
    await page.addInitScript(() => localStorage.setItem("studio.onboardingShown", "1"));
    await page.goto("/studio");
    await page.getByTestId("project-name-input").fill("Recovered song");
    await page.getByTestId("basic-save").click();
    await expect(page.getByText("Project saved", {exact: false}).first()).toBeVisible();
    await page.route(/\/assets\/BasicStudio-[\w-]{8}\.js$/, route => route.abort());
    await page.reload();
    const check = page.getByRole("button", {name: "Check startup files"});
    await expect(check).toBeVisible();
    // Cache Storage can regain this URL while WebKit still retains its failed
    // preload. A storage hit alone must never mark the import as repaired.
    await page.evaluate(async () => {
      const script = document.querySelector<HTMLLinkElement>('link[href*="/BasicStudio-"]');
      if (!script) throw new Error("Missing BasicStudio preload");
      const cache = await caches.open("test-recovered");
      await cache.put(script.href, new Response("export default 1", { headers: {"Content-Type":"text/javascript"} }));
    });
    await check.click();
    await expect(page.getByText(/Some files are unavailable/)).toBeVisible();
    await page.unrouteAll();
    await check.click();
    await expect(check).toBeHidden();
    await expect(page.getByText(/Some files are unavailable/)).toBeHidden();
    const retry = page.getByRole("link", {name: "Open Studio in a new tab"});
    await expect(retry).toBeVisible();
    await expect(page.getByRole("button", {name: "Export recovery data"})).toBeVisible();
    const [reopened] = await Promise.all([context.waitForEvent("page"), retry.click()]);
    await expect(reopened.getByTestId("project-name-input")).toHaveValue("Recovered song");
    await expect(retry).toBeVisible();
    await reopened.close();
  });
  for (const name of ["App", "index"]) {
  test(`missing ${name} script gives a cold-start retry without clearing site data`, async ({page}) => {
    await page.addInitScript(() => localStorage.setItem("studio.onboardingShown", "1"));
    await page.goto("/studio");
    await page.getByTestId("project-name-input").fill("Cold start " + name);
    await page.getByTestId("basic-save").click();
    await expect(page.getByText("Project saved", { exact: false }).first()).toBeVisible();
    await page.route(new RegExp("/assets/" + name + "-[\\w-]{8}\\.js$"), route => route.abort());
    await page.reload();
    const retry = page.getByRole("button", { name: "Retry Studio" });
    await expect(retry).toBeVisible();
    if (name === "App") {
      // A plain reload can reuse WebKit's failed preloads indefinitely.
      // Retry while disconnected, then require a fresh read before navigation.
      await retry.click();
      await expect(page.getByText(/Some files are unavailable/)).toBeVisible();
    }
    await page.unrouteAll();
    const refreshed = name === "App" ? page.waitForRequest(r =>
      r.resourceType() === "fetch" && /\/App-[\w-]{8}\.js$/.test(r.url())) : undefined;
    await retry.click();
    if (refreshed) await refreshed;
    await expect(page.getByTestId("basic-studio")).toBeVisible();
    await expect(page.getByTestId("project-name-input")).toHaveValue("Cold start " + name);
    expect(await page.evaluate(() => localStorage.getItem("studio.onboardingShown"))).toBe("1");
  });
  }
});

for (const route of ["/", "/studio"]) {
  test(`built static ${route} loads directly and after reload without runtime or asset errors`, async ({
    page,
  }) => {
    const errors: string[] = [];
    const scripts: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    page.on("requestfailed", (request) =>
      errors.push(`Request failed: ${request.url()}`),
    );
    page.on("response", (response) => {
      if (response.status() >= 400)
        errors.push(`HTTP ${response.status()}: ${response.url()}`);
    });
    page.on("request", (request) => {
      const url = new URL(request.url());
      // Tone creates AudioWorklets from in-memory blob URLs. Assert that
      // network-loaded scripts come from built assets, while retaining audio.
      if (
        request.resourceType() === "script" &&
        ["http:", "https:"].includes(url.protocol)
      ) {
        scripts.push(url.pathname);
      }
    });
    const response = await page.goto(route, { waitUntil: "networkidle" });
    expect(response?.status()).toBe(200);
    const viewport = page.locator('head meta[name="viewport"]');
    await expect(viewport).toHaveCount(1);
    const viewportContent = (await viewport.getAttribute("content")) ?? "";
    expect(viewportContent).toContain("width=device-width");
    expect(viewportContent).toMatch(/initial-scale=1(?:\.0)?(?:,|$)/);
    expect(viewportContent).not.toMatch(
      /maximum-scale|user-scalable\s*=\s*(?:no|0)/i,
    );
    if (route === "/studio") {
      await expect(
        page.getByTestId("onboarding-version-beginner"),
      ).toBeVisible();
      await page.getByTestId("starting-mode-blank-project").click();
      await page.getByRole("button", { name: /let.?s go/i }).click();
      await expect(page.getByTestId("basic-studio")).toBeVisible();
      await expect(page.getByTestId("project-name-input")).toBeEditable();
    } else {
      await expect(
        page.getByRole("button", { name: /launch studio/i }).first(),
      ).toBeVisible();
    }
    const reloaded = await page.reload({ waitUntil: "networkidle" });
    expect(reloaded?.status()).toBe(200);
    await expect(viewport).toHaveAttribute("content", viewportContent);
    if (route === "/studio")
      await expect(page.getByTestId("basic-studio")).toBeVisible();
    else
      await expect(
        page.getByRole("button", { name: /launch studio/i }).first(),
      ).toBeVisible();
    expect(scripts.length).toBeGreaterThan(0);
    expect(
      scripts.every((url) => url.startsWith("/assets/")),
      scripts.join("\n"),
    ).toBe(true);
    expect(errors).toEqual([]);
  });
}

test("built mobile routes retain browser zoom and a device-width layout", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const route of ["/", "/studio"]) {
    const response = await page.goto(`${route}?disableAudio=1`, {
      waitUntil: "networkidle",
    });
    expect(response?.status()).toBe(200);
    const viewport = page.locator('head meta[name="viewport"]');
    await expect(viewport).toHaveCount(1);
    const content = (await viewport.getAttribute("content")) ?? "";
    expect(content).toContain("width=device-width");
    expect(content).not.toMatch(/maximum-scale|user-scalable\s*=\s*(?:no|0)/i);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(391);
    await page.screenshot({
      path: testInfo.outputPath(
        route === "/" ? "mobile-landing.png" : "mobile-studio.png",
      ),
    });
  }
});

test("configured information routes load directly and unknown resources keep their 404", async ({
  request,
}) => {
  for (const route of [
    "/studio/",
    "/changelog",
    "/changelog/",
    "/credits",
    "/credits/",
    "/press",
    "/press/",
  ]) {
    const response = await request.get(`${route}?disableAudio=1`);
    expect(response.status(), route).toBe(200);
    expect(response.headers()["content-type"]).toContain("text/html");
  }
  for (const route of [
    "/missing-page",
    "/assets/missing.js",
    "/src/main.tsx",
    "/api/healthz",
  ]) {
    expect((await request.get(route)).status(), route).toBe(404);
  }
});
