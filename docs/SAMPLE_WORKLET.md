# Ninja Audio Engine 2.0 · optional sample player

## Timing evidence for the keyboard milestone

The optional processor exposes queue high-water, resident sample bytes and timer-dependent block metrics. Absent timers return null for missed budgets. [The isolated trace](evidence/keys/worklet.json) includes the surrounding graph and reports the destination quantum separately from driver batches. [Scope and limits](KEYBOARD_QUALIFICATION.md).

The legacy acoustic kit can use this processor for kick and snare when built with `VITE_STUDIO_ENABLE_AUDIO_WORKLETS=1`. The default build omits the processor source. Ordinary named kits continue to use the native drum voices. Forge Room, imported instruments and Shogun Grand continue through their existing multisample paths. No project schema, preset, storage or network origin changes are involved.

## Reproduced fault

On 06e419e, three one-frame samples scheduled at frames 31, 91 and 128 with gains 0, 0.25 and 0.5 summed to 1.75 at frame 0. The player activated every event through the end of a block at its first sample. It also converted zero velocity to full level. The browser wrapper fetched and decoded a second copy independently of Tone even when worklet playback was off.

## Behavior

- One Tone player owns the download and decode. Only a ready, opted-in node receives a copy of the mono or stereo PCM, capped at five seconds and 8 MiB per node. The copy moves via transferable buffers. Disabling the optional engine retains the Tone fallback and the existing pre-decode synth.
- A hit receives an absolute timestamp on the existing context clock. The port handler orders up to 128 pending hits per node by rounded sample frame. Equal times preserve arrival order. On overflow the new request is dropped and counted. This bound covers the processor queue. Browser message transport is managed externally.
- The render callback uses the block's actual length. It renders up to the next hit, starts it at the correct frame and leaves a hit on the block boundary for the next call. Late triggers preserve their attack at the next available frame. Sixteen preallocated voice slots rotate oldest first at capacity. The interpolation is linear. This path does no pitch-preserving stretch.
- The callback does no decoding, storage, networking, dynamic array resizing or diagnostic posting. A stats request reads accumulated counts over the node port. Requests share one in-flight promise per node and time out after one second. `late` and `maxLateFrames` refer to **event arrival**. `discontinuities` compares successive processor frame ranges. These counters cannot measure hardware underruns or wall-clock CPU deadline misses.
- `stop` clears voices and pending events. A successful replacement load also drops old schedules. `dispose` releases the PCM reference and retires the processor. The wrapper disconnects the node, closes the port and settles pending diagnostics. Node creation, connection, posting or processor failures leave the existing Tone player available for subsequent hits.

## Reproducible checks

Run from `artifacts/studio`. Let Playwright start a fresh server for each flag, with no other playback test running. The fixture creates original PCM in memory. No device audio or loopback recording is used.

```powershell
pnpm exec tsx --test scripts/worklet-sample.test.ts
$env:VITE_STUDIO_ENABLE_AUDIO_WORKLETS = '0'
pnpm exec playwright test worklet-sample.spec.ts
$env:VITE_STUDIO_ENABLE_AUDIO_WORKLETS = '1'
pnpm exec playwright test worklet-sample.spec.ts audio-continuity.spec.ts -g 'legacy sample voice|opt-in AudioWorklet'
Remove-Item Env:VITE_STUDIO_ENABLE_AUDIO_WORKLETS
```

Windows Chrome 159.0.8154.112, 18 December 2026, isolated sample voice on the running Studio audio context. The test attached a silent readback probe to this generated signal and compared both channels against native buffer sources rendered by a separate OfflineAudioContext.

| Measurement | Result |
|---|---|
| Four generated hits at offsets 501, 33, 128 and 2700 frames | 48 kHz, 128 frames per processor block, 3 peak simultaneous voices |
| Stereo signal peak | 0.26703694 in both channels |
| Maximum absolute sample error, 100 ms comparison | 1.49 × 10⁻⁸ left and right, tolerance 10⁻⁵ |
| Normal command delivery | 4 starts, 0 late, 0 rejected, 0 stolen, 0 overflows, 0 callback frame gaps |
| Deliberate stale trigger | 1 late, 4,800 frames late |
| Subsequent burst of 130 future triggers | 128 queued and 2 overflows |
| Download and cleanup | 1 fetch, 1 synth fallback before decode, 1 disposal despite repeated calls, pending diagnostic settled with null |
| Default build | Default fallback check passed, opt-in processor source absent from compiled assets |
| Automated coverage | 4 deterministic Node cases, 1 fallback browser case, 2 opted-in browser cases including the metronome |

The deterministic tests also check fractional playback, nonuniform block sizes, muted hits, channel polarity, oldest-voice replacement, queue reuse, invalid input, stopping, reloading and disposal. The browser comparison qualifies this short generated signal only. Device latency, subjective attack quality at overload, long-run CPU deadlines and other browsers remain open. Roll back by rebuilding without the profiling flag. No user-data conversion is required.
