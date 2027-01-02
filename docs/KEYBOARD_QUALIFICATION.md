# Recorded keyboard qualification

[Direct worker acceptance · rc.27](DIRECT_SYNTHESIS.md) exercises independently phased voices and the actual shipped bridge. Preserve the results for the older external worklets below as separate trials.

Local Windows candidate from `c03b843` on `codex/engine-2-fidelity`. See [profile specifications and rollback](KEYBOARD_FIDELITY.md). Browser runs used fresh test data and local resources. No customer song, microphone input, loopback recording or production service was used for the performance studies.

## Measured sources and resource use

| Check | Reference | Neon Keys |
|---|---:|---:|
| Encoded content | 8,396,558 bytes | 5,744,728 bytes |
| 48 kHz float PCM | 94,355,608 bytes | 36,334,084 bytes |
| Local Chrome install, cold | 303.4 ms | 211.4 ms |
| Local Chrome verify, warm | 69.9 ms | 53.3 ms |
| Pitch probe | A3, +0.98 cents | C4, −0.83 cents |
| Time to 1% of peak | 3.17–5.15 ms | 0.21–1.71 ms |
| Fraction of spectral energy above 2 kHz, softest to hardest | 0.0000073 → 0.00614 | 0.00524 → 0.06432 |

[Reference](evidence/keys/Reference.json) and [Neon Keys](evidence/keys/neon.json) are single observations on Chrome 159.0.8154.113 from a local server. Warm verification rehashes the cached media. Installation times exclude project insertion. PCM is the calculated resident audio, excluding decoder scratch space, compressed copies, undo and browser overhead. The separate [small backend fixture](evidence/keys/backend.json) exercises pinning, disposal, shared decode and controller independence. The [source verifier](../scripts/keys/verify.py) uses a one-second Hann window with 0.125 Hz FFT bins. The ±15 cent gate covers the named roots at each velocity, not a tuning assessment of every key. [Probe data](evidence/keys/verification.json) includes both preview encoders. All four lossy comparisons aligned at zero frames with correlation above 0.9989.

The existing bounded transfer test fetched the same 104 verified Hollow Five files with a simulated 60 ms delay on each response. [Desktop](evidence/keys/transfer/desktop.json) used four slots, 2,156 ms cold and 62 ms warm. [Wide touch](evidence/keys/transfer/touch-desktop.json) used two slots, 3,910 and 56 ms. [Phone emulation](evidence/keys/transfer/phone.json) used two slots, 3,556 and 55 ms. All warm trials made zero recording requests. Keep the 1 MiB and 512 KiB read-ahead reservations, and the 32 MiB and conservative 8 MiB idle PCM budgets. Touch simulation does not measure phone memory or thermal behavior.

## Time and continuity

The [opt-in Chrome trace](evidence/keys/worklet.json) used 48 kHz, a 128-frame quantum, 10 ms reported base latency and 40 ms reported output latency. For four timestamped hits, both channel errors were zero with three voices at peak, 9,984 PCM bytes, no late starts, no discontinuities and zero reported underrun events. A separate deliberate failure case reached 128 queued events, reported two overflows and a 4,800-frame late event. The processor lacked a monotonic timer. Per-processor deadline misses are therefore unknown.

The Chrome trace recorded 153 destination renders with zero durations above 2.667 ms. Mean, p95 and maximum were 0.644, 0.869 and 1.202 ms. Measured thread CPU was 60.758 ms across those renders, 14.89% of their combined quantum time. The trace includes instrumentation and the rest of the graph. Driver callbacks batched multiple quanta. A short trace cannot establish speaker latency, sustained CPU capacity or absence of hardware glitches.

## External engines

The [license and hash inventory](evidence/keys/licenses.json) identifies the exact external files. No library installer, new production runtime dependency, shared-memory requirement or second Studio transport was added. The JS adapter supports an owner-provided state serializer, optional parameter automation and unsupported-command reporting. Native selection checkpoints cover rotation and the current switch. State for held notes and pedals is recovered by replay. The adapter does not add new persistent controller lanes, a common random seed for stochastic Tone patches or universal SF2/SFZ compatibility.

[FluidSynth via js-synthesizer](https://github.com/jet2jet/js-synthesizer) was tested first. Version 1.13.0 uses the pinned 2.4.6 build without libsndfile. [Chrome](evidence/keys/chrome-trial.json) and [Firefox](evidence/keys/firefox-trial.json) exercised the generated SoundFont, velocity, bend, sustain, release, disposal and independent software rendering. The stronger strike repeated with identical bytes. The Chrome live probe went from 440.00 to 493.31 Hz under pedal and bend. The file API stub and missing channel 9 percussion warnings are expected for this one-preset fixture. No SF3, orchestral SoundFont or untrusted bank qualification is implied.

The separate [sfizz-webaudio revision](https://github.com/sfztools/sfizz-webaudio/tree/b05cef09cc5df918ed727a466865869bac0cc99c) pins [sfizz core](https://github.com/sfztools/sfizz/tree/ecef627bc96b5d283451d65de6a2a8c66fd9593b). Its external file loader can be tested on an existing context. Its bridge renders fixed 128-frame blocks and sends zero-delay messages. The prototype rejects off-grid offline events. Memory growth, worklet-side file preparation and per-block views and notifications need further work. Keep both engines out of the distribution until a reproducible linked build, complete notices, replacement rights where applicable, bounded resource use and native-browser timing tests are available.

The [instrument timeline trial](evidence/keys/fluid.json) intentionally requests a 37-frame shift of the same hard strike. Its onset moves from frame 1,283 to 1,347, a 64-frame shift. The resulting 27-frame differential error fails the ±1-frame gate. A partial software block does not by itself guarantee sample-accurate FluidSynth dispatch. The test reports this negative result separately from basic playback success.

The pinned sfizz trial used a single verified VCSL FLAC served separately from a minimal SFZ. The initial Chrome attempt with request interception failed to load the worklet. [Chrome](evidence/keys/sfizz-chrome.json) and [Firefox](evidence/keys/sfizz-firefox.json) both completed with an allowlisted loopback server. Each resolved one region, sustained under pedal and returned to zero. Direct WASM software rendering repeated with identical hashes and the expected frame 1,280 onset. Each instance exposed 64 MiB of linear memory. Firefox warned about a deprecated WASM exception instruction. These tests establish a single-region, block-aligned example only.

The independent [Chrome](evidence/keys/portable-chrome.json) and [Firefox](evidence/keys/portable-firefox.json) trials also loaded the two complete portable SFZs into the external worklet. All 80 piano regions and 48 FM regions resolved. Both trials sampled A3 at every velocity layer and measured the residual 720 ms after key-up. These are real-time bank probes. The separate repeatable offline sfizz test covers just the single FLAC region and block-aligned events.

## Live and offline comparison

The [reference performance](evidence/keys/parity.json) uses the event adapter in a native voice with pedal, expression, bend and MIDI zero-velocity release. It schedules 12 events across four dynamics and compares both channels of 72,000 frames at 48 kHz. It captures internally upstream of a muted output. The test requires complete frames, onset difference at most one frame, correlation above 0.999, relative RMS error below 1%, absolute RMS level difference below 0.1 dB and first-difference energy difference below 0.2 dB. The last value is a high-frequency weighting check. Cross-browser bit equality is not required.

The [initial trial](evidence/keys/unmatched-phase.json) failed the waveform bound. Detune is evaluated once per rendering block. The live start was 96 frames into a 128-frame block while the offline context began at zero. Repeating with the original unmatched phase retained 3.95% left and 3.54% right relative RMS error. With the same block phase, pre-roll and unrounded musical event positions, both onsets matched and the largest absolute sample difference was 2.24 × 10⁻⁸. Independent single-voice repeats matched exactly. Overlapping Web Audio sums differed by up to 1.50 × 10⁻⁸, within one float32 step at unity. The initial strict floating-point equality check failed for the overlapping voices. The trial preserves the observed differences and applies exact equality only to deterministic single-source audio.

A [second isolated run](evidence/keys/parity-repeat.json) also met the thresholds. Relative RMS errors were 0.086% left and 0.016% right with worst individual differences of 0.00333 and 0.00085. The live and offline outputs are not guaranteed identical. Both single-voice offline repeats were exact.

A capture started immediately after the nine exports failed the continuity check. No missing frames were filled. The harness now runs the live test alone on a fresh graph. These are isolated results. Project export does not know the block phase of a previous live performance. Arbitrary live bends can still differ from software rendering.

## Listening files

[Studio exports](evidence/keys/studies.json) and [independent WAV measurements](evidence/keys/measurements.json) cover 13 stereo PCM16 files. Nine are 48 kHz studies and four are 44.1 kHz dry and processed comparisons. Peaks stayed below full scale. The A/B piano performances use identical 13-note scores at 84 BPM. In the 8.60–9.15 second window the original Studio signal had ended. Reference retained −49.06 dBFS RMS. A reported −240 dB value is the measurement floor for digital silence. Equal-velocity snare pairs measured 0.787–0.964 correlation in their first 150 ms. These figures include any previous decay. The oldest held notes in the four-part string study extend past six seconds. Its quietest 100 ms window between seconds one and six measured −29.91 dBFS RMS. The six-part arrangement contains 148 events at 106 BPM. No waveform result certifies subjective realism.

The [listening archive](evidence/keys/listen.json) includes 13 WAVs, two sample-inclusive Studio project files, original notices, measurements and SHA-256 digests. The [two standalone SFZ archives](evidence/keys/sfz.json) were generated from those projects. CRC and file checks passed after packing. A subsequent Studio import through the visible file and folder pickers reproduced all 128 zones and all 128 WAV digests. Three FM and four piano velocity probes on A3 produced signal with no active voices 900 ms after release. The checks do not count reused release samples twice.

## Release checks

The [built client](evidence/keys/studio-build.json) identifies version 4.6.0-rc.25 and source `f13df930d67a52db067802c8931452845e3ba38e`. This is a local candidate. The [public tree comparison](evidence/keys/tree.json) matched 1,848 files in the Git tree, working copy and local deployment directory, including 1,749 recordings in eleven inventories, 40 demonstration files and 59 supporting files. No hosted build was changed or requalified.

- Node 24.19.0, frozen pnpm 10.34.5 install, both audits with zero reported advisories. The first typecheck caught a missing optional receipt return. After repair, `pnpm verify:release` passed all enabled gates. The gate ran 319 Studio unit and 79 storage tests, eight companion tests, seven API checks, two additional integration checks and sixteen reporter cases. The disposable PostgreSQL and platform-specific reporter cases were skipped. The [browser ledger](evidence/keys/gate.json) includes 343 development passes, 27 skips, 31 static passes and one skip. The normal run omits the long soak and optional fixtures. Test durations include automation.
- After that gate, a separate 44.1 kHz device-rate trial reproduced an omitted Reference instrument at 96 kHz export. Upsampling the saved samples exceeded the 96 MiB cap. Standard-rate samples now prepare at 48 kHz on high-rate graphs. The full workspace typecheck, production builds, 398 Studio and storage tests and bundle budget checks passed again. Studio initial JavaScript was 376.32 kB compressed. The complete 370-case development suite was not rerun after the rate correction.
- Four keyboard tests passed with the 44.1 kHz constructor override, including the partially installed pack with exactly the missing bytes available. The [Reference](evidence/keys/Reference-44100.json) and [Neon Keys](evidence/keys/neon-44100.json) projects each retained their samples after offline pack removal, produced audible playback and exported at 44.1 and 96 kHz. Eleven default-rate keyboard, backend and mapped-playback tests passed on the corrected code.
- The original piano verifier compared both existing WAV demonstrations. The Forge, fretted including pitch, bowed, wind, Palm Room signal, Vault loop and original ten-inventory decoded PCM verifiers passed. The new keyboard verifier separately checked the two pinned source trees and all 112 new FLACs. The combined release inventory reconciled all files. The opt-in sample worklet and metronome checks passed separately.
- The browser checks are automated. No musician, device lab, real microphone or end-to-end speaker measurement is inferred. The post-publication origin verification, installed-client upgrade from an actual hosted release, physical Android, native desktop Safari and independently tracked iOS acceptance remain open.

## Browser compatibility

The [static UI probe](evidence/keys/browser.json) starts with the catalog, checks that browsing causes no audio transfers, installs the selected bank, cuts the network, adds a study, plays and stops. Each successful profile saw one running 48 kHz audio clock, no page errors, a ready sampled instrument with active sources, a stereo master signal and no overflow in the dialog. An independent [fresh-profile import](evidence/keys/listening-check.json) in Chrome checked each standalone project without starter tracks and requested no FLAC or Ogg media. The same check opened 13 listening controls at 320 pixels and switched the A/B piano at 8.5 seconds.

| Local browser | Neon and Reference | Block size | Reported underrun events |
|---|---|---:|---:|
| Chrome 159.0.8154.113 | Both passed | 128 | 0 at observation |
| Edge 159.0.4402.72 | Both passed | 128 | 0 at observation |
| Playwright Firefox 150.0.2 | Both passed | Unavailable | Unavailable |
| Chrome 159 touch emulation, 390 × 844 | Both passed | 128 | 0 at observation |
| Playwright WebKit 26.4 on Windows | Blocked before audio startup | Unavailable | Unavailable |
| Native desktop Safari, Android hardware, iOS | Untested | Unknown | Unknown |

The first Windows WebKit launch lacked the checkout's pinned runner. After installing the exact runner outside the checkout, instrumentation failed because its target was absent. The same-origin metadata page independently lacked AudioContext, webkitAudioContext, OfflineAudioContext and AudioWorkletNode. No WebKit success is inferred from that environment. Desktop Safari is still a release gate. iOS remains separately deferred by the owner.

[Compatibility clock data](evidence/keys/clocks.json) covers requests before Studio import in development and the static build. Fourteen Chrome and Firefox development cases and ten production cases passed. The two development-only cases per browser cover connection isolation and the backend. The shared cases cover default, Dense Mix and rejected block settings, a muted whole loop and timed PCM capture. Chrome reported 128, 768 and 128 frames respectively, with base and output latency of 10/40, 80/112 and 80/112 ms. Firefox accepted the option paths but exposed neither block size nor underrun totals. Browser-reported latency is not round-trip delay.

## Stabilization checklist

| Exercise | Evidence and limits |
|---|---|
| Startup, Enable Audio and Space | [Production controls](evidence/keys/controls.json) opened Neon Keys in fresh profiles, used Space to start, pause and resume, then Stop. No console or page errors were recorded. |
| Ten minutes of playback | [600.662 seconds](evidence/keys/soak.json) with 20 advancing transport, mode switch and mixer responsiveness checks on the built Basic song. Stop and Panic passed. No page errors. This was a separate Chromium run. |
| Visuals during playback | Diagnostics opened while playing. The master scope stopped drawing when hidden and resumed on return. Performance Mode reduced the measured line segments per draw from 255 to 63. Other hidden panels were not individually instrumented. |
| Demo, Stop, Panic, mixer during playback | Welcome and dense demo playback, Basic mode transitions, Panic and active source disposal tested. |
| Save, load and unchanged autosave | Header, keyboard, Basic and phone saves, blocked writes, two-tab conflicts, compact restore and no duplicate writes covered. |
| Sample import, portable JSON and WAV | User instrument tests, 128 new bank placements including 16 reused releases, compact project reimport and independently decoded stereo WAVs. |
| Switching and repeated opening | Kit isolation, bounded retriggers, pin release, pending edits and transport re-entry covered. A long-term heap plateau under repeated whole-song changes has not been established. |
| Production compared to development | Both workflows and compatibility paths ran. No general performance advantage is claimed. |

## Reproduce the checks

Use Node 24 and pnpm 10.34.5. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to a local browser where necessary. Run playback, browser and export checks sequentially. Use a private directory outside the checkout for all render output and lab files.

1. Install with `pnpm install --frozen-lockfile`. Run `pnpm audit`, `pnpm audit --prod` and `pnpm verify:release`. Use `STUDIO_TEST_FIREFOX=1` for the additional production checks. The root workspace provides no lint script.
2. Run `python scripts/instrument-inventory.py` from the checkout and compare to [the inventory](evidence/qualification/inventory.json). Run `python scripts/keys/verify.py` with NumPy, SciPy and SoundFile. Append the local parent directory of the locked `sal` and `vcsl` source trees to decode the original masters as well. Rebuild only when intentionally changing the delivery via `python scripts/keys/build.py <parent>`. Restage previews with `python scripts/keys/previews.py <prints>` and verify again. No upstream archive belongs in the checkout.
3. From `artifacts/studio`, run `pnpm exec playwright test recorded-keys.spec.ts instrument-backend.spec.ts` with `STUDIO_KEYS_REPORT` set to the external `prints` folder. Repeat the keyboard spec with `STUDIO_KEYS_RATE=44100` and a fresh report folder. Enable `VITE_STUDIO_ENABLE_AUDIO_WORKLETS=1` only for the isolated worklet trial. Set `STUDIO_WORKLET_REPORT` to a temporary JSON and run `pnpm exec playwright test worklet-sample.spec.ts`. Use `scripts/keys/timing.py` to summarize that file. Keep raw traces out of the distribution.
4. From the root, run `node scripts/keys/performances.mjs <work>/studies`, then separately `node scripts/keys/performances.mjs <work>/isolated --parity`, `python scripts/keys/listening.py <work>` and `node scripts/keys/listening-check.mjs <work>/Studio-Listening`. These require Chrome, the prepared `prints` folder and a completed Studio build. Use `node scripts/keys/built.mjs <work>/built.json` for the browser matrix. After committing and rebuilding, `node scripts/keys/public-tree.mjs` compares source and local deployment bytes to Git.
5. With separately reviewed, pinned lab inputs, run `node scripts/shogun/fluidsynth-trial.mjs <package>`, `node scripts/shogun/browser-wasm-trial.mjs <package>` and `node scripts/keys/sfizz-trial.mjs <sfizz>`. Append `firefox` to each browser command for Firefox. The harnesses are deliberately separate from the client.
6. From `artifacts/studio`, enable `STUDIO_LEARNING_SOAK=1` and `STUDIO_PRODUCTION_TEST=1` and run `pnpm run test:release --project=chromium -g "ten minutes"` alone. Inspect the advancing position and mixer checks. Do not use this workflow as a hardware acceptance result.

7. Run `python scripts/keys/sfz_packs.py <work>`. Set `STUDIO_KEYBOARD_SFZ` to the same absolute directory and run `pnpm exec playwright test keyboard-sfz.spec.ts` from the Studio workspace. From the root run `node scripts/keys/controls.mjs <work>/Studio-Listening` for the separate performance-mode and hidden-scope test. To exercise the exact reviewed archives with the external engine, use `node scripts/keys/sfizz-trial.mjs <sfizz> chrome <work>` or substitute `firefox`. These extended trials reject any manifest that differs from the reviewed hashes. Verify regenerated material before updating the evidence.

## Listening review still required

Use the offline listening page or the full-resolution stereo WAVs. Keep the playback level comfortable. Match perceived loudness for tonal judgments and compare the original levels separately. Record the playback device, interface, monitor or headphones, reviewer and exact take.

- Pianist — compare the two 84 BPM takes at the same position. Judge the four dynamic steps, hammer releases and chord decay during the gap from 8.6 to 9.15 seconds. Play chromatically across sampled roots and repeat velocities on either side of 44, 70 and 99. Listen for conspicuous switches, unnatural shortening and noise.
- Keyboard player — compare dry and treated Last Train at the same bar. Check FM brightness, note cutoffs, bass definition and compressor pumping. Check the same questions for Glass Steps and its Blue Lantern mix.
- Drummer and guitarist — judge repeated snare pairs, choke and release, fingered bass dynamics, and the single-dynamic nylon guitar. Check soft repeated notes for machine-like repetition.
- String player and mix engineer — listen for sustain loop seams in Long Light and switch timing in Ascending Glass. Follow the inner voices in Night crossing and check masking, image stability and release tails. Compare monitors, headphones and a constrained speaker.
- Rehearse native Safari desktop first, then Android hardware and independently tracked iPhone/iPad controls. Include interrupted installs, eviction, portable restore, device changes, output delay, memory pressure and sustained playback. Retain all failures and version information before any release decision.
