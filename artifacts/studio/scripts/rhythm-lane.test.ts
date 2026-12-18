import { strict as assert } from "node:assert";
import { test } from "node:test";
import { euclideanCycle, replaceRhythmLane } from "../src/lib/audio/patterns";

test("Euclidean rhythm has the requested counts, balanced gaps and rotating accents on every grid", () => {
  for (let steps = 1; steps <= 32; steps++) {
    for (let hits = 1; hits <= steps; hits++) {
      for (let accents = 0; accents <= hits; accents++) {
        const base = { steps, hits, accents };
        const cycle = euclideanCycle({ ...base, rotate: 0 });
        const shifted = euclideanCycle({ ...base, rotate: -1 });
        assert.equal(cycle[0], accents ? 2 : 1);
        assert.equal(cycle.filter(v => v === 2).length, accents);
        assert.equal(cycle.filter(v => v > 0).length, hits);
        const occupied = [];
        for (let i = 0; i < steps; i++) {
          assert.equal(shifted[i], cycle[(i + 1) % steps]);
          if (cycle[i]) occupied.push(i);
        }
        const gaps = occupied.map((index, i) => (occupied[i + 1] ?? steps) - index);
        assert.ok(Math.max(...gaps) - Math.min(...gaps) <= 1);
      }
    }
  }
  assert.throws(() => euclideanCycle({ steps: 2, hits: 3, accents: 1, rotate: 0 }), RangeError);
});

test("writing triplet banks individually has the same phase as writing the whole lane", () => {
  const cycle = euclideanCycle({ steps: 5, hits: 2, accents: 1, rotate: 1 });
  assert.deepEqual([...cycle], [0, 2, 0, 0, 1]);
  const kick = { note: "kick", time: .5, velocity: .65, duration: .125, retrigger: 3, microTiming: -.03 };
  const hidden = { note: "hat", time: 4, velocity: .3, duration: .125 };
  const notes = [kick, hidden, { ...hidden, time: 0 }, { ...hidden, time: 2 }];
  const first = replaceRhythmLane(notes, "hat", cycle, 0, 12, 1 / 6, 4);
  assert.deepEqual(first.slice(0, 3), [kick, hidden, notes[3]]);
  const second = replaceRhythmLane(first, "hat", cycle, 12, 24, 1 / 6, 4);
  const all = replaceRhythmLane(notes, "hat", cycle, 0, 24, 1 / 6, 4);
  assert.deepEqual(second, all);
  assert.equal(notes.length, 4);
  assert.deepEqual(all.slice(2).map(v => Math.round(v.time * 6)), [1, 4, 6, 9, 11, 14, 16, 19, 21]);
  const partial = replaceRhythmLane([], "snare", cycle, 0, 2, .5, .875);
  assert.equal(partial[0].duration, .375);
});
