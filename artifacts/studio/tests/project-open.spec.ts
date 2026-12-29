import { expect, test, type Page } from "@playwright/test";
import { fileURLToPath } from "node:url";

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
