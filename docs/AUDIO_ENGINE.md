# Studio audio engine

Audited on December 8, 2026. The implementation lives under [`artifacts/studio`](../artifacts/studio).

## Live signal path

`toneContext.ts` installs one browser-owned `AudioContext` into Tone before building instrument graphs. The native context requests the browser’s interactive latency profile. `audio.unlock()` resumes it from a user gesture, and Play and Record recheck the actual context after suspension. `toneConnection.ts` handles connections between native and Tone nodes. UI state tracks transport controls, while Tone Transport and the AudioContext own event time.

The `AudioEngine` singleton owns tracks, voices, transport IDs, the metronome, preview playback, the master chain and capture monitoring. Drum scheduling uses the lean native voice for standard playback. Melodic tracks use modeled or sample-backed voices. Available factory samples load asynchronously, and the engine can promote a modeled voice while playback is stopped. User sample instruments and pad assignments have their own decoded-media and voice lifecycles. The arranger reads the current voice from the engine in its callbacks so a replaced preset can take effect against previously scheduled events.

Track output passes through its filter and enabled inserts to a channel, with post-fader sends into the shared effects buses. `master.ts` owns the shared compressor, soft-clip, width, safety compressor, limiter, makeup gain and output metering. The checkout includes an opt-in `VITE_STUDIO_ENABLE_AUDIO_WORKLETS=1` profile for worklet DSP and scheduling experiments. The standard build uses the production fallback path. Measure the chosen profile independently before making any public latency or CPU claims.

## Transport and recording ownership

`useTransport.ts` creates one mounted transport provider for the desktop and mobile workspace, keyboard shortcuts and MIDI control. It stages project notes and players by schedule revision, yields between tracks, and tracks preparation and intent generations. The engine tracks transport IDs and disposable player resources. A playback-effective edit makes the prior preparation stale. The next eligible Play or Record prepares the current revision.

`recorder.ts` captures note attacks and releases against transport position and records microphone data through native `getUserMedia` and `MediaRecorder`. Stop captures note timing before resetting the playhead, clears the count-in timers and restores the saved metronome setting. The recorder measures take length when Stop is requested. A vocal take finalizes asynchronously while the transport is available for the next user action. The Stop coordinator commits the finalized clip and preview once, with the original track and project revision. Panic and project replacement invalidate in-flight capture and use the recorder cancellation path to release microphone resources.

Panic cancels owned schedules and pending events, stops preview and drums, closes microphone monitoring, and attenuates effect tails. Normal Stop releases live notes and preserves natural tails and reusable arrangement schedules. Full disposal also releases track graphs, master resources and worklets.

When the Studio route unmounts, its transport provider revokes pending Play and Record actions, cancels count-in and clip preparation, releases recorder resources and hard-stops the engine. The transport flags return to idle without resetting the project or disposing the shared graph. Previously committed takes remain in the project. An unfinished take is cancelled, as it was before this change. Reopening Studio reapplies the project metronome setting and prepares fresh arrangements on Play.

## Offline rendering

`export.ts` plans the audible range and decodes required media, then uses a bounded native offline render path. Both mix encoders use stereo 44.1 kHz rendering. WAV writes PCM and MP3 uses the encoder after rendering. Stem and DAW package handlers reuse the export pipeline. An in-flight guard prevents concurrent mix render requests, and size/duration preflight rejects unsafe workloads with a user-facing message. Export can report known renderer approximations, enabled settings without offline equivalents, and unavailable media. Render fidelity and memory on large projects remain separate acceptance gates.

## Verification boundaries

- `tests/audio-continuity.spec.ts` covers transport invalidation, Panic, drum/preset changes, and live output continuity in browser fixtures.
- `tests/recorder-lifecycle.spec.ts` includes UI transport checks with the browser graph and deterministic microphone and MediaRecorder fixtures. Physical-device permission prompts, recording formats and capture timing need separate validation.
- `tests/transport-route-exit.spec.ts` exercises Back to home, browser Back, pending unlock and count-in, and replay after returning to the same project.
- `tests/offline-export-context.spec.ts`, `tests/sample-envelope.spec.ts` and `scripts/native-export-mix.test.ts` cover offline isolation, sample envelopes and selected mix controls.
- Measure output and round-trip latency separately by device and browser. Use repeated playback, Stop/Panic, sampler changes, route transitions and project loads to verify event and node counts return to a stable idle baseline. See [performance benchmarks](PERFORMANCE_BENCHMARKS.md) for acceptance evidence.
