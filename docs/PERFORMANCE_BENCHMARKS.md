# Studio Performance Benchmarks

## Measurement protocol

Record source revision, build mode, OS and browser version, hardware, viewport, audio devices and browser sample rate. Use the same fixture, settings, origin policy, and interaction sequence for baseline and candidate. Collect cold and warm results separately. A browser meter or successful export establishes signal in that path. Physical loopback is required for input-to-output latency and real device dropouts.

| Scenario | Measure | Acceptance evidence |
| --- | --- | --- |
| Cold startup and first Play | Time to interactive workspace, first scheduled/audible onset, main-thread long tasks, console and asset errors | Direct and reloaded static routes, with a repeatable comparison of timing and errors across candidate and baseline |
| Demo for ten minutes | Advancing transport, bounded quiet gaps, mixer and visualizer interaction, long tasks, browser crashes | A full ten-minute run with responsive controls, continuous expected signal during active sections, and no uncaught errors |
| Stop, Panic and count-in | Transport state, voice release, take duration, number of committed clips and teardown state | A delayed recorder finalization, repeated Stop, cancellation during count-in, and normal replay |
| Project save and import | Peak simultaneous full-buffer reads, elapsed time, long tasks, media content and retry behavior | Same-project save/draft/import roundtrips on actual IndexedDB and injected failure regression coverage |
| Kit, instrument and project replacement | Active voices, pending tasks, Tone Transport event count, JS/native memory trend | Repeated replacements and context teardown, stable counts after idle/GC, and no sustained native-memory growth |
| Large mixdown | Decoding, render and encoding duration, peak memory, audible PCM output, cancellation | A representative large project on a constrained device, matching stems/mix length and stable control after cancel |
| Visual load | Active animation loops, frame budget and main-thread long tasks before/after hiding panels or enabling Performance Mode | Panels stop repainting when hidden and Performance Mode measurably lowers visual work |
| Scaling | Tracks and active voices by fixture, audible dropouts, long tasks, memory, and export completion | Publish results by tested workload. A 128-track target requires calibrated projects with recorded device-specific active workloads |

## Dense-history range exports

Node 24.23.0, pnpm 10.34.5 and sandboxed Chrome 158.0.8127.108 ran on Windows 11 with an Intel Core i7-8700 and 32 GiB RAM. The benchmark rendered the same short WAV range after 16,384 ordered notes with four hits per note, then after 65,536 shuffled notes with eight hits per note and sequenced releases. The dense baseline sorted 1,048,600 hit and release records in one call. The candidate sorts parent notes in batches of up to 1,024 and produces hits and releases as it merges those batches.

| Median of three runs | Ordered baseline `021367c` | Ordered candidate | Shuffled baseline `021367c` | Shuffled candidate |
| --- | ---: | ---: | ---: | ---: |
| Total native sort time | 15.0 ms | 1.7 ms | 703.6 ms | 24.8 ms |
| Longest single sort call | 15.0 ms | 0.3 ms | 703.6 ms | 0.7 ms |
| Longest uninterrupted planning slice | 16.3 ms | 9.0 ms | 706.4 ms | 9.2 ms |
| Observed peak JS heap | 24.34 MiB | 16.46 MiB | 143.35 MiB | 42.54 MiB |
| Observed peak JS heap above pre-export heap | 15.71 MiB | 7.78 MiB | 130.56 MiB | 29.63 MiB |
| WAV export elapsed | 1.292 s | 0.544 s | 12.999 s | 1.602 s |

The largest sampled planning slice in the shuffled candidate was 9.5 ms. The heap measurement uses Chrome's precise V8 counters after a forced collection before each export and samples phase, yield and sort boundaries. It covers observed JavaScript heap, with native audio buffers and whole-renderer working set outside the measurement. Stopwatch values include benchmark probe overhead.

The custom and loop exports produced byte-identical WAVs across revisions and all measured runs within each fixture. Both fixtures stayed digitally silent before the first intended note and scheduled only the four or eight expected native sample sources. The browser regression also compares 14,893 sampler calls with an independently sorted event stream and cancels from another browser task before native rendering begins.

Run the opt-in loopback benchmark with `pnpm --filter @workspace/studio exec node scripts/dense-range-export-benchmark.mjs`. Use the same script in each checkout, including if benchmarking a revision that predates it. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to use a specific installed Chromium. The script warms up the renderer, alternates custom and loop ranges, and writes raw readings and WAV SHA-256 hashes to stdout. [Benchmark source](../artifacts/studio/scripts/dense-range-export-benchmark.mjs)

## Range-export round-robin state

A Chrome 158 fixture rendered a project from beat zero, then exported the same passage as a custom range and a loop range. It used original PCM tones to distinguish sample layers, including a microtimed keyswitch, velocity-gated sequences, deterministic probability, and a sequenced release that retained the articulation of its attack.

| Measurement | Baseline `3c98821` | Fixed renderer |
| --- | --- | --- |
| Whole-range RMS difference against the full render, both range modes | 0.0211429 | 0.0000009892 |
| Tested attack and release sample layers | Six divergent layers in each range mode | All six layers matched in each range mode |
| Native buffer sources, full/custom/loop | 13/6/6 | 13/6/6 |

The range was digitally silent before its first intended note. A second fixture checks that two retriggered hits from an earlier parent can advance the sequence after the range begins while only the two in-range parent notes allocate sources. The fixtures measure PCM and source counts. Sort latency and peak memory with very long or dense mapped histories still need measurement. [Audio engine](AUDIO_ENGINE.md)

## Mapped retrigger parity

Five isolated Chrome 158 runs on Windows compared live Web Audio with the exported WAV using generated PCM. The fixture includes two same-time keyswitches in authored order, a choke between retriggered notes, and a retriggered choke with a note between its hits.

| Measurement | Baseline `decd354` | Candidate `0f294cc` |
| --- | --- | --- |
| Carrier after the keyswitch | Live 220.005 Hz and WAV 440.003 Hz | Live 440.004 Hz and WAV 440.003 Hz |
| RMS after the later choke | Live 0.05159 and WAV 0.000211 | Live 0.000050 and WAV 0.000211 |
| Live attack submission lead | An intermediate candidate submitted attacks up to 10.67 ms late at a 50 ms callback interval | 20.0–49.3 ms early across the expected 11 attacks in each repeat |

The live probe measures a mixer input, while the WAV includes the offline master. RMS is used here to distinguish signal from silence within each path. The pause and seek tests also verify attack counts against the audio clock after moving the playhead.

## Next-generation audio milestone

Windows and Chrome 158 ran the original generated fixtures in `artifacts/studio/tests/multisample-playback.spec.ts`, `soundfont-import.spec.ts` and `musical-transport.spec.ts`. These are focused signal and scheduling checks on one host.

| Fixture | Observed result |
| --- | --- |
| SFZ stereo, velocity and articulation | The 48 kHz render used 295,680 bytes of decoded fixture PCM. The two low-velocity samples produced 220 and 330 Hz on the left, with a 280 Hz right channel in the first sample. The high layer produced 440 Hz at 5.63 times the low-layer RMS. The alternate articulation produced 550 Hz. Key-switch and final-tail windows were silent. |
| SFZ offline cost | Voice scheduling plus the browser's two-second offline render took 4.8 ms in one focused run, measured after sample decode. This fixture omits the full project mix, storage, network and UI. |
| Voice lifecycle | An instrument configured for four sustaining voices stayed within eight native sources including release tails during 400 rapid retriggers. Panic reduced the managed source count to zero. |
| Arrangement precision | Two note callbacks fired 0.9766 ms apart at 120 BPM, with the WAV callback 0.4883 ms after the first. The mapped release fixture crossed repeat boundaries and canceled the next pending release on Stop. |
| Input compensation | The 200 ms setting moved a fixture take from beat 4 to 3.6 at 120 BPM. The near-zero test clamped placement and preserved the captured WAV byte for byte. |
| Production bundle | Studio initial JavaScript measured 362.93 kB gzip against 356.52 kB at `4228852`. Landing initial JavaScript measured 74.23 kB gzip at both revisions. The candidate passed the existing budgets. |

Listening evaluation, physical microphone/device timing, broad device capacity and 128-track acceptance remain separate.

## December 8 reliability baseline

The comparison begins at `5487706`. Eight simultaneous fallback fingerprint calls reached eight simultaneous full-buffer reads. A first failed read stayed cached and the second call performed zero additional reads. The fingerprint regression checks deliberately force the browser's main-thread fallback to measure in-flight reads deterministically. The worker route uses the same queue, with its own timeout and cleanup. This measures concurrency and retry behavior rather than total browser memory, throughput, or sound latency.

The candidate produced eight distinct fingerprints with one full-buffer read at a time. A repeated call after a failed read succeeded and reused the resulting digest on the third request. Chrome passed all five storage-persistence cases, including actual IndexedDB re-save, duplication, and portable import scenarios.

The recorder regression held a real browser MediaRecorder stop event while Chrome continued running the audio graph. Stop returned transport to idle during the held event. Overlapping Stops produced one clip and one preview when the event was released, and the recorded duration excluded the artificial delay. A separate case verified that Stop restores the saved metronome setting after cancelling count-in. The test sources are in `artifacts/studio/tests/recorder-lifecycle.spec.ts`.

In the 1920 × 1080 desktop smoke, Chrome enabled audio, accepted Space to play, pause and resume with the workspace focused, and opened the mixer and Audio Diagnostics during playback without console errors. Diagnostics added one visual ticker subscriber and released it when closed. The master oscilloscope stopped painting when Basic unmounted it and resumed when Advanced remounted it. The Performance Mode ticker cap changed from 25 to 15 fps, and the number of rendered backdrop layers went from one to zero. This measures visual scheduling and presentation on the test system.

A separate dev smoke dropped, decoded, assigned and reloaded a 44,144-byte mono WAV. The busiest observed frame gap was about 364 ms in a 3.32-second scripted interaction that included lazy UI loads on the loaded test host. This verifies a normal import could complete with an intact media blob. The run did not isolate time spent in import or establish an import latency target. An unchanged saved project skipped the next 15-second autosave, with zero observed blob writes and the saved timestamp unchanged.

The bundle guard reported 356.02 kB to 356.35 kB gzip for initial Studio JavaScript and 74.23 kB to 74.22 kB gzip for initial landing JavaScript. Both builds passed the configured budgets. The comparison uses a baseline built on Node 26 and a candidate built on Node 24. It measures approximate transfer size. Neither build establishes a latency improvement.

The baseline and candidate built playback soaks passed on local Chrome. All 19 baseline interaction checks observed an advancing transport and a responsive mixer over 600 seconds. The candidate test passed in 605.7 seconds including setup and teardown. The fixture alternates Basic and Advanced while the same project loops. It tests UI and engine responsiveness, with physical output latency and dropout measurement requiring a separate device run.

The candidate dense-demo pack-switch benchmark logged a 972 ms maximum heartbeat gap against a 750 ms threshold in the concurrent dev suite. The same test passed in an isolated rerun with the original threshold. Treat responsiveness under contention as an open qualification item.

The reproducible checks are in `artifacts/studio/tests/storage-persistence.spec.ts` and `artifacts/studio/scripts/check-bundle-budget.mjs`. Historical measurements and scenario fixtures live under `artifacts/studio/PERF_BASELINE.md` and `artifacts/studio/PERFORMANCE_*_PROFILE.md`. Historical results apply to their recorded build and device.

## Studio route teardown

At baseline `c2787f0`, Chrome reproduced three distinct navigation failures. Back to home left one tracked metronome event. Browser Back during a held unlock invoked Play and published the unlocked state on the landing route. Browser Back during count-in left Tone running with both timer handles still recorded in the store.

The candidate leaves zero tracked events on home. Reopening the same drum fixture restores the metronome setting, keeps the note clip and schedules fresh events on Play. With controlled late completions, a microphone grant releases its stream and a rejected clip load produces no unhandled browser error. These are same-document route and resource-ownership tests. Physical microphone permission and full-document back-forward-cache behavior are separate from this run.

The candidate also passed the built ten-minute playback test with advancing transport and responsive mixer interactions while switching Studio versions. Playwright reported 602.6 seconds including setup and teardown.
