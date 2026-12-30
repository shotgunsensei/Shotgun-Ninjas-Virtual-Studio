import { expect, test, type Page } from "@playwright/test";
import { fileURLToPath } from "node:url";
import {
  addStudioTabLink, readRecoveryState, readSimulatorField, recoveryMismatch, simulatorInputStatus, watchSimulatorField,
} from "../scripts/safari-session.mjs";

test("the Safari field observer distinguishes a trusted key from a committed edit", async ({ page }) => {
  await page.setContent('<input value="Untitled project">');
  const field = page.locator("input");
  await field.click();
  const initial = await field.evaluate(watchSimulatorField);
  const expected = "Studio 18";
  await field.press("Shift");
  const untouched = await field.evaluate(readSimulatorField);
  expect(untouched.keyboard.keydown).toBe(1);
  expect(untouched.keyboard.keyup).toBe(1);
  expect(simulatorInputStatus({ initial, expected, observed: untouched })).toBe("unchanged");
  await field.pressSequentially(expected);
  const observed = await field.evaluate(readSimulatorField);
  expect(observed.keyboard.beforeinput).toBeGreaterThan(0);
  expect(simulatorInputStatus({ initial, expected, observed })).toBe("typed");
});

test("a phone-sized second tab reopens the saved drum edit and the recovery probe distinguishes isolated storage", async ({
  page, context, browser,
}) => {
  test.setTimeout(60_000);
  const viewport = { width: 390, height: 844 };
  const marker = "recovery-control";
  await page.setViewportSize(viewport);
  // Set up only A. No initialization scripts should run in either new tab.
  await page.route("**/__safari_setup", route => route.fulfill({ contentType: "text/html", body: "<title>Setup</title>" }));
  await page.goto("/__safari_setup");
  await page.evaluate((value) => {
    localStorage.setItem("studio.safari.fixture", value);
    localStorage.setItem("studio.settings.v1", JSON.stringify({
      uiMode: "beginner", tutorEnabled: false, autosaveEnabled: false,
    }));
  }, marker);
  await page.goto("/studio");
  await page.getByTestId("starting-mode-blank-project").click();
  await page.getByRole("button", { name: /let.?s go/i }).click();
  await page.getByTestId("basic-starter-beat").click();
  const kick = page.getByTestId("basic-step-kick-0");
  await expect(kick).toHaveAttribute("aria-pressed", "true");
  await kick.click();
  await expect(kick).toHaveAttribute("aria-pressed", "false");
  await page.getByTestId("basic-save").click();
  await expect(page.getByRole("status").filter({ hasText: "Project saved" }).first()).toBeVisible();
  const saved = await page.evaluate(readRecoveryState, marker);
  const second = await context.newPage();
  await second.setViewportSize(viewport);
  await second.goto("/studio");
  await expect(second.getByTestId("basic-studio")).toBeVisible();
  const reopened = await second.evaluate(readRecoveryState, marker);
  expect(recoveryMismatch(saved, reopened)).toBeNull();
  expect(reopened.track).toBeTruthy();
  expect(reopened.track).toBe(saved.track);
  await expect(second.getByTestId("basic-step-kick-0")).toHaveAttribute("aria-pressed", "false");

  await page.bringToFront();
  await page.evaluate(addStudioTabLink);
  const link = page.locator("#safari-fixture-new-tab");
  const studioUrl = new URL("/studio", page.url()).href;
  await expect(link).toHaveAttribute("href", studioUrl);
  const popup = page.waitForEvent("popup");
  await link.click();
  const linked = await popup;
  await linked.setViewportSize(viewport);
  await expect(linked.getByTestId("basic-studio")).toBeVisible();
  await expect(linked).toHaveURL(studioUrl);
  const fromLink = await linked.evaluate(readRecoveryState, marker);
  expect(recoveryMismatch(saved, fromLink)).toBeNull();
  expect(fromLink.track).toBe(saved.track);
  await expect(linked.getByTestId("basic-step-kick-0")).toHaveAttribute("aria-pressed", "false");
  await expect(link).toHaveCount(0);

  const isolated = await browser.newContext();
  try {
    const control = await isolated.newPage();
    const setup = new URL("/__safari_setup", page.url()).href;
    await control.route(setup, route => route.fulfill({ contentType: "text/html", body: "<title>Fresh context</title>" }));
    await control.goto(setup);
    expect(await control.evaluate(async () => (await indexedDB.databases()).length)).toBe(0);
    const empty = await control.evaluate(readRecoveryState, marker);
    expect(empty.marker).toBe(false);
    expect(empty.database).toBe(false);
    expect(recoveryMismatch(saved, empty)).toMatch(/marker/);
    expect(await control.evaluate(async () => (await indexedDB.databases()).length)).toBe(0);
  } finally {
    await isolated.close();
  }
});

async function start(page: Page, restore: boolean) {
  await page.addInitScript((enabled) => {
    localStorage.setItem("studio.onboardingShown", "1");
    if (!localStorage.getItem("studio.settings.v1")) {
      localStorage.setItem(
        "studio.settings.v1",
        JSON.stringify({
          uiMode: "expert",
          tutorEnabled: false,
          autosaveEnabled: false,
          restoreLastProjectOnLaunch: enabled,
          defaultBpm: 137,
          confirmBeforeOverwrite: false,
        }),
      );
    }
  }, restore);
  await page.goto("/studio");
  await page.getByTestId("project-name-input").waitFor();
}

async function openSaved(page: Page, name: string) {
  await page.getByTestId("open-load-dialog").click();
  const row = page
    .getByRole("dialog", { name: "Load project" })
    .getByText(name, { exact: true })
    .locator("../..");
  await Promise.all([
    page.waitForEvent("domcontentloaded"),
    row.getByRole("button", { name: "Open", exact: true }).click(),
  ]);
  await expect(page.getByTestId("project-name-input")).toHaveValue(name);
}

for (const restore of [false, true]) {
  test(`Open honors the selected copy once with automatic restore ${restore ? "on" : "off"}`, async ({
    page,
    context,
  }) => {
    test.setTimeout(60000);
    await start(page, restore);
    const title = page.getByTestId("project-name-input");
    const initial = await title.inputValue();
    const bpm = page.getByLabel("BPM — project tempo", { exact: true }).first();
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true }).first();
    await button("Sound Vault").click();
    await button("Browse Sound Vault catalog").click();
    const vault = page.getByRole("dialog", { name: "Sound Vault catalog" });
    await vault
      .locator("summary")
      .filter({ hasText: "Reference sessions" })
      .click();
    await vault
      .getByLabel("Reference session", { exact: true })
      .selectOption("0");
    await button("Save session copy").click();
    await expect(
      vault.getByText(/Saved 01 Window Lines separately/),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(vault).toBeHidden();
    await expect(title).toHaveValue(initial);
    await openSaved(page, "01 Window Lines");
    await expect(bpm).toHaveValue("146");

    const edited = "Window Lines alternate";
    await title.fill(edited);
    await title.blur();
    await bpm.press("ArrowUp");
    await bpm.blur();
    await expect(bpm).toHaveValue("147");
    await button("Save project").click();
    await expect(
      page.getByText("Project saved", { exact: true }).first(),
    ).toBeVisible();
    if (!restore && process.env.STUDIO_PRODUCTION_TEST === "1") {
      await expect(page.getByTestId("studio-cache-ready")).toBeVisible({
        timeout: 15000,
      });
      await context.setOffline(true);
    }
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(title).toHaveValue(restore ? edited : initial);
    await openSaved(page, edited);
    await expect(bpm).toHaveValue("147");
    expect(
      await page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("studio.settings.v1")!)
            .restoreLastProjectOnLaunch,
      ),
    ).toBe(restore);
  });
}

test("Import, Save as, New and the sidebar select the intended project with restore off", async ({
  page,
}) => {
  test.setTimeout(60000);
  await start(page, false);
  const title = page.getByTestId("project-name-input");
  await page.getByTestId("open-load-dialog").click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByTestId("load-project-backup").click();
  await (
    await chooser
  ).setFiles(
    fileURLToPath(
      new URL("../public/sessions/07-field-notes.snproj.json", import.meta.url),
    ),
  );
  await Promise.all([
    page.waitForEvent("domcontentloaded"),
    page.getByTestId("import-summary-confirm").click(),
  ]);
  await expect(title).toHaveValue("07 Field Notes");
  await page.getByTestId("project-menu").click();
  page.once("dialog", (dialog) => dialog.accept("Field Notes alternate"));
  await Promise.all([
    page.waitForEvent("domcontentloaded"),
    page.getByRole("menuitem", { name: "Save as" }).click(),
  ]);
  await expect(title).toHaveValue("Field Notes alternate");
  await page.getByTestId("project-menu").click();
  await Promise.all([
    page.waitForEvent("domcontentloaded"),
    page.getByRole("menuitem", { name: "New project" }).click(),
  ]);
  await expect(
    page.getByLabel("BPM — project tempo", { exact: true }).first(),
  ).toHaveValue("137");
  await page.getByRole("tab", { name: "Projects" }).click();
  await Promise.all([
    page.waitForEvent("domcontentloaded"),
    page.getByRole("button", { name: "Field Notes alternate" }).click(),
  ]);
  await expect(title).toHaveValue("Field Notes alternate");
  await expect(
    page.getByLabel("BPM — project tempo", { exact: true }).first(),
  ).toHaveValue("66");
});
