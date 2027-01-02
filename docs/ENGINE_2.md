# Ninja Audio Engine 2.0 · 4.6.0-rc.9

[Direct synthesis · rc.27](DIRECT_SYNTHESIS.md) extends the shared mapped instrument and offline planner with per-note timing for the two optional verified engines. The historical trials below remain separate.

[rc.26](INSTRUMENT_MODULES.md) adds a user-initiated worker render path for the engines evaluated below. The early live trials remain external. No engine binary is shipped with Studio.

## Current candidate · performance events and WASM trials

[Keyboard fidelity](KEYBOARD_FIDELITY.md) adds an absolute-time event adapter and independent selection checkpoints. [New experiments](KEYBOARD_QUALIFICATION.md) cover the pinned FluidSynth software timeline and a separate sfizz loader with a real FLAC file. The older embedded-only sfizz assessment below describes a previous revision. Neither engine ships.

## What is available

The existing live voice surface now accepts note down, note up, duration, normalized velocity, absolute audio time, release and disposal without assuming every source is a Tone PolySynth. [Instrument backend](../artifacts/studio/src/lib/audio/instrumentBackend.ts) centralizes native bank validation, the mapped scheduler and sampler envelope conversion. Offline rendering uses its requested sample rate and an independent set of note handles. Tone synthesis still has its existing render recipes. No additional live clock is created.

A mapped instrument consumes the existing project definition, including zone velocity, release layers, keyswitches, round robin, loops and polyphony. Two instances can share immutable samples while retaining independent counters, controller state and allocation. Sustain, pitch bend and modulation retain their existing MIDI mapping precedence. CC11 controls expression with an 8 ms smoothing time constant. Performance reset and Panic return it to unity. MIDI controller capture is still open. Use a track level lane for persistent dynamics.

### Memory behavior

[Instrument PCM](../artifacts/studio/src/lib/audio/instrumentPcm.ts) reuses a sample only within its decoding context and for the identical Blob object. No filename matching or content hashing in the audio callback. Disposal releases each ownership reference once. Failed preparation frees already acquired buffers and stale decodes cannot pin a deleted instrument. Offline sources stay separate, including reversed clip copies.

| Policy | Bound |
|---|---|
| Concurrent decodes in the instrument loader | 3 |
| Per imported bank | Existing 128 assets, 512 zones and 96 MiB decoded limit |
| Idle reuse with no device memory hint or up to 4 GiB | 8 MiB PCM and 4 MiB encoded |
| Idle reuse above 4 GiB | 32 MiB PCM and 16 MiB encoded |
| Idle entries per context | 128 |

Pinned PCM reduces the allowance for idle PCM to a minimum of zero. The limits control discretionary caching. Active projects may need more memory. The browser hint is a conservative heuristic and requires real device qualification. Audio Diagnostics displays the per-track sum separately from unique pinned bytes, idle bytes and reuse or eviction counts. Clear idle PCM preserves audible notes, project-owned recordings and installed sample packs.

### Reproduction

Run the Studio unit tests and Playwright instrument-backend, multisample-playback, sample-instrument-audio, shogun and forge-room specs. Set STUDIO_ENGINE_EVIDENCE to a new file for the [generated bank measurement](evidence/rc9/backend.json). The source contains two alternating stereo notes and a release. The Chrome test opened the same bank twice, held 207,360 unique PCM bytes, observed three reuse hits, preserved all active data during a purge and released all three files on disposal and idle clearing. The voice and planner were scheduled on separate 48 kHz offline contexts. Their first nonzero frame was 961 for an attack scheduled at frame 960. Maximum absolute difference was zero. The steady amplitude ratio at quarter expression was 0.25. The browser user-agent in this fixture comes from the Playwright desktop profile.

Use the separate [worklet report](SAMPLE_WORKLET.md) for the generated live stereo comparison, queue bounds, timing counters and default fallback. No microphone or hardware loopback was used.

## Experimental WebAssembly

The optional lab requires a separately acquired [js-synthesizer 1.13.0](https://github.com/jet2jet/js-synthesizer) with the [pinned package integrity](SHOGUN_GRAND.md). Supply the extracted package directory. The browser script pins both minified wrappers and the libfluidsynth 2.4.6 build by SHA-256. It uses generated SF2 input and Playwright-intercepted resources, with the analyser upstream of a muted output. No installation or user recording is involved.

```sh
node scripts/shogun/fluidsynth-trial.mjs "$PACKAGE"
node scripts/shogun/browser-wasm-trial.mjs "$PACKAGE"
node scripts/shogun/browser-wasm-trial.mjs "$PACKAGE" firefox
```

| Trial | Hard note onset frame | RMS velocity 48 / 110 | Worklet A4 / bent while sustained |
|---|---:|---:|---|
| [Node 24](evidence/rc9/node9.json) | 1283 | 0.00879 / 0.04611 | Offline only |
| [Chrome 159](evidence/rc9/chrome9.json) | 1283 | 0.00879 / 0.04611 | 440.00 / 493.31 Hz |
| [Firefox 150](evidence/rc9/firefox9.json) | 1283 | 0.00879 / 0.04611 | 440.00 / 493.31 Hz |

The three software renders have identical hard-note hashes including repeats. Both real-time worklets returned below 0.0001 RMS after pedal up. File API stubs and the missing channel 9 percussion preset still produce warnings. The trial does not establish real bank compatibility, load tolerance, latency, cross-browser scheduling or safety of allocations in callbacks. Keep both the BSD wrapper and LGPL engine external until the exact build, source, relinking, transitive notices and redistribution obligations have been reviewed.

The earlier [sfizz WebAudio demo](https://github.com/sfztools/sfizz-webaudio) documented an in-memory loader for embedded samples and generators on a special Emscripten branch. The present separate-file, versioned SFZ banks cannot be assumed to work unchanged. No sfizz binary or compatibility claim is included.

## Release and rollback

Review the [previous publication](evidence/rc8/publication.json). Restore that same-origin deployment if necessary, keep the retained build files, verify a portable backup in a second profile and leave IndexedDB and installed recordings intact. No database, project schema, cloud service, paid component or additional shipped dependency changed. For physical-device and long-running acceptance retain the [existing release safeguards](RELEASE_CHECKLIST.md).
