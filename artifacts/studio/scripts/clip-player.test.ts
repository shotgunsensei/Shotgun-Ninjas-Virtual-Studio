import test from "node:test";
import assert from "node:assert/strict";
import { ClipPlayer } from "../src/lib/audio/clipPlayer";

import { audioLatencyHint } from "../src/lib/audio/latency";

test("honor the requested buffer hint on boot even without the settings UI", () => {
  assert.equal(audioLatencyHint(() => '{"latencyMode":"low"}'), "interactive");
  assert.equal(audioLatencyHint(() => '{"latencyMode":"playback"}'), "playback");
  assert.equal(audioLatencyHint(() => '{"latencyMode":"dense"}'), .08);
  assert.equal(audioLatencyHint(() => "invalid"), "balanced");
  assert.equal(audioLatencyHint(() => { throw Error(); }), "balanced");
});

test("region retriggers preserve scheduled cuts, stop pending starts, reject late decodes", () => {
  class Source {
    onended?: () => void;
    cuts: (number | undefined)[] = [];
    started?: number[];
    detached = false;
    start(...values: number[]) { this.started = values; }
    stop(time?: number) { this.cuts.push(time); }
    connect() {}
    disconnect() { this.detached = true; }
  }
  const sources: Source[] = [];
  const player = new ClipPlayer({ context: { createBufferSource() {
    const source = new Source();
    sources.push(source);
    return source;
  } } } as unknown as AudioNode);
  const data = { duration: 3 } as AudioBuffer;
  player.start(0, 0, 1);
  player.buffer.set(data);
  player.start(0, 3, 1);
  for (const t of [1, 2, 3]) player.start(t, 1, 4);
  assert.equal(sources.length, 3);
  assert.deepEqual(sources[0].started, [1, 1, 2]);
  assert.deepEqual(sources[0].cuts, [2]);
  assert.deepEqual(sources[1].cuts, [3]);
  sources[0].onended!();
  player.stop();
  assert.ok(sources.every(s => s.detached));
  assert.deepEqual(sources[2].cuts, [undefined]);
  player.start(5, 0, 1);
  player.dispose();
  assert.ok(sources[3].detached);
  player.buffer.set(data);
  assert.equal(player.loaded, false);
});

test("exact loops renew a finite stop without creating duplicate nodes", () => {
  const stops: (number | undefined)[] = [];
  let created = 0;
  const player = new ClipPlayer({context:{createBufferSource() {
    created++;
    return {start(){},connect(){},disconnect(){},stop(t?:number){stops.push(t);}};
  }}} as unknown as AudioNode);
  player.buffer.set({duration: 4, sampleRate:48000} as AudioBuffer);
  for(const time of [1,5,9]) player.start(time,0,4,4);
  assert.equal(created,1);
  player.finishCycle();
  assert.deepEqual(stops,[9,13,17,13]);
  player.start(13,0,4,3);
  assert.equal(created,2);
  player.stop();
  assert.equal(stops.at(-1),undefined);
});
