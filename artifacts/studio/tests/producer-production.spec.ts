import { test, expect, type Page } from "@playwright/test";

async function open(page: Page, phone = false) {
  const errors: string[] = [],
    outbound: string[] = [],
    requests: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (
      u.pathname.includes("/api/producer/") ||
      u.pathname.includes("/api/cloud/") ||
      u.hostname.includes("openai.com") ||
      u.port === "11434"
    )
      outbound.push(u.pathname);
    if (/NinjaProducer|producer\.worker|\/producer\//i.test(u.pathname)) requests.push(u.pathname);
  });
  await page.addInitScript(() => {
    localStorage.setItem("studio.onboardingShown", "1");
    localStorage.setItem(
      "studio.settings.v1",
      JSON.stringify({
        uiMode: "expert",
        tutorEnabled: false,
        autosaveEnabled: false,
        restoreLastProjectOnLaunch: true,
      }),
    );
  });
  if (phone) await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/studio");
  await page.getByRole("button", { name: phone ? "Menu" : "Learn menu", exact: true }).waitFor();
  expect(requests).toEqual([]);
  if (phone) {
    await page.getByRole("button", { name: "Menu", exact: true }).click();
    await page.getByRole("button", { name: "Ninja Producer", exact: true }).click();
  } else {
    await page
      .getByRole("navigation", { name: "Studio workspaces" })
      .getByRole("button", { name: "Ninja Producer", exact: true })
      .click();
  }
  const panel = page.getByTestId("ninja-producer");
  await expect(panel).toBeVisible();
  return {
    panel,
    errors,
    outbound,
    requests,
    button: (name: string) => panel.getByRole("button", { name, exact: true }),
  };
}
test("Producer previews, compares, saves a preset and reverts one editable transaction offline", async ({
  page,
}, info) => {
  test.setTimeout(95000);
  const { panel, errors, outbound, requests, button } = await open(page);
  await button("Providers").click();
  await panel.getByText("Local audio tools and model check").click();
  await expect(panel.getByText("python producer-audio.py declick mix.wav", { exact: true })).toBeVisible();
  await panel.getByLabel("Verify local ONNX file").setInputFiles({
    name: "untrusted.onnx", mimeType: "application/octet-stream", buffer: Buffer.alloc(230444),
  });
  await expect(panel.getByText(/Checksum mismatch/)).toBeVisible();
  await panel.getByText("Local audio tools and model check").click();
  await button("Check provider availability").click();
  await expect(panel.getByText(/OpenAI unavailable/)).toBeVisible();
  await button("Compose").click();
  await button("Review plan").click();
  const review = panel.getByTestId("producer-review");
  await expect(review).toContainText("145 BPM");
  await expect(review).toContainText("F minor");
  await expect(button("Accept changes")).toBeDisabled();
  await panel.screenshot({ path: info.outputPath("plan.png") });
  await button("Prepare A/B").click();
  await expect(button("B · Suggested")).toBeVisible({ timeout: 30000 });
  await button("B · Suggested").click();
  await expect(button("B · Suggested")).toHaveAttribute("aria-pressed", "true");
  await button("A · Original").click();
  await expect(button("A · Original")).toHaveAttribute("aria-pressed", "true");
  await button("Stop preview").click();
  await review.getByText("Save as preset", { exact: true }).click();
  await review.getByLabel("Preset name").fill("Test variation");
  await button("Save preset").click();
  await button("Discard").click();
  const editorRequests: string[] = [];
  page.on("request", (request) => {
    if (/\/(DrumPads|Keyboard|GuitarPanel|VocalsPanel)-[^/]+\.js/.test(request.url()))
      editorRequests.push(request.url());
  });
  await page.context().setOffline(true);
  await button("Presets").click();
  await button("Test variation").click();
  await review.getByRole("checkbox").check();
  await button("Accept changes").click();
  await expect(panel.getByRole("status")).toContainText("one undoable edit");
  await button("Revert last change").click();
  await button("Redo").click();
  await expect(button("Revert last change")).toBeVisible();
  await button("Revert last change").click();
  expect(editorRequests).toEqual([]);
  await page.context().setOffline(false);
  await button("Mix & audio").click();
  await button("Analyze project audio").click();
  await expect(panel.getByTestId("producer-measurement")).toBeVisible({ timeout: 45000 });
  await expect(panel.getByTestId("producer-measurement")).toContainText("dBTP");
  await panel.screenshot({ path: info.outputPath("measurement.png") });
  expect(requests.some((s) => s.includes("producer.worker"))).toBe(true);
  expect(errors).toEqual([]);
  expect(outbound).toEqual([]);
});
test("Producer is usable on a narrow phone and keeps external providers off", async ({ page }, info) => {
  const { panel, button, errors, outbound } = await open(page, true);
  for (const tab of ["Mix & audio", "Providers", "Presets", "Compose"]) {
    await button(tab).click();
    expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  }
  await button("Cinematic piano").click();
  await expect(panel.getByTestId("producer-review")).toBeVisible();
  await panel.screenshot({ path: info.outputPath("phone.png") });
  await button("Discard").click();
  await panel.getByLabel("Production instruction").fill("delete my song and execute code");
  await button("Review plan").click();
  await expect(panel.getByRole("alert")).toBeVisible();
  await expect(button("Accept changes")).toHaveCount(0);
  expect(errors).toEqual([]);
  expect(outbound).toEqual([]);
});
