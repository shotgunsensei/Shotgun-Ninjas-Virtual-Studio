import { expect, test } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { VaultRecording } from "../src/lib/creative/recordingCatalog";

const { recordings }: { recordings: VaultRecording[] } = JSON.parse(readFileSync(new URL("../public/vault/catalog-v1.json", import.meta.url), "utf8"));
const first = recordings[0]!;

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem("studio.settings.v1", JSON.stringify({ uiMode: "expert", tutorEnabled: false, autosaveEnabled: false }));
  });
});

test("Vault browsing requests only the index, then one verified WAV serves download and insertion", async ({ page }) => {
  test.setTimeout(60_000);
  const requests: string[] = [];
  page.on("request", request => {
    const { pathname } = new URL(request.url());
    if (pathname.includes("/vault/")) requests.push(pathname);
  });
  await page.goto("/studio?disableAudio=1");
  await page.getByRole("button", { name: "Sound Vault", exact: true }).click();
  const browse = page.getByRole("button", { name: "Browse Sound Vault catalog" });
  await expect(browse).toBeVisible();
  expect(requests).toEqual([]);
  await browse.click();
  const vault = page.getByRole("dialog", { name: "Sound Vault catalog" });
  await expect(vault.getByText(/498 recordings/)).toBeVisible();
  const results = vault.getByRole("list", { name: "Catalog results" });
  await expect(results.getByRole("listitem")).toHaveCount(32);
  const source = vault.getByLabel("Sound source");
  for (const collection of new Set(recordings.map(item => item.collection))) {
    await source.selectOption(collection);
    await expect(vault.getByText(`1–32 of ${recordings.filter(item => item.collection === collection).length}`, { exact: true })).toBeVisible();
  }
  await source.selectOption("recordings");
  for (let n = 1; n < Math.ceil(recordings.length / 32); n++) {
    await vault.getByRole("button", { name: "Next", exact: true }).click();
  }
  await expect(results.getByText(recordings.at(-1)!.name, { exact: true })).toBeVisible();
  await expect(vault.getByRole("button", { name: "Next", exact: true })).toBeDisabled();
  await vault.getByLabel("Content type").selectOption("audio-loop");
  await expect(results.getByRole("listitem")).toHaveCount(5);
  await expect(vault.getByText(/Preview at project tempo/)).toHaveCount(0);
  await vault.getByLabel("Content type").selectOption("");
  await vault.getByLabel("Search catalog").fill(first.name);
  await expect(vault.getByRole("img", { name: first.name + " preview waveform" })).toBeVisible();
  await vault.getByRole("button", { name: "Favorite", exact: true }).click();
  expect(requests).toEqual(["/vault/catalog-v1.json"]);
  if (process.env.STUDIO_PRODUCTION_TEST === "1") {
    await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.state)).toBe("activated");
  }
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    vault.getByRole("button", { name: "Download", exact: true }).click(),
  ]);
  expect(file.suggestedFilename()).toContain(first.id + ".wav");
  expect(createHash("sha256").update(readFileSync(await file.path())).digest("hex")).toBe(first.sha256);
  await vault.getByRole("button", { name: "Add to project", exact: true }).click();
  await expect(vault).toBeHidden();
  await browse.click();
  for (const view of ["favorites", "recent"]) {
    await vault.getByLabel("View", { exact: true }).selectOption(view);
    await expect(results.getByText(first.name, { exact: true })).toBeVisible();
  }
  expect(requests).toEqual(["/vault/catalog-v1.json", `/vault/audio/${first.sha256}.wav`]);
  expect(await page.evaluate(async () => {
    const all = await Promise.all((await caches.keys()).map(async name => (await caches.open(name)).keys()));
    return all.flat().some(r => new URL(r.url).pathname.includes("/vault/audio/"));
  })).toBe(false);
});

test("Vault phone search and recording actions fit 320px", async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/studio?disableAudio=1");
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("button", { name: "Sound Vault", exact: true }).click();
  const vault = page.getByRole("dialog", { name: "Sound Vault catalog" });
  await expect(vault.getByText(/498 recordings/)).toBeVisible();
  await vault.getByLabel("Sound source").selectOption("recordings");
  const width = () => vault.evaluate(el => el.scrollWidth - el.clientWidth);
  await expect.poll(width).toBe(0);
  const longest = recordings.reduce((a, b) => a.name.length > b.name.length ? a : b);
  await vault.getByLabel("Search catalog").fill(longest.name);
  await expect(vault.getByRole("img", { name: longest.name + " preview waveform" })).toBeVisible();
  await expect.poll(width).toBe(0);
  await vault.screenshot({ path: info.outputPath("recordings-phone.png"), animations: "disabled" });
  await vault.getByRole("button", { name: "Add to project" }).click();
  await expect(vault).toBeHidden();
});
