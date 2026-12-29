import { defineConfig, devices } from "@playwright/test";
import { fileURLToPath } from "node:url";
import config from "./playwright.config";

const port = Number(process.env.STUDIO_TEST_PORT ?? "5175");
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("STUDIO_TEST_PORT must be an integer between 1 and 65535");
}
const staticServer = fileURLToPath(
  new URL("./scripts/static-release-server.mjs", import.meta.url),
);
const legacyPrecache = process.env.STUDIO_ALLOW_LEGACY_PRECACHE_BURST === "1";
if (legacyPrecache && !process.env.STUDIO_PREVIOUS_PUBLIC_DIR) {
  throw new Error("STUDIO_ALLOW_LEGACY_PRECACHE_BURST requires STUDIO_PREVIOUS_PUBLIC_DIR");
}
const chromium = config.projects ?? [];
const crossBrowser = [
  "basic-production.spec.ts",
  "project-open.spec.ts",
  "pcm-production.spec.ts",
  "pwa-upgrade.spec.ts",
  "vault-recordings-production.spec.ts",
  "producer-production.spec.ts",
];
const chromiumProjects = legacyPrecache
  // Recreate an already-installed predecessor without changing its worker.
  // Stock Chromium limits installing workers to three outstanding fetches.
  ? chromium.map((project) => ({
    ...project,
    use: {
      ...project.use,
      launchOptions: {
        ...project.use?.launchOptions,
        args: [
          ...(project.use?.launchOptions?.args ?? []),
          "--disable-features=ThrottleInstallingServiceWorker",
        ],
      },
    },
  }))
  : chromium;

export default defineConfig({
  ...config,
  projects: [
    ...chromiumProjects,
    ...(process.env.STUDIO_TEST_FIREFOX === "1" ? [{
      name: "firefox",
      testMatch: crossBrowser,
      use: { ...devices["Desktop Firefox"] },
    }] : []),
    ...(process.env.STUDIO_TEST_WEBKIT === "1" ? [{
      name: "webkit",
      testMatch: crossBrowser,
      use: { ...devices["Desktop Safari"] },
    }] : []),
  ],
  testMatch: [
    "static-release.spec.ts",
    "project-open.spec.ts",
    "pcm-production.spec.ts",
    "producer-production.spec.ts",
    "vault-recordings-production.spec.ts",
    "release-select-startup.spec.ts",
    "basic-production.spec.ts",
    "pwa-upgrade.spec.ts",
  ],
  outputDir: "test-results-production",
  reporter: [
    ["./scripts/playwright-exit-reporter.cjs"],
    ["html", { open: "never", outputFolder: "playwright-report/release" }],
  ],
  use: { ...config.use, baseURL: `http://127.0.0.1:${port}` },
  webServer: {
    command: `"${process.execPath}" "${staticServer}"`,
    url: `http://127.0.0.1:${port}`,
    timeout: 30_000,
    reuseExistingServer: false,
    env: {
      STUDIO_TEST_PORT: String(port),
      BASE_PATH: "/",
      REPL_ID: "",
      NODE_ENV: "production",
    },
  },
});
