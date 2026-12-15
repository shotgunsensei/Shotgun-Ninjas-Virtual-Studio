import { execFileSync } from "node:child_process";
import { appendFile } from "node:fs/promises";

const { devices } = JSON.parse(execFileSync("xcrun", [
  "simctl", "list", "devices", "available", "--json",
], { encoding: "utf8" }));

const selection = Object.entries(devices)
  .filter(([runtime]) => runtime.includes(".iOS-") &&
    (!process.env.STUDIO_IOS_MAJOR || runtime.includes(`.iOS-${process.env.STUDIO_IOS_MAJOR}-`)))
  .sort(([a], [b]) => b.localeCompare(a, "en", { numeric: true }))
  .map(([runtime, runtimeDevices]) => ({
    runtime,
    // Keep the newest available iOS runtime. Prefer a smaller display on
    // shared runners where rendering a Pro display can delay browser startup.
    iphone: runtimeDevices.find((device) => device.isAvailable && /^iPhone (SE\b|\d+e$)/.test(device.name))
      ?? runtimeDevices.find((device) => device.isAvailable && /^iPhone \d+$/.test(device.name))
      ?? runtimeDevices.find((device) => device.isAvailable && device.name.startsWith("iPhone ")),
  }))
  .find(({ iphone }) => iphone);

if (!selection) throw new Error("The selected Xcode has no available iPhone simulator");

const { iphone, runtime } = selection;
// The verification harness waits for SafariDriver before booting this simulator.
console.log(`Selected ${iphone.name} (${iphone.udid}) on ${runtime}`);

const capabilities = JSON.stringify({
  platformName: "iOS",
  "safari:useSimulator": true,
  "safari:deviceUDID": iphone.udid,
});
console.log(`Safari simulator capabilities ${capabilities}`);
if (process.env.GITHUB_ENV) {
  await appendFile(process.env.GITHUB_ENV, `STUDIO_SAFARI_CAPABILITIES=${capabilities}\n`);
}
