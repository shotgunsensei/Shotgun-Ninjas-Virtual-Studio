import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { parseSfz } from "../src/lib/audio/sfz";
import { instrumentWave } from "../tests/helpers/instrumentWaveFixture";

const builder = fileURLToPath(new URL("./build-staged-sfz.ts", import.meta.url));

test("staged SFZ defaults to one-shots and only releases held notes on opt-in", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "studio-staged-sfz-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const bytes = Buffer.from(await instrumentWave("pluck.wav", 0.4).arrayBuffer());
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const sample = {
    instrument: "pluck", file: `audio/${sha256}.wav`, bytes: bytes.length, sha256,
    rootMidi: 57, lowMidi: 54, highMidi: 59, lowVelocity: 1, highVelocity: 127, roundRobin: 1,
  };
  const manifest = JSON.stringify({ schemaVersion: 1, disposition: "staging", samples: [sample] });
  const run = (dir: string, ...options: string[]) => execFileSync(process.execPath,
    ["--import", import.meta.resolve("tsx"), builder, ...options, dir], { stdio: "pipe" });

  for (const held of [false, true]) {
    const dir = join(root, held ? "held" : "one-shot");
    await mkdir(join(dir, "audio"), { recursive: true });
    await writeFile(join(dir, sample.file), bytes);
    await writeFile(join(dir, "MANIFEST.json"), manifest);
    assert.throws(() => run(dir, "--held-note"), /Unknown option/);
    run(dir, ...(held ? ["--held-notes"] : []));
    const [zone] = parseSfz(await readFile(join(dir, "pluck.sfz"), "utf8"));
    assert.equal(zone!.trigger, held ? "attack" : "one-shot");
    assert.equal(zone!.envelope?.release, held ? 0.25 : undefined);
    assert.equal(zone!.rootNote, 57);
    assert.equal(zone!.sampleId, sample.file);
    assert.deepEqual(await readFile(join(dir, sample.file)), bytes);
  }
});
