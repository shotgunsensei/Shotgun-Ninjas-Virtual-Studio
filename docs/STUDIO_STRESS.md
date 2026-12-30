# Studio playback, mixer and WAV benchmarks

## Rapid mixer trial

Use the production Studio bundle in desktop Chrome. Set `STUDIO_CHROMIUM_EXECUTABLE_PATH` to the browser, `STUDIO_BENCH_LATENCY=dense`, `STUDIO_BENCH_TRACKS=128`, `STUDIO_BENCH_SYNTHS=1`, `STUDIO_BENCH_INSERTS=0`, `STUDIO_BENCH_SURFACE=desktop` and `STUDIO_BENCH_RAPID_MIXER=1`. Use `STUDIO_BENCH_BUILD` for an archived public directory. Run `node artifacts/studio/scripts/bench-studio.mjs playback 20 trial.json` three times per build with distinct output files. Keep other local runs, exports and builds idle.

The rapid trial waits one second between operations, subject to the remaining playback time. Each opening counts elements **inside** track strips after both timing samples. It excludes the anchors, bus strips and master. Compare the median and maximum opening `paintMs` (event to second animation frame) and `latencyMs` (entire driver operation) separately. Verify every input frequency, clock and underrun total. A shorter interaction probe cannot establish long-session stability. Leave the variable unset for normal stress tests.

## Short playback and mix checks on responsive layouts

Use a production build with a clean profile. Set STUDIO_CHROMIUM_EXECUTABLE_PATH for installed Chrome, STUDIO_BENCH_LATENCY=dense and STUDIO_BENCH_TRACKS to 8, 16, 32, 64 or 128. STUDIO_BENCH_SURFACE accepts desktop, tablet or phone. Use a new report filename for each run. Do one job at a time with other tabs and local tests closed.

Run node artifacts/studio/scripts/bench-studio.mjs playback 16 result.json to observe real time, mixer interaction, tone visibility, frame counters and underruns. The harness resizes after fixture import. Desktop is 1440 × 980. Tablet is 1024 × 768 with touch and the inline mixer. Phone is 390 × 844 with touch and the mixer drawer. The measured phone dismissal starts at the backdrop pointer event.

Run node artifacts/studio/scripts/bench-studio.mjs mix-wav 4 exported.json separately. This exports the full four-second source arrangement without looping. The probe measures the spectral bin of each source in both channels from second one to second two. It also checks PCM, duration, clipped samples and one-second energy windows. The existing wav mode retains its separate four-piano score.

See [recorded measurements and limitations](evidence/discovery/CAPACITY.md). Desktop emulation cannot establish a native device limit.

## Combined effects and long output

After the independent trials, enable both `STUDIO_BENCH_INSERTS=1` and `STUDIO_BENCH_SYNTHS=1` with Dense Mix. Run playback for 120 s on the production build without the profiler. Capture actual quantum, live synth starts and the browser underrun counter even when all spectra pass. Clear the extra variables before testing a clean mix. Record browser, sample rate and endpoint.

Run `wav 1800` and `wav 3600` separately. Check exact frame count, both channels each second, clipping, largest offline master allocation and JS heap. These measure different things. Leave at least 1 GiB of temporary disk space for the one-hour file plus working room for the browser. A helper-level join fixture complements the sustained stereo browser test.

## Live oscillator load

Set `STUDIO_BENCH_SYNTHS=1` for an independent playback trial. Eight of the 128 strips each play four staggered synth notes per loop while keeping their original reference recordings. A separate counter checks live oscillator starts after warm-up. Each layer should trigger once a second, with a one-second allowance at the boundaries. The original spectral, clock and zero-underrun gates remain active. Run this separately from the insert profile to identify which workload consumes the available time.

## Isolated insert and timing probes

Keep other browser suites, builds and exports idle for each audio run. Set `STUDIO_BENCH_LATENCY=dense` before startup. First run the clean playback fixture for 600 seconds. Leave the render inspector off for acceptance. Repeat independently with `STUDIO_BENCH_INSERTS=1` to request one enabled compressor on each channel. The probe checks the native compressor creation count as well as the master spectrum and clock.

Use `STUDIO_BENCH_PROFILE=1` for a separate diagnostic pass. At mixer toggles, Chrome reports per-context render capacity and the mean and variance of audio callback intervals. Compare contexts using the measured base latency and clock. A context from the project import may disappear during navigation. Each reading still requires fresh live context data. A capacity near 1 indicates little time remains in the callback period. Only the measured master playback statistics establish the browser underrun count. Physical loopback needs a separate test.

## Reproduce

Use the pinned pnpm workspace and the release build. Run the two commands separately on a quiet machine. Each starts a temporary loopback static server, uses a fresh headless Chromium profile, imports an original project through the normal Studio picker and writes one JSON report to the indicated path. The server and temporary browser profile close at the end. No account, microphone, model, licensed samples or external site is needed.

```sh
pnpm --filter @workspace/studio run build
node artifacts/studio/scripts/bench-studio.mjs playback 120 playback.json
node artifacts/studio/scripts/bench-studio.mjs wav 600 wav.json
```

Use an even duration between 10 and 1,200 seconds. Omitting the duration selects 600. For a longer audio trial use `playback 600`. Set `STUDIO_CHROMIUM_EXECUTABLE_PATH` to a local Chromium or Chrome executable if the Playwright browser is unavailable. For repeat measurements on a frozen copy, set `STUDIO_BENCH_BUILD` to a copy of the built public directory with its release manifest. The report records the manifest hash, browser version, project hash, wall time, hardware and observed failures.

### Playback

The project sends 128 independent four-second mono recordings through 128 unmuted tracks at 120 BPM. Each track carries a different sine frequency from 224 to 4,288 Hz in 32 Hz steps. Gain stays at 10% per channel and 60% on the master. The loop retriggers all recordings every four seconds. This checks decoding, simultaneous mixing and transport callbacks. Dense polyphonic synthesis, live inputs and stacks of inserts need separate tests.

The probe adds passive analyser taps to the existing browser destination feeds. Every 200 ms it counts the most distinct tones heard together on a single feed. Each expected spectral peak must exceed −75 dB and both adjacent halfway points by 9 dB. The feed with the most detected tones supplies the audio clock and Chromium playback statistics. The report compares that clock against wall time after an 850 ms warmup. A healthy spectrum by itself cannot establish uninterrupted playback.

The mixer opens and closes every 15 seconds, or more frequently for short runs. The report separates browser click-to-paint estimates from the longer Playwright operation. The former measures from the native click to the second animation frame once the first mixer control or the closed drawer is present. It also records the worst main-thread task of at least 50 ms. These measurements exclude physical input and display latency.

Treat a failed report as evidence to investigate. The playback probe requires an advancing transport, at least three measurements per second, all 128 tones in at least 95% of observations, a clock within 2% of elapsed wall time, zero reported underruns and no browser errors. A browser without playback statistics cannot confirm the last audio requirement. No audio qualification follows from a pass on one machine.

### Export

The WAV fixture is a separate four-part piano arrangement with one note every second per part. The 600-second test contains 2,400 overlapping note events over 300 bars. It measures the export action through availability of the downloaded file. It scans the file in 64 KiB blocks, checking RIFF dimensions, stereo 44.1 kHz 16-bit PCM, exact duration, zero full-scale samples and signal in both channels for every one-second interval. The download is discarded with the browser profile. The report retains the file hash.

The offline engine defers construction of future modeled voices on long renders in browsers that support offline suspend and resume. It schedules 12-second groups on the original sample clock, with a second of lead time. Existing notes, routing, filters, automation and effect tails keep running on the same graph. The progress indicator uses rendered frames at each suspension. Browsers without these methods use the previous eager scheduling path. Short exports, sampled instruments, timeline recordings and drum scheduling retain their existing paths. The full PCM buffer is still allocated. The existing time and memory checks still apply.

## Observations on OperatorOS

Chrome 158.0.8127.108 on Windows, Core i9-10900X with 20 logical processors and 32 GiB of RAM. These are individual runs on a shared development machine. Exact timing and reported underruns vary with browser, driver and concurrent load.

These are local build snapshots during development. The release manifest may change as other work lands. The two columns after PR #18 identify successive optimizations and the third measurement overlapped another browser test during the last 20 seconds.

| 120-second playback trial | PR #18 baseline | Deferred controls and unused effects | Further audio graph changes |
|---|---:|---:|---:|
| Manifest prefix | `c22324a9` | `906f35c3` | `6bdfee32` |
| Master clock / wall time | 47.13 / 121.73 s | 116.00 / 120.02 s | 120.02 / 120.01 s |
| Clock ratio | 38.71% | 96.66% | 100.004% |
| Complete 128-frequency observations | 540 of 543 | 600 of 600 | 600 of 600 |
| Browser-reported underrun events during measurement | 10,163 | 1,142 | 1 (11.8 ms) |
| Mixer open, click to paint | 988–1,639 ms | 91–102 ms | 82–99 ms |
| Mixer close, click to paint | 243–269 ms | 45–47 ms | 46–51 ms |
| Longest main-thread task | 1,447 ms | 82 ms | 73 ms |
| Result | Failed | Failed | Failed |

The separate quiet retry on `6bdfee32` advanced 120.301 seconds in 120.295 wall seconds. All 601 observations contained all 128 frequencies. Mixer paint took 84–95 ms to open and 43–51 ms to close. The longest main-thread task was 75 ms. Chrome reported one 7.7 ms underrun. The strict zero-underrun test remains open. These data establish sustained clock movement and concurrent output on this configuration. They cannot establish glitch-free playback under load.

The revised mixer defers controls on distant strips above 16 tracks. Every track retains its anchor, name and scroll target. Focus or horizontal scrolling reveals controls. Previously opened controls remain mounted to retain edits and floating windows. Their meters skip offscreen reads. The wide-project regression covers keyboard access, automation visibility, distant mute edits and an open effects window during scroll.

The original WAV render was still mixing at the initial 300-second watchdog. The same fixture completed in 57.80 seconds on build `98ac519d`, including 51.29 seconds inside the native renderer. The 26,460,000-frame stereo file was 105,840,044 bytes. It contained no clipped samples or silent one-second windows. The output PCM allocation was 211,680,000 bytes. Windows reported a peak renderer working set of 639,262,720 bytes, including the browser page and rendering work. JavaScript heap measurements alone omit native allocations.

The windowed-render regression compares every stereo PCM sample with the eager fallback over 32 seconds, including overlapping notes, a long note across both boundaries, a retrigger, an off-grid onset and delay. Its tolerance is one 16-bit quantization step. It also checks cancellation at the first suspension. Device listening, end-to-end physical latency and real recording sessions remain separate acceptance work.
