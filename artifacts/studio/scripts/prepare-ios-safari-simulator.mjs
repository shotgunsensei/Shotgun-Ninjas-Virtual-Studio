import { execFileSync } from "node:child_process";
import { appendFile } from "node:fs/promises";

const { devices } = JSON.parse(execFileSync("xcrun", [
  "simctl", "list", "devices", "available", "--json",
], { encoding: "utf8" }));

const selection = Object.entries(devices)
  .filter(([runtime]) => runtime.includes(".iOS-"))
  .sort(([a], [b]) => b.localeCompare(a, "en", { numeric: true }))
  .map(([runtime, runtimeDevices]) => ({
    runtime,
    iphone: runtimeDevices.find((device) => device.isAvailable && device.name.startsWith("iPhone ")),
  }))
  .find(({ iphone }) => iphone);

if (!selection) throw new Error("The selected Xcode has no available iPhone simulator");

const { iphone, runtime } = selection;
console.log(`Preparing ${iphone.name} (${iphone.udid}) on ${runtime}`);
execFileSync("xcrun", ["simctl", "bootstatus", iphone.udid, "-b"], {
  stdio: "inherit",
  timeout: 240_000,
});

const capabilities = JSON.stringify({
  platformName: "iOS",
  "safari:useSimulator": true,
  "safari:deviceUDID": iphone.udid,
});
console.log(`Safari simulator capabilities ${capabilities}`);
if (process.env.GITHUB_ENV) {
  await appendFile(process.env.GITHUB_ENV, `STUDIO_SAFARI_CAPABILITIES=${capabilities}\n`);
}
