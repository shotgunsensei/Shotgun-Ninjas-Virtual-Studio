import { test } from "node:test";
import { strict as assert } from "node:assert";
import { planSong, songFrame, summarize } from "../src/lib/producer/song";
import { analyzePcm, mixFindings } from "../src/lib/producer/analysis";
import { DEFAULT_EXPORT_SAMPLE_RATE as rate } from "../src/lib/export/wav";

test("Producer covers every master frame once across fractional beat lengths and partial last passages", () => {
  for (const bpm of [40, 71.5, 117, 120, 145, 240]) {
    for (const bars of [1, 13, 17, 256, 1025]) {
      const plan = planSong({ bpm, bars });
      let beats = 0;
      let frames = 0;
      for (let i = 0; i < plan.count; i++) {
        const { start, end } = plan.range(i);
        assert.equal(start, beats);
        assert.equal(start % 4, 0);
        const span = songFrame(end, bpm) - songFrame(start, bpm);
        assert.ok(span > 0 && span <= rate * 12);
        frames += span;
        beats = end;
      }
      assert.equal(beats, bars * 4);
      assert.equal(frames, plan.totalFrames);
      assert.equal(frames, Math.round((bars * 240 * rate) / bpm));
    }
  }
});

test("Producer rejects impossible meter histories before allocating buffers", () => {
  for (const bars of [0, -5, Infinity, Number.MAX_SAFE_INTEGER, NaN]) {
    assert.throws(() => planSong({ bpm: 120, bars }));
  }
  for (const bpm of [0, -1, Infinity, NaN]) {
    assert.throws(() => planSong({ bpm, bars: 16 }));
  }
});

test("Producer keeps measured evidence without retaining per-track or PCM arrays", () => {
  const tone = Float32Array.from({ length: rate }, (_, i) => 1.05 * Math.sin((2 * Math.PI * i * 80) / rate));
  const signal = analyzePcm([tone, tone], rate, 120, "meter");
  const row = summarize(signal, mixFindings(signal, []));
  assert.ok(row.clipped > 0);
  assert.ok(row.kinds.includes("clipping") && row.kinds.includes("low"));
  assert.match(row.lead!, /samples reached full scale/);
  assert.ok(row.truePeakDb! > 0 && row.lufs! < 0);
  assert.equal(signal.notes.length, 0);
  assert.ok(!("windows" in row) && !("tracks" in row) && !("spectrum" in row));
  const quiet = analyzePcm([new Float32Array(rate)], rate, 120, "meter");
  assert.equal(summarize(quiet, mixFindings(quiet, [])).lead, undefined);
});
