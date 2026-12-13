import { createHash } from "node:crypto";
import { readFile, realpath, stat, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";
import { importSfz } from "../src/lib/audio/instrumentImport";

interface Zone {
  instrument: string;
  rootMidi: number;
  lowMidi: number;
  highMidi: number;
  lowVelocity: number;
  highVelocity: number;
  roundRobin: number;
  sha256: string;
  file: string;
  bytes: number;
}

const { values, positionals } = parseArgs({
  options: { "held-notes": { type: "boolean" } },
  allowPositionals: true,
});
const [directory] = positionals;
if (!directory || positionals.length !== 1) throw new Error("Usage: build:staged-sfz [--held-notes] <verified stage directory>");
const held = values["held-notes"];
const root = await realpath(directory);
const manifestPath = join(root, "MANIFEST.json");
if ((await stat(manifestPath)).size > 1024 * 1024) throw new Error("Staging manifest exceeds 1 MiB.");
const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as { schemaVersion: number; disposition: string; samples: Zone[] };
if (manifest.schemaVersion !== 1 || manifest.disposition !== "staging" || !Array.isArray(manifest.samples) || !manifest.samples.length || manifest.samples.length > 2048) {
  throw new Error("Use a version-1 factory staging manifest.");
}

const instruments = new Map<string, Zone[]>();
for (const zone of manifest.samples) {
  if (!/^[a-z0-9-]+$/.test(zone.instrument) || !/^[a-f0-9]{64}$/.test(zone.sha256) || zone.file !== `audio/${zone.sha256}.wav` ||
      ![zone.rootMidi, zone.lowMidi, zone.highMidi, zone.lowVelocity, zone.highVelocity, zone.roundRobin, zone.bytes].every(Number.isSafeInteger)) {
    throw new Error("The staging manifest references an invalid instrument zone.");
  }
  const group = instruments.get(zone.instrument) ?? [];
  group.push(zone);
  instruments.set(zone.instrument, group);
}

const files: { name: string; contents: string; count: number }[] = [];
for (const [instrument, zones] of instruments) {
  if (zones.length > 128 || zones.reduce((sum, zone) => sum + zone.bytes, 0) > 48 * 1024 * 1024) throw new Error(`${instrument} exceeds Studio’s import budget.`);
  const layers = new Map<string, Zone[]>();
  for (const zone of zones) {
    if (zone.bytes < 44 || zone.bytes > 48 * 1024 * 1024) throw new Error("Invalid sample byte count.");
    const key = [zone.lowMidi, zone.highMidi, zone.lowVelocity, zone.highVelocity].join("/");
    const group = layers.get(key) ?? [];
    group.push(zone);
    layers.set(key, group);
  }
  const content = [held ? "<global> loop_mode=no_loop ampeg_release=0.25" : "<global> loop_mode=one_shot"];
  const media: File[] = [];
  for (const group of layers.values()) {
    group.sort((a, b) => a.roundRobin - b.roundRobin);
    for (const [index, zone] of group.entries()) {
      if (zone.roundRobin !== index + 1) throw new Error(`${instrument} has a missing or duplicate round robin.`);
      const path = join(root, zone.file);
      if (await realpath(path) !== path || (await stat(path)).size !== zone.bytes) throw new Error(`Invalid staged path or size: ${zone.file}`);
      const bytes = await readFile(path);
      if (createHash("sha256").update(bytes).digest("hex") !== zone.sha256) throw new Error(`Sample changed after staging: ${zone.file}`);
      const file = new File([Uint8Array.from(bytes)], basename(path), { type: "audio/wav" });
      Object.defineProperty(file, "webkitRelativePath", { value: `stage/${zone.file}` });
      media.push(file);
      content.push(`<region> sample=${zone.file} lokey=${zone.lowMidi} hikey=${zone.highMidi} pitch_keycenter=${zone.rootMidi} lovel=${zone.lowVelocity} hivel=${zone.highVelocity} seq_length=${group.length} seq_position=${zone.roundRobin}`);
    }
  }
  const name = `${instrument}.sfz`;
  const contents = `${content.join("\n")}\n`;
  const verified = await importSfz(new File([contents], name), media);
  const restored = verified.instrument.definition?.zones;
  if (restored?.length !== zones.length) throw new Error(`${instrument} did not restore every zone.`);
  if (restored.some(zone => held ? zone.trigger !== "attack" || zone.envelope?.release !== 0.25 : zone.trigger !== "one-shot")) {
    throw new Error(`${instrument} did not restore its intended note behavior.`);
  }
  files.push({ name, contents, count: zones.length });
}
for (const file of files) {
  await writeFile(join(root, file.name), file.contents, { flag: "wx" });
  console.log(`${file.name}: ${file.count} verified regions.`);
}
