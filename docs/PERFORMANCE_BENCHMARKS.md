# Studio Performance Benchmarks

[Direct synthesis · rc.27](DIRECT_SYNTHESIS.md) requires zero missing performance frames and exact relative onsets in the generated stereo trials. Track packet overruns separately. At 48 kHz Chrome reported 128 frames normally and 768 in Dense Mix with a 4,608-frame queue in Dense Mix.

## Preview and dense demo · rc.26

On Windows with Playwright Firefox, repeated accessibility snapshots while waiting for Pause contributed to 759–792 ms heartbeat gaps. Waiting for that button before the same accessibility assertion produced maxima of 199, 183 and 210 ms in three isolated runs. The 750 ms limit, audible master check and native drum requirements are unchanged. This measures the page event loop. Hardware underruns require independent telemetry.

[rc.26 qualification](INSTRUMENT_MODULES.md#acceptance-and-rollback) separates worker preparation from real-time scheduling. Both 48 kHz fixtures retained the exact 37-frame shift after preparation in Chrome and Firefox. In the local production smoke test the download, render and readiness ranges were 397–1,205 ms cold and 288–818 ms offline across Chrome, Edge and Firefox. These are individual small fixtures, not guaranteed latencies.

## Keyboard delivery and worklet timing

[Local measurements](KEYBOARD_QUALIFICATION.md) cover cold and warm cache work, PCM sizes, repeat renders and the instrument worklet. The Chrome trace includes other graph nodes. Driver callback batching, musical latency and physical output require separate measurement.

[Compatibility stress · rc.25](AUDIO_ENGINE.md#buffer-requests-on-the-compatibility-path--rc25). Document the browser's selected buffer separately from the Dense Mix request. The 128-track Firefox trial had every target frequency but missed synth starts and ran slower than real time.

[Firefox clip recovery](AUDIO_ENGINE.md#firefox-clip-playback--rc25) measured an output peak near 504 Hz for the generated 500 Hz signal after activation. Chrome and Firefox each released all 14 connections in their lifecycle trials.

[rc.25 mixer measurements](MIXER_ROUTE_REVERSAL.md#results-on-windows) cover 45 offline fades and 13 live trials, including 117 changes to dry compressors on a sounding group. The largest observed deviation from the two target levels was below 0.00000085. On Firefox the additional connection allowance can delay a live edit by 24 ms. Physical response remains unmeasured.

[Dense Mix route trials](MIXER_ROUTE_REVERSAL.md#dense-mix-route-timing--rc24) cover the subsequent timing change at `1c20b03`. The earlier rapid mixer numbers below describe the header change at `4fe0711`. Opening a mixer and changing an audio route have separate timing measurements.

## rc.24 · opening the 128-track mixer

The [six isolated trials](evidence/rc24/rapid-mixer.json) compared a local copy of the public rc.23 bundles (`f5661e1`) with the production build of `4fe0711`. Both ran three times for 20 seconds on Windows Chrome 159 at 1440 × 980 with the same 128-track input, eight synth tracks, no compressor inserts and [rapid mixer timing](STUDIO_STRESS.md#rapid-mixer-trial). Each run recorded 160 oscillator starts, a 768-frame quantum at 48 kHz and 80 ms base latency in Dense Mix.

| Measurement | rc.23 | rc.24 |
|---|---:|---:|
| Track strip descendants on each of 21 openings | 2,767 | 1,303 |
| Click to second frame on open, median / max ms | 88 / 108 | 73 / 85 |
| Whole automation operation on open, median / max ms | 326 / 392 | 336 / 393 |
| Click to second frame on close, median / max ms | 45 / 82 | 49 / 66 |
| Whole automation operation on close, median / max ms | 365 / 434 | 366 / 412 |
| Complete 128-tone spectra | 299 / 299 | 300 / 300 |
| Clock ratio, min to max | 0.999405–1.000299 | 0.998974–1.001389 |
| Reported underruns / transport errors | 0 / 0 | 0 / 0 |

The clearest result is 1,464 fewer initial elements. The opening frame estimate improved in these runs. Neither overall driver time nor median closing time improved. No input latency, sound quality or long-session conclusion follows from these short trials.

After the [one-block margin](MIXER_ROUTE_REVERSAL.md#render-block-boundaries), all eight isolated Chrome trials and five extended trials passed. The extended tests added 95 four-compressor insertions and removals. Peak adjacent change across those extra edits stayed below 0.00000039.

The [rc.23 parallel compressor trial](MIXER_ROUTE_REVERSAL.md#parallel-delay-changes--rc23) checks the entire edit because the previous mixer could fall silent with an adjacent step below 0.0007. All six complete batched captures kept both channels within 0.0000004 of 0.40 and 0.20. The largest cabinet error was below 0.00000036. Two other trials failed on repeated timestamps. See the measurement log for earlier gaps and the idle control.

The [rc.22 decay measurement](MIXER_ROUTE_REVERSAL.md#filter-decay-through-both-directions) compared 6,928 stereo frames in each of five isolated trials. Maximum error stayed below 0.000000224. Replacing the active filter in a separate control raised it to 0.23415 and failed the test.

[rc.22 delayed return](MIXER_ROUTE_REVERSAL.md) — The five complete Chrome trials settled at 0.60 with a constant lane. The separate ramp test measured 0.50. These synthetic checks measure the captured mix and preserve missing-block failures separately.

[rc.21 mixer measurements](MIXER_ROUTE_REVERSAL.md) cover native graph connection time, settled channel level and adjacent sample steps. Report missing capture frames separately. These measurements cannot establish speaker latency, hardware underruns or listening quality.

[rc.20 project-open checks](PROJECT_OPEN.md) compare the chosen project and tempo across reloads. They establish correctness only. Keep the existing dense playback and export measurements separate.

The [rc.19 qualification check](QUALIFICATION.md) adds release-only downloads. No playback profile includes this network workload. Preserve the separate [transport, render-capacity, mixer and export trials](evidence/discovery/CAPACITY.md).

The [short capacity report](evidence/discovery/CAPACITY.md) records ten additional isolated playback trials, plus 15 independent exports. At 128 tracks the four-second WAV took 5.979–6.643 s across three layouts on one Windows desktop. The two touch profiles reached 336.2 and 445.9 MiB observed JS heap in playback. No physical mobile claim is made.

[Palm Room measurements](evidence/hand/hand.json) include local installation, warm verification and WAV timing. [Five desktop sessions](evidence/rc15/capacity.json) separately cover 8–128 generated tracks. Neither exercise establishes physical phone capacity.

**[Stereo export ceiling · rc.16](TRUE_PEAK.md)** — Independent reconstruction differed by at most 0.0374 dB across twenty phase cases. A 45° 12 kHz burst changed from +1.215 to −1.2496 dBTP at a −1 dBTP ceiling. Ten FLAC and WAV pairs matched over 1,032,600 signed channel values.

**[Winds, installation and pitch editing · rc.15](WIND_INSTRUMENTS.md)** — Controlled 60 ms latency tests for Hollow Five reduced cold install from 7,193 to 1,866 ms on desktop and 6,879 to 3,471 ms on emulated touch. [Protocol and limits](PACK_TRANSFER.md).

**[Cabinet responses and vocal cleanup · rc.14](CABINET.md)** — The 60 ms impulse landed at 2,646, 2,880, 5,292 and 5,760 frames across four rates. The 6.5 kHz burst fell 7.60 dB with a 0.002 dB change at 200 Hz. These are generated probes.

**[Bowed strings · rc.13](BOWED_INSTRUMENTS.md)** — 10,617,467 bytes of compressed assets, 12,458,541 including previews. The largest single bank needs 14,742,080 bytes of mono PCM at 48 kHz. This excludes mixer memory, UI and file data.

**[Glide, rhythm and lossless mixdown · rc.12](BASS_AND_EXPORT.md)** — Chrome measured 155.71 Hz live and 156.58 Hz from WAV in the middle of the 110–220 Hz slide. The independent eight-pair decoder matched 663,120 signed samples. These checks exclude native I/O and sustained export load.

**[Recording and reversible editing · rc.11](PCM_RECORDING.md)** — The stereo fixture delivered 48,000 frames and the restored mono comp followed 220 → 330 → 220 Hz in playback and WAV. A separate [freeze trial](TRACK_FREEZE.md) measured a live signal with the pitched voice parked.

**[Recorded bass and guitar · rc.10](FRETTED_INSTRUMENTS.md)** — 240 encoded FLACs total 11,764,947 bytes. The largest single bank by file count contains 104 recordings and decodes to 31,200,000 bytes at 48 kHz. Browser heap alone excludes native buffers.

**[Ninja Audio Engine 2.0 · rc.9](ENGINE_2.md)** — The generated three-file bank reused all 207,360 bytes across a second voice. Two offline contexts measuring the native voice and the planner agreed sample for sample in the fixture.

**[Reference sessions · rc.8](REFERENCE_SESSIONS.md)** — See the three independent rc.7 stress reports, clock and oscillator counts alongside the seven measured reference renders.

**[Recorded mixes · rc.7](INSTRUMENT_MIXES.md)** — Separate the clean rc.6 endurance result from the insert and audition tests. Processor displays use the shared visibility-aware ticker and no new audio nodes.

**[Forge Room · rc.6](FORGE_ROOM.md)** — Run forge-room.spec.ts with STUDIO_KIT_REPORT set to a new path. Measure download, warm verification and offline export separately.

**[Time stretch and local song forms · rc.5](STRETCH_AND_FORM.md)** — Test 44.1 and 48 kHz mono and opposed stereo pairs and isolated attacks across 0.5, 0.8, 1.25 and 2 times duration. These worker fixtures measure output. Device deadlines need separate measurements.

**[Shared dynamics · rc.4](CLIP_AND_SIDECHAIN.md)** — The key consumes a native detector path only while enabled. The audio clip gain node is optional. Check exact loop seams and repeated wet/dry changes independently.

**[Local versions and scores · rc.3](LOCAL_VERSIONS.md)** — Run full score renders separately from continuity measurements. Version reads now include project metadata and media in one transaction. Fingerprints are still prepared outside it.

**[Shogun Grand · rc.2](SHOGUN_GRAND.md)** — [Isolated baseline trials](evidence/rc2/bench) cover 8, 16, 32, 64 and 128 audio tracks on Windows Chrome at 48 kHz, 80 ms Dense Mix, 768 frames. Each 14 s run used zero synths and zero inserts. All spectra were complete with zero reported underruns. Clock ratios in order were 1.00462, 0.99966, 1.004428, 1.002331 and 0.998614. These short trials do not qualify phones, mixed DSP loads or endurance.

Run the existing built playback probe with STUDIO_BENCH_TRACKS set to 8, 16, 32, 64 or 128. Default 128. Keep insert, synth, combined and long WAV runs separate. Smoke durations do not establish endurance.

## December 17 · long mix pass

Chrome 159 on OperatorOS at 48 kHz. These timed runs were isolated from builds, browser suites and other audio trials. Tests measure the master, transport, native callbacks and mixer independently.

| Dense Mix trial | Wall time | Complete master spectra | Synth starts | Audio / wall | Browser underruns |
|---|---:|---:|---:|---:|---:|
| Previous build, 128 compressors and eight synth layers | 120 s | 599/599 | 738 | 0.7682 | 63, 5.04 s |
| Candidate, same workload | 120 s | 600/600 | 960 | 1.0000 | 0 |

The candidate used 768 frames and 80 ms base latency. The slowest measured mixer open paint fell from 451 to 167 ms across four opens per trial. End-to-end automation round trips still ranged from 460 to 616 ms. Reported output latency was 112 ms. Hardware timing still needs output-to-input cable measurement. The separate 48 kHz WASAPI pilot found all 128 tones in both channels in 100 of 100 windows on each of Realtek and AudioBox USB iTwo. Those short endpoint checks use a generated signal independent of Studio.

| Stereo WAV, 44.1 kHz PCM16 | Frames | File bytes | Elapsed | Sections | Largest master allocation | Peak observed JS heap |
|---|---:|---:|---:|---:|---:|---:|
| 30 minutes | 79,380,000 | 317,520,044 | 213.55 s | 20 | 35,113,400 B | 131,315,497 B |
| 60 minutes | 158,760,000 | 635,040,044 | 429.44 s | 40 | 35,113,400 B | 182,878,016 B |

Both four-track files passed full duration, stereo energy each second and zero clipped samples. Separate sustained stereo coverage crossed joins at 90 and 180 seconds. Peak main-thread tasks reached 565 and 870 ms respectively. A single buffer size and the JS heap are partial measurements. Decoded assets, browser native storage and final file memory can increase independently. These runs used the long WAV implementation before an additional pre-roll allowance for nonzero range starts. The full-song path is unchanged.

## Production audio clock · December 17

Mobile WebKit 26.4 with a browser constructor probe found two running contexts before and after a suspension on 9868526. The next static build reported one in both cases. Check hardware underruns separately.

## December 17 · WAV export

A separate 600-second four-piano export completed in 61.19 seconds. The stereo 44.1 kHz PCM16 WAV contained 26,460,000 frames and 105,840,044 bytes. The peak was 0.142 full scale, with zero clipped samples and a minimum one-second RMS of 0.0249. This trial does not measure a 128-track export.

## December 17 · candidate and synth checks

The isolated candidate matched the [published baseline](../artifacts/studio/PERF_BASELINE.md) on all 3,000 spectra with no transport errors or reported underruns. Chrome measured an 80 ms base and estimated 112 ms output latency. Longest mixer open fell from 161 to 123 ms in these two trials.

With eight live synth parts added to the 128 audio channels, a separate 120-second run recorded 960 oscillator starts, all 128 tones in all 598 observations and zero underruns. The clock ratio was 1.000023, the mixer opened in 130–185 ms and closed in 74–94 ms. The longest main-thread task took 110 ms. This is a mixed session, short of 128 simultaneous synthesizers.

## December 17 · isolated Chrome 159, OperatorOS

The [production stress procedure](STUDIO_STRESS.md) first measured the published release at `45957b2` for ten minutes. Dense Mix returned 3,000 complete spectra and no underruns. A separate 120-second candidate trial with 128 compressor inserts produced 600 complete observations, zero transport errors, zero reported underruns and a clock ratio of 0.999938. Mixer open took 129–140 ms and close took 66–80 ms. The busiest sampled callback reached 97.85% render capacity. The browser could miss deadlines with additional workload.

An earlier profiling attempt stopped when the inspector requested timing for an expired context after import. The corrected diagnostic drops that ID, still requires a live sample at every toggle, and does not change the audio acceptance thresholds.

## Dense Mix and minimal Web Audio control

The final 61c8b6c audio run on OperatorOS kept all 128 tones in 3,000 observations and had no transport errors across 39 mixer toggles. Maximum measured mixer paint was 129 ms. Two underruns totaling 19.5 ms occurred with the mixer closed. A separate 600-second, one-oscillator control without Studio had one 7.9 ms event at startup. Neither establishes a cause. Zero underruns remains the acceptance target.

## Dense Mix comparison

Use STUDIO_BENCH_LATENCY=dense with the same 600 second production workload. Measure base latency, observed output latency, missing spectra and interruption time. The operating system and browser may not honor the requested buffer. Keep measurement of interactive monitoring separate.

## Dense timeline diagnostic

Run the playback probe with STUDIO_BENCH_LATENCY set to balanced, low or playback. Compare observed baseLatency and outputLatency separately. Glitches include elapsed time, beat, cumulative count and mixer visibility at the next 200 ms poll. This does not prove a particular UI action caused a glitch.

## December 15 · OperatorOS measurements

Compared with e3e73f7, initial Studio JavaScript fell from 1,301.57 to 1,227.13 kB raw and 379.91 to 359.62 kB gzip. Landing JavaScript increased from 74.79 to 75.37 kB gzip with startup recovery. Shared CSS measured 159.80 kB raw against 160 kB. These are bundle measurements. Network and device timing will vary.

[Playback and export](STUDIO_STRESS.md) compare the clock, spectrum, underruns, mixer paint and memory separately. [Compact backup](PORTABLE_BACKUP.md) saved 87.3% with eight regions sharing one source.

A 112-bar, 145 BPM original project covered 185.38 seconds in 16 song windows. Master plus three tracks required 64 renders and 148.44 seconds on this host. The meter read −14.25 LUFS and −2.42 dBTP. No external requests or project changes were observed. Full track scans scale with the number of tracks.

## December 14, 2026 · Ninja Producer

The backup follow-up produced manifest `c22324a91eb694ba5269299dd1d265356bbd627b7d21a8fe73be9cd13c8f54e4`. Initial JS measured 379.91 kB gzip. The deferred Producer module measured 45.55 kB gzip. In the storage tests, eight matching regions now restore to one new local recording and one write. The duplicate retains its own recording after deletion of the original. Distinct bytes, MIME types, tracks and missing keys stay separate. The size review matched the actual UTF-8 export including sample and Chop Lab media. It rejected an eight-region backup that previously left only 32 bytes for all project details.

Initial candidate before the backup follow-up. Windows on OperatorOS, Chrome 158, production manifest `29af57f49f3bcca818b5a1ff345b9e7ffa155f0bf08a5cbf1b54f6b873e432a6`. Measurements used local servers under concurrent test load. These are automated observations. Human listening, device latency and hardware memory endurance are separate checks.

| Check | Measured result |
| --- | --- |
| Initial Studio JavaScript | 379.16 → 379.73 kB gzip compared with `c8c32e6`. Budget 380 kB. Shared CSS 159.80 kB raw. |
| Deferred code | Producer module 139.68 kB raw, 45.40 kB gzip. Styles 1.18 kB gzip. Worker 20.90 kB raw. No Producer resource during initial load. Worker requested on analysis. |
| Built vs development medians, three runs | Workspace ready 1,254 vs 1,400 ms. Enable through playback 524 vs 608 ms. Save 127 vs 148 ms. These timings vary with machine load. |
| Visual load | During comparable 2.6 s windows, Performance Mode reduced scope draws from 50 to 36 and points from 12,750 to 2,268. Basic particle draws fell from 41 to zero. Simulated hidden visibility stopped measured scope, meter and particle draws. |
| Save and restore | One project write, no recording writes during three unchanged autosave intervals after saving. A normal sample and recording matched their original hashes after reload and portable restore. |
| Generated project | “Midnight Run” contains 67 drum hits, 14 bass notes and 12 pad notes. Four bars at 145 BPM, plus a one-second tail, yielded 336,073 stereo frames at 44.1 kHz. No PCM sample reached full scale. Project backup, MIDI, WAV and reload passed without external requests. |
| Measured suggestions | Reopened the exported project, accepted a 2 dB low shelf cut and kick-triggered volume dips on the 808. The same passage measured 79.4% then 75.6% low-band energy, and −14.5 then −15.8 LUFS. Listen for preference. |
| Recording analysis | A 48 kHz four-second original fixture yielded 120 BPM, a 440.6 Hz median pitch, eight attacks, eight expected notes and eight regions. Undo, redo, local saving and reloading preserved all region boundaries and identical source hashes. |
| Browser and provider boundaries | Linux Playwright WebKit passed the two Producer workflows after an offline selection fix. The paired companion used simulated providers. Unsupported output, unpaired and reused links, missing consent and exhausted allowance were rejected. No live account charges or model downloads. |

Initial development runs during source changes timed out on Dojo Sessions and track management. A separate static WebKit failure was traced to an uncached drum editor request on acceptance. The regression now checks that no instrument editor is opened. See [release results](RELEASE_CHECKLIST.md) for completed gate counts.

A separate Chrome worker lifecycle probe canceled two jobs, closed one during analysis and completed two. Five workers started and five terminated with at most one active. The before and after exports matched apart from `project.updatedAt`. A control export without edits also changed that timestamp. No other project fields were excluded.

Five fresh browser profiles imported and re-exported five example projects. Note timing, pitches, velocities, clip positions, sections, volume lanes, low EQ and saturation matched after restore. An independent MIDI reader counted 93, 93, 123, 103 and 16 note-ons, matching the projects. The two 93-event projects are alternate mixes. A separate listening copy of the quiet piano example used Studio's optional peak normalization. All six WAVs decoded with no full-scale samples.

## December 13, 2026 · Metronome follow-up

Across nine alternating cold Chrome sessions per production build, median first mixer paint was 874 ms on `958f246` and 873 ms on `adb2397`. Median first contentful paint was 92 and 96 ms. Enable to playback signal took 474 and 469 ms. Both used 32 resources excluding HTML. The corrected release added 292 resource bytes (74 gzip bytes in initial JS and CSS) and no startup requests. The lazy side panel brought the cumulative difference to 3,919 gzip bytes. Only the open catalog requested the index. The corrected build repeated all 498 preview starts and offline renders, with median local preview scheduling of 29 ms and maximum 372 ms. A 601-second playback run passed 20 mixer and transport checks. The full Windows gate passed 265 unit and storage, 203 development browser and 10 built browser checks. The separately enabled 36-cycle profile, worklet, loopback two-profile test and real-predecessor upgrades passed.

The metronome correction brought the initial Studio bundle to 1,299.21 kB raw and 379.16 kB gzip, within the 380 kB gzip gate. Catalog and WAV bytes stayed identical. The earlier measurements below describe the recording integration before this small scheduler correction.

## December 13, 2026 · Sound Vault recordings

Windows, Chrome 158, pnpm 10.34.5, static production build, baseline `958f246`. The first Advanced load transferred 1,789,456 resource bytes excluding HTML, up 135 bytes over the same 32 requests. Studio initial JS measured 1,299,060 bytes rounded to the nearest 10 bytes and 379.09 kB gzip. Shared CSS stayed at 159.80 kB. The separate static content adds 218,888,593 bytes to hosting. Opening the catalog requests one 338,953-byte index. Searching all five collections, navigating pages and drawing waveforms fetched no WAVs.

- All 498 exact searches and preview starts succeeded in the built Chrome UI. The probe called the normal Preview button, observed the scheduled native buffer, checked duration, channels and loop state, and stopped it. Across the run, one index and 498 WAV requests left zero WAV entries in service worker caches. Local median time to observe a scheduled preview was 36 ms, maximum 466 ms. This measures local delivery and scheduling, excluding network distance and physical output latency.
- Independent full-length offline rendering of all 1,243.622 seconds matched decoded samples with no silence across any entire channel, nonfinite values or samples above full scale. 79 samples in 56 recordings reached full scale. The 23,904 stored waveform peaks matched original PCM within rounding.
- Spookscape, 20,250,668 bytes, passed offline local save and portable restore. Three runs with native conversion took 46–56 ms to export and 76–99 ms to parse in Chrome. The earlier single run took 1,120.5 and 148.2 ms. Timings vary with load and browser support. Large JSON parsing remains synchronous.
- Under concurrent testing the built and development medians across three runs were 1,287 and 2,210 ms to the mixer, 885 and 1,012 ms to playback signal, and 286 and 274 ms to save. No save-speed improvement is claimed. Performance Mode reduced monitored scope draws from 52 to 34, points from 13,260 to 2,142 and Basic particles from 41 to zero. Simulated hidden visibility stopped measured meter and scope work.

## December 12, 2026 · Windows, sandboxed Chrome 158

Independent heap snapshots at cycles 4 and 36 showed 14 then 110 native stereo panners before cleanup and two at both checkpoints afterward. JavaScript closures rose from 39,484 to 67,310 before and from 35,539 to 35,575 afterward. The first build exceeded the 380 kB startup budget by 0.11 kB. MIDI parsing now loads with file import. The Vault browser test reimports a downloaded MIDI file and verifies its first note.

A manual project save followed by three real 15-second ticks produced one committed project write and zero blob writes. Seven save regressions and five existing persistence cases passed. The 36-cycle project replacement run exercised 144 kit changes and 144 instrument changes. Each loaded fixture retained four scheduled events across switches and zero after teardown. All 108 observed constant-to-panner connections were detached. Counters for old monitor IDs and disposed voices returned to zero. This establishes bounds for the measured resources only. Physical audio latency, longer sessions and other drivers need separate measurement.

## Sound Vault and cloud workloads

Vault previews use the existing master bus and stop when dismissed, replaced or cancelled by Panic. Waveform summaries for the built-in recipes are bounded to 48 columns. The catalog and cloud editors load from their workspace entry points. The Windows production build measured 379.93 kB gzip initial Studio JavaScript and 159.80 kB raw shared CSS, within the existing 380 kB and 160 kB budgets.

Cloud sync sends section changes and checks media hashes after a local save. A parameter edit carries zero recording bytes when the recording is already present. The API caps concurrent raw uploads and revision bodies. The browser communicates audio bytes when uploading or saving a shared copy and polls activity only while a workspace panel is open and visible. Collect p95 revision latency, peak renderer memory for large media, and sustained polling costs on authorized staging before setting capacity claims.

## Dojo Sessions and Mix Chamber follow-up

The Windows production build measured 379.41 kB gzip initial Studio JavaScript and 159.76 kB raw shared CSS. Both pass the existing bundle budgets. Dojo review code loads when the workspace opens. Bus analysers are shared by active readers and use the existing visual ticker.

The mixer fixture routes an original WAV test tone into a group and a quieter, right-panned auxiliary return. Chromium and Firefox observed the expected level difference and channel isolation, and both meters returned to silence after muting the group. The mixer tests also verify independent focus, stacking, editing, and closure of simultaneous desktop effect windows. [Firefox mixer checks](C:/Dev/_codex-verification/studio-dojo-sessions/mixer-firefox.log)

## Desktop, tablet and phone workspaces

On Windows with Node 24.23.0 and pnpm 10.34.5, the initial Studio JavaScript changed from 378.29 kB to 379.07 kB gzip. Shared initial CSS changed from 159.78 kB to 159.65 kB raw. Both remain within the existing release budgets. The command palette and full mixer load when opened. Basic's animated backdrop CSS loads with that surface.

Chromium desktop at 1440 × 900 verified both pointer and keyboard resizing, inspector docking, layout recall after reload, command search, and the floating insert workflow. The 1000 × 720 tablet viewport verified touch drawers, 44 px playback actions, timeline headroom, and reaching Export. Touch-enabled phone checks at 390 × 844 and 320 × 568 verified actual beat and effects controls, recording arm feedback, and the full fader range with zero horizontal overflow in the transport.

These browser checks measure layout and functional reachability. Device audio latency, physical touch, iPhone Safari, and screen-reader verification require their own device runs.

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

## Mixing and production measurements

The vocal worker processed an original 30-second stereo fixture at 48 kHz in 414–613 ms across three Windows Node 24 runs. Whole-process peak RSS was 127.18 MiB. These measurements exclude browser decoding and encoding, and the memory figure includes the process baseline. A synthetic 60-second stereo 44.1 kHz mastering analysis took 567 ms with roughly 0.74 MiB of process RSS increase around the scan. Browser memory and live CPU budgets require separate measurement.

The mastering meter measured a generated 1 kHz diagnostic tone within 0.035 LU of its expected level at 44.1 and 48 kHz. A Chromium test decoded the actual target WAV and measured −18.0 dBTP when peak headroom prevented the requested −6 LUFS. See the true-peak follow-up below for the current interpolation results.

The amp fixture measured third-harmonic amplitudes of 0.31%, 10.33% and 30.59% of the fundamental for Clean, Crunch and High Gain. It also checked bass emphasis, automated gain, tone cutoff, stereo separation and silence after disposal. Hardware input, aliasing under sustained high-frequency drive and musician listening tests remain open. [Firefox mixer and amp PCM](C:/Dev/_codex-verification/studio-integrated-firefox/mixer-amp-pcm-evidence.json)

The Firefox mono pre-fader fixture measured a left-only peak of 0.05086 before the track width matrix received explicit stereo input. With the input upmix specified, both WAV channels measured 0.05086, the pre-fader signal reached both live channels, and the polarity/trim comparison had a maximum sample error of 2.1 × 10⁻⁸. Chromium and Firefox decoded the dry and processed 24-bit stem archives at 48 kHz and matched the selected 96,000-frame range. [Firefox upmix comparison](C:/Dev/_codex-verification/studio-integrated-firefox/diagnostic-pcm-evidence.json) · [Firefox stem test](C:/Dev/_codex-verification/studio-integrated-firefox/dry-stems-results.json)

The previous Trap Starter demo's 44.1 kHz raw float mix peaked at +0.25 dBFS, with more than 547,000 samples above full scale in each channel over 57.857 seconds. Studio estimated +6.4 to +6.5 dBTP and an independent four-times resample measured +5.81 dB. The same scope exported at the General streaming target remeasured at −14.0 LUFS and −8.9 dBTP, with all decoded samples below full scale. [Decoded whole-song baseline](C:/Dev/_codex-verification/studio-mixing-built-smoke/whole-song-measured-validation.json)

## Trap Starter and true-peak validation

The updated demo uses the Clean preset and faders of 0.48 for drums, 0.45 for bass, 0.34 for keys and 0.31 for lead. The complete 57.857-second stereo float WAV, including its three-second tail, was decoded at all four export rates with normalization off. These are the loudest sample measurements across the two channels. [Chromium and Firefox regression](C:/Dev/_codex-verification/trap-starter-headroom/revised-browsers.json)

| WAV rate | Chromium peak (dBFS) | Firefox peak (dBFS) |
| --- | ---: | ---: |
| 44.1 kHz | −2.46 | −6.32 |
| 48 kHz | −2.24 | −6.74 |
| 88.2 kHz | −3.61 | −6.46 |
| 96 kHz | −4.19 | −6.19 |

The independent 4× decoder measured −2.51 dB in Chromium and −6.32 dB in Firefox for the 44.1 kHz export. Live master sample observations through the intro and entry of the 808 peaked at −15.98 dBFS in Chromium and −16.67 dBFS in Firefox. These tests allow for the modeled drum noise and differences in browser DSP. Listening acceptance remains open.

The 8× estimator passed 36 locally generated EBU Tech 3341-style cases 15–23, using the published +0.2/−0.4 dB tolerance at 44.1, 48, 88.2 and 96 kHz. Across 432 band-limited bursts with content through 0.45 times the sample rate, error ranged from −0.032 to +0.001 dB. Across the 784-case stress sweep through 0.499 times the sample rate, error ranged from −0.376 to +0.111 dB. A separate burst with content through 0.497 times the sample rate measured −0.372 dBTP against an analytic 0 dBTP peak. The original meter measured −0.971 dBTP. The two source-boundary fixtures measured +0.159 dBTP against +0.160 dBTP. Full EBU Mode conformance remains open. [EBU Tech 3341](https://tech.ebu.ch/docs/tech/tech3341.pdf#page=9) · [Generated test case results](C:/Dev/_codex-verification/studio-trap-mastering/fixtures/final-8x.jsonl) · [Reference comparisons](C:/Dev/_codex-verification/studio-trap-mastering/meter/matched-reference.json)

On the same archived, overloaded Trap Starter WAV, the original estimator read +6.469 dBTP and the updated estimator read +7.414 dBTP. An independent high-resolution sinc reconstruction at the peak measured +7.458 dBTP. [Archived waveform comparison](C:/Dev/_codex-verification/studio-trap-mastering/meter/old-trap-peak-probe.json)

Analyzing 60 seconds of stereo 48 kHz PCM in Windows Node 24.23.0 took a median 1.42 seconds across three runs, versus 0.71 seconds for the original meter. The new interpolator uses about 1.7 KiB of filter history per channel and allocates no full-length oversampled buffer. The timing covers the complete analyzer and excludes browser decoding, transfer and rendering. [Timing comparison](C:/Dev/_codex-verification/studio-trap-mastering/meter/matched-bench.json)

The locally served built Studio analyzed the revised demo at −18.0 LUFS and −1.9 dBTP and decoded an audible 96 kHz float WAV from the same demo. The application, exporter and mastering worker assets matched the build manifest. [Built Studio smoke](C:/Dev/_codex-verification/studio-trap-headroom/built-trap-verified.json)

A separate whole-song 44.1 kHz float WAV download from that build measured −2.0225 dBFS sample peak and −2.0225 dBTP in the updated meter. On the same bytes, independent 64× sinc reconstruction around the detected peaks measured −2.0075 dBTP. The WAV reopened in the built Studio and measured −18.0 LUFS on the display. [Raw export receipt](C:/Dev/_codex-verification/studio-trap-mastering/meter/trap-candidate-raw-export.json) · [Independent reconstruction](C:/Dev/_codex-verification/studio-trap-mastering/meter/trap-candidate-raw-probe.json)

## Custom mixer signal checks

The Chrome fixture plays original 240 Hz, 480 Hz, and 720 Hz sources through nested groups, an independent auxiliary return, and a direct master path. The same project renders to WAV with the matching topology. Compare stereo and cross-tone amplitude ratios because the live probe measures the input to the master and the WAV includes master processing.

| Measurement | Live | WAV |
| --- | ---: | ---: |
| 240 Hz left/right, independent aux vs nested groups | 0.5000 | 0.5000 |
| Right-channel 480 Hz / 240 Hz, parent vs child attenuation | 2.0000 | 1.9932 |

Muting the inner group left the independent 240 Hz aux signal at 0.019913 on the left, while its right-channel component fell below 0.000003 in the WAV. The fixture verifies individual source, subgroup, parent-group and auxiliary stems and excludes the reference source from mixdown. This verifies signal routing on the test host. [Audio engine](AUDIO_ENGINE.md#custom-mixer-routing)

### Bus inserts, solo and automation

An original PCM fixture passes 120 Hz and 1,440 Hz tones through a high-pass filter, a compressor, and two chained aux returns. Soloing the last return removes the separate 760 Hz bypass tone in live playback, WAV, and decoded MP3. The fixture compares ratios because the live probe samples upstream of the master and the exports include master processing.

| Ratio | Live | WAV | MP3 |
| --- | ---: | ---: | ---: |
| 120 Hz / 1,440 Hz after inserts | 0.02854 | 0.02922 | 0.02913 |
| Late / early 1,440 Hz amplitude after volume step | 2.33372 | 2.33390 | 2.33586 |

A second live fixture measured right-channel gain at 0.671 before the loop wrapped and left-channel gain at 0.305 after it wrapped. Paused left gain held at 0.461 and 0.457 across two windows. The tests also cover resumed ramps, seeking during playback, offline range position and isolated aux stems. They qualify signal routing and automation timing in Chromium on the test host. [Bus processing](AUDIO_ENGINE.md#custom-mixer-routing)

### Mixer transitions, delay and range state

In the Windows Chromium sustained-input fixture, the largest adjacent-sample jump across all edits was 0.001039 of full scale during 30 rapid edits. Route reversal peaked at 0.000446 and insert bypass at 0.000991. After cleanup the mixer held one dry route and zero retiring buses. The run covers route changes, track and bus sends, solo, insert order and bypass, and bus removal. It measures sample discontinuities with that fixture.

| Native compressor sample rate | 44.1 kHz | 48 kHz | 96 kHz | 192 kHz |
| --- | ---: | ---: | ---: | ---: |
| Measured delay in frames | 264 | 288 | 576 | 1023 |

Sandboxed Chromium and a separate Firefox 154 native offline probe agreed at all four rates. The Chromium live routing fixture aligned both channel onsets at frame 576 at 48 kHz, including the fixed wet return. WAV output reproduced the bypassed onset within one sample and preserved the frame count. [Web Audio compressor processing](https://www.w3.org/TR/webaudio/#dynamicscompressornode-processing)

The first four-second WAV and bus stem each contained 176,400 frames and matched the full WAV crop sample for sample. The pre-range insert tail peaked at 0.25046 of full scale. A held note crossing a ten-second crop also matched the full WAV sample for sample with 9.00154 seconds of source history. A fixture requiring more than 30 seconds of history emitted the bounded-history warning. The MP3 decoder reported 4.049 seconds for the four-second request, including codec padding.

## Renderer memory and mobile emulation

The dense-range benchmark ran in sandboxed Chrome 158.0.8127.108 on Windows 11 and the same Intel Core i7-8700 system used for the prior benchmark. The mobile profile emulated a Pixel 7 at 412 × 839 CSS pixels with touch, DPR 2.625, and 4× CPU throttling through Chrome DevTools. The device check found no attached Android device or configured Android virtual device.

Each column shows the median of three runs for the two-beat WAV range after 65,536 shuffled notes with eight hits each and sequenced releases.

| Measurement | Desktop `7a28130` | Desktop candidate | Mobile emulation `7a28130` | Mobile emulation candidate |
| --- | ---: | ---: | ---: | ---: |
| WAV export elapsed | 1.231 s | 0.803 s | 18.806 s | 4.724 s |
| Time awaiting planning yields | 321.9 ms | 13.6 ms | 10.798 s | 0.220 s |
| Longest planning slice | 8.9 ms | 8.6 ms | 29.2 ms | 14.0 ms |
| Peak renderer working set | 218.02 MiB | 217.11 MiB | 219.86 MiB | 220.73 MiB |
| Peak renderer private commit | 204.27 MiB | 203.57 MiB | 208.61 MiB | 207.48 MiB |

The ordered 16,384-note workload took 0.376 s before and 0.372 s after on desktop, and 2.654 s before and 1.086 s after in mobile emulation. Its resident renderer peak ranged from 177.64 to 181.33 MiB across the four median measurements. Both workloads produced byte-identical WAVs across revision, profile and custom or loop range. The pre-note PCM was silent and the native source counts were four for ordered history and eight for shuffled history.

The benchmark matches a trace mark generated by the test page to its renderer PID. Windows samples that process's working set and private commit from just before export starts until it returns a WAV. Hashing and silence validation run afterward. The working set includes resident JavaScript, native allocations and shared pages in the renderer. Private commit measures committed private memory. The process lifetime high-water mark covers warmup and earlier runs too, so the table uses the sampled export-window peaks. The highest lifetime working-set reading after the candidate's dense runs was 219.28 MiB on desktop and 222.39 MiB under mobile emulation. The largest inter-sample gap was 126 ms in mobile baseline runs and 41 ms in mobile candidate runs. The isolated fixture has no Studio UI, and the emulation uses the host's actual memory and CPU architecture.

Use `STUDIO_RANGE_BENCH_RENDERER_MEMORY=1` on Windows for the OS measurements. Set `STUDIO_RANGE_BENCH_PROFILE=mobile` for the emulated profile, or use the default desktop profile. Run `pnpm --filter @workspace/studio exec node scripts/dense-range-export-benchmark.mjs` with the same three benchmark files in both checkouts. The JSON output includes the samples, kernel high-water mark and WAV SHA-256. [Benchmark source](../artifacts/studio/scripts/dense-range-export-benchmark.mjs)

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
