# Performance Audit — Shotgun Ninjas Virtual Studio

[Direct timing audit](../../docs/DIRECT_SYNTHESIS.md) · A shared partial library block changes attack offsets. One browser callback can consume multiple quanta before the worker replies. Count late events, missing packets and worker time independently from device underruns. Under CPU saturation a Firefox sfizz probe counted 256 missing frames despite identical captured PCM. Allow 20 ms for devices without a usable latency report. Desktop Safari also missed 1,024 frames with a running clock and a 1 ms maximum worker call. Reserve a larger margin for its port handoff. The Firefox opt-in legacy drum probe separately exposed an invalid connection from a wrapped Tone player to a native output.

The wrapped context could leave a Sound Library channel inactive even with native drum sources scheduled. Separately, Firefox profiling showed repeated accessibility snapshots during startup in the dense demo test. See the [isolated measurements](../../docs/PERFORMANCE_BENCHMARKS.md#preview-and-dense-demo--rc26).

[rc.26 costs](../../docs/INSTRUMENT_MODULES.md#timing-and-limits) include module memory and transient input in addition to the saved bank. Stereo 24-bit WAVs would exceed the encoded limit for the full Reference pack. The 16-bit path measured 47,181,324 bytes for its 80 output files.

## Recorded keyboards · capacity review

The follow-up [YAML resource consumption advisory](../../docs/SECURITY.md#keyboard-release-follow-up--api-tooling) applies to local OpenAPI generation. The production dependency audit was clean before and after the update.

Upsampling a complete Reference bank to 96 kHz before scheduling would require approximately 180 MiB of decoded PCM, above the 96 MiB per-bank cap. An interrupted transfer also counted already retained bytes against remaining quota. See [the capacity and ownership review](../../docs/KEYBOARD_FIDELITY.md).

[Compatibility audio · rc.25](../../docs/AUDIO_ENGINE.md#buffer-requests-on-the-compatibility-path--rc25). A shortcut returned before reading the latency preference. The fallback then created an interactive context. Measuring only the master output confirmed the combined load still ran slowly without the side probes on silent connections.

[The Firefox probe](../../docs/AUDIO_ENGINE.md#firefox-clip-playback--rc25) found a signal at the native track filter and silence at the destination. Attaching the existing silent source to the wrapped filter restored output without a second start.

[rc.25 fade diagnosis](../../docs/MIXER_ROUTE_REVERSAL.md#interrupted-fades--rc25) found that cancelling a future endpoint erased earlier samples of its ramp. Both channels could sum to unity during this fault. Repeating an edit at the same time also cancelled a shortened endpoint.

**Tab identity during updates.** The archive check inferred behavior from the existence of an archive. An rc.17 tab uses the last shared save. An rc.23 tab can reopen its own clean project without changing that pointer. The existing demo title made an intended reopen indistinguishable from an empty launch.

**Large-block edit timing.** Two separate issues affected the Dense Mix trial. Its cabinet input ended 60 ms before the next available edit, after the 55 ms deadline. Moving the input exposed a second failure. During real graph changes the audio clock advanced 16–32 ms while the original fade lead was at most 12 ms. The [failure log and controls](../../docs/MIXER_ROUTE_REVERSAL.md#dense-mix-route-timing--rc24) separate scheduling misses and signal errors.

## rc.24 · unseen channels

The earlier mixer deferred presets and faders beyond the viewport while still creating every instrument icon, armed indicator, name and source label. Each strip subscribed independently to UI mode. The [new check](tests/mixer-wide-project.spec.ts) found 15 elements on the last unvisited channel before the change. A short empty target could scroll out of view vertically and then miss lateral entry. The full-screen test pans at the bottom of the console without focusing the target first.

[Two different failures](../../docs/MIXER_ROUTE_REVERSAL.md#render-block-boundaries) occurred during live edits. A clock reading repeated while numbered samples advanced. In another trial the samples arrived continuously but the gain fell before the new delay was ready. Measuring the sequence and the level separately distinguishes the two.

The [Tactical 808 check](../../docs/TUNED_808.md) opened a fresh editor and looked for the transport while onboarding could hide it from the accessibility tree. The timeout occurred before the offline render started. It provides no evidence about synthesis latency.

The [rc.23 compensation test](../../docs/MIXER_ROUTE_REVERSAL.md) exposed a 14 ms difference between fade end times. The old gate closed at 22 ms while the incoming gate began opening at 24 ms. Adjacent steps stayed small even through silence. Check extrema across the entire edit.

The [Firefox popup timeout](../../docs/SAFARI_TOUCH.md#verification-scope) occurred at the viewport change before the test compared the reopened record. No inference about a saved project can be drawn from that timeout.

The first [iOS 26.5 run on rc.22](../../docs/SAFARI_TOUCH.md#establish-simulator-readiness) stalled before sending the Studio tap. The independent field retained its initial text. Its old trace recorded only input events, so it could not establish whether the field received any keys.

An insert can fade out smoothly and still lose its history. The [decay trial](../../docs/MIXER_ROUTE_REVERSAL.md#filter-decay-through-both-directions) isolates this case by stopping the source before both edits and measuring a separate reference on the same clock.

The [processed-return limit](../../docs/MIXER_ROUTE_REVERSAL.md) came from considering only the source for replacement. An active filter or scheduled lane prevented replacement even when the destination had no processing state to preserve.

[Safari recovery](../../docs/SAFARI_TOUCH.md) previously waited for a matching track before recording any tab B grid. A missing or different track could therefore leave nothing to compare. The new diagnostic records storage and selected track before the UI assertion.

The [rc.21 mixer investigation](../../docs/MIXER_ROUTE_REVERSAL.md) separates a delayed reverse connection from abrupt steps during rapid edits. An audio gate at zero gain still connects its endpoints. A busy main thread can postpone the callback that breaks that connection.

[rc.20 investigation](../../docs/PROJECT_OPEN.md) found that a full editor restart discarded explicit intent and consulted a preference plus the last ID from any tab. A successful save and a visible list row alone did not prove a successful open.

The update prompt uses a separate reload after worker activation. Clean tabs returned early and edited tabs saved successfully, but both restarted without a selection. The [transfer tests](../../docs/PACK_TRANSFER.md) also assumed a wide display implied zero touch points.

The worker previously treated a resolved cache write as evidence of a retained file. It checked only the URLs reported by resource timing and could confirm readiness without a cached navigation document. See the [reproduction](../../docs/PROJECT_OPEN.md).

[rc.19 qualification](../../docs/QUALIFICATION.md) found the deployment verifier checked the Vault index without fetching its full recording set. Publication checks now cover those bytes and the three other legacy recording folders.

The gallery and bank-index checks observe media requests during ordinary browsing, playback and switching. A 320-pixel screen uses compact controls. See [responsive evidence](../../docs/INSTRUMENT_DISCOVERY.md).

The [Palm Room browser check](tests/hand.spec.ts) observes no hand-bank media while browsing. It checks 48 downloads, a warm verification, offline insertion and WAV after pack removal. Native device memory remains open.

**[Stereo export ceiling · rc.16](../../docs/TRUE_PEAK.md)** — Sample values alone can miss a larger reconstructed peak. Gain changes can create new peaks. Mixing two independent level targets would let normalization undo the limiter.

**[Winds, installation and pitch editing · rc.15](../../docs/WIND_INSTRUMENTS.md)** — Serial requests multiplied network delay across samples. A pre-response failure interrupted an initial violin install. A partial master object could leave the mixer reading missing numerical values. Recovered settings preserve valid fields.

**[Cabinet responses and vocal cleanup · rc.14](../../docs/CABINET.md)** — A fractional tail could add one frame. A fixed default zoom left over 400 pixels unused on the 1480-wide demo. The meter and fader could wrap onto different transport rows.

**[Bowed strings · rc.13](../../docs/BOWED_INSTRUMENTS.md)** — An overlapping source catalog could overcount performances. Source and delivery hashes were compared independently. The four browser cases check all three live attack choices against the restored maps.

**[Glide, rhythm and lossless mixdown · rc.12](../../docs/BASS_AND_EXPORT.md)** — Separate oscillator implementations diverged on connected notes. Full-file PCM duplication would grow with FLAC duration. The mobile export dialog exceeded the viewport by 31 pixels.

**[Recording and reversible editing · rc.11](../../docs/PCM_RECORDING.md)** — Browser encoding cannot guarantee an exact scheduled beat boundary. Tying the PCM gate to the same absolute transport edge bounds the selected interval.

**[Recorded bass and guitar · rc.10](../../docs/FRETTED_INSTRUMENTS.md)** — Bass source mappings use a written octave above sounding pitch. Verify the measured pitch before treating a mapping as concert pitch. The four derived collections retain source hashes.

**[Ninja Audio Engine 2.0 · rc.9](../../docs/ENGINE_2.md)** — The optional worklet processed an entire block’s events before its first sample and treated zero as missing. The legacy drum wrapper also downloaded a second copy.

**[Reference sessions · rc.8](../../docs/REFERENCE_SESSIONS.md)** — Isolated 128-track runs at 48 kHz passed the measured signal and clock gates on this host. Combined mixer interaction still needs latency work.

**[Recorded mixes · rc.7](../../docs/INSTRUMENT_MIXES.md)** — Verify intersection-based readout suspension. The two instrument mixes use existing mixer branches and their disposal routines.

**[Forge Room · rc.6](../../docs/FORGE_ROOM.md)** — The mapped notes share one sampler. The pad UI loads separately and has no animation timer. The project owns an additional WAV copy of each hit.

**[Time stretch and local song forms · rc.5](../../docs/STRETCH_AND_FORM.md)** — The decoded source can exceed the region size. Check input, copied region, float output and encoded take separately. Native browser decode cannot be interrupted once submitted.

**[4.6 rc.4](../../docs/CLIP_AND_SIDECHAIN.md)** — MIDI-triggered ducking could not follow recorded audio. A clip-level envelope must survive range playback and split edits without copying the original media.

**[4.6 rc.3](../../docs/LOCAL_VERSIONS.md)** — The previous in-tab FIFO allowed independent tabs to commit stale projects. A shared draft slot could replace unrelated work. Silent autosave errors hid storage failures.

**[4.6 rc.2](../../docs/SHOGUN_GRAND.md)** — Waveform decoding could open a separate context. The inspector could crowd the MOD tab. Check browser audio context count before imports and at startup, then verify the drawer on touch.

At 10feaf7 the four-bar demo underfills wide timelines. A small phone exposes only part of the keys above the dock. MOD was visible at 1480 × 940. The tablet drawer lacks the desktop modulation switch.

## Long mixes on OperatorOS

A master FFT can keep showing all 128 tones while the audio clock falls behind. With 128 compressors plus eight synth layers on 45916c1, all 599 observations passed the spectral check, yet only 738 of about 960 synth attacks occurred in two minutes. Chrome reported 63 underruns totaling 5.04 seconds and 0.7682 clock advance per wall second. A 384-frame experiment still missed the clock tolerance. The callback budget needs independent timing and retrigger probes. A bypassed ratio-one compressor still stayed in the graph. Each mounted channel also allocated an observer.

A contiguous one-hour stereo master at 44.1 kHz needs 1,270,080,000 bytes of float PCM alone. The prior 20-minute and 512 MiB guards excluded that export. Input assets and the final file remain real costs even with sectional rendering.

## Production audio clock · December 17

The 9868526 constructor trace shows one running context in audio-vendor before App installed its native context. Both were present before suspension. The engine only reported its own clock. The trace cannot attribute earlier hardware underruns to the extra clock.

## Failure before the Offline mark

With the first worker check held, the network cut removed access to the main Studio bundle. WebKit retried CSS after reconnection but reused failed JavaScript preloads. The original reload-only button did not restore the saved song within 30 seconds. The older in-editor recovery was unreachable at this earlier failure.

## December 17 · dense mix and audio recovery

A hidden strip stopped polling while the shared audio graph retained its stereo splitter and both analysers until voice disposal. Scrolling a large console could leave taps attached for every visited strip. This does not establish the cause of earlier hardware interruptions. The published baseline itself passed a fresh isolated trial.

The phone and Advanced transport buttons could reject an unlock promise without a recovery message. A session interrupted during playback could continue displaying Pause with the enable gesture hidden. A controlled interruption and rejection now have regression coverage.

## First-visit offline recovery

Forced WebKit eviction on 79ebff6 exposed a second failure. The startup file could be back in Cache Storage while WebKit continued to reuse a failed import in both tabs. An explicit read through the worker returned the file and a fresh tab restored the saved song.

WebKit 26.4 on Linux with phone touch input reproduced a missing JavaScript file when a first-time visitor saved and immediately disconnected. The service worker already controlled the page. The editor cache was still filling. Reloading that tab after reconnection reproduced the import error. A new tab restored the song.

## Onboarding label selection

A held simulator tap can enter iOS text selection on a nested button label before the click. This is a separate issue from a completely missing input event on the runner.

## Output deadlines

Reducing source churn preserved spectral coverage but did not eliminate output interruptions on a busy host. Test a larger buffer separately from live-key latency. The system can still miss deadlines when heavily loaded.

## Offline first import

An offline 104-source compact backup restored via the storage API but failed in the browser when first opening the import confirmation. Reproduced a dynamic import failure for ImportSummaryDialog.

## Stress limitations

In the first 600-second concurrent test on this branch 2,998 of 3,000 spectra were complete. Eight underruns totaled 78.7 ms. Several events occurred with the mixer closed. The correlation log does not isolate a UI cause. Hardware certification remains open.

## Dense session and touch audit

The native context ignored all three saved latency settings. Each audio region instantiated an additional player graph despite existing downstream gain and mixing. Meter reads allocated per track. Automation could allocate a delay on a render boundary. Mobile WebDriver reported a successful element click without a trusted event in the previous run. Track the hit target and require a trusted response before claiming a pass.

### Static fallback on direct Studio visits

The static host serves the landing HTML for editor navigation. With only the landing preview removed from a disposable browser cache, the service worker returned 504 for the picture and 200 for the offline editor. Warm visits could conceal this request.

## December 15 · Startup and sustained playback

The first Studio load could finish before the service worker took control. The entry shell alone could not restore the editor offline. The shared route included Advanced browser, timeline and inspector code even in Basic. The audio graph allocated dry feedback paths, idle sends and redundant control nodes. Opening the mixer mounted controls for every strip. Offline rendering scheduled an entire long score at once. The [stress report](../../docs/STUDIO_STRESS.md) separates page timing, audio time, underruns and file measurements.

## December 14, 2026 · Production assistance

- **Startup and responsiveness** — the Producer panel, analysis and provider code must stay out of startup. Compare request logs before opening, during composition and after measurement. Render audible channels one at a time and release the worker on completion or cancellation. Offline rendering time still scales with active tracks.
- **Audio fidelity** — static offline faders obscured automation and fresh drum noise could exaggerate differences between previews. Verify a custom range with automation, sends, muted tracks and repeatable hits. Some modulation and curves remain outside the native export path.
- **Recovery** — the original split check could leave just 32 bytes for over 1 KiB of project details. Review the full v2 backup size, including UTF-8 metadata. Scope shared recordings to one track and one new project. Require identical source keys, media bytes and MIME types. Portable files still repeat each region's audio for compatibility.
- **Offline stability** — the first WebKit run failed when acceptance changed the selected instrument and fetched a missing module while offline. Preserve the original selection on acceptance and check for instrument editor requests through undo and redo. A first visit still needs the app modules to be available.
- **Privacy** — local workflows must work without provider discovery. External processing is optional and text-only. Test one-time grants, missing credentials, caps, failed requests, unexpected responses and preservation of private local recordings.

## December 13, 2026 · Metronome collision

During the clean browser replay, rapid project replacement produced Tone's equal-start assertion from the fallback metronome. The dev error overlay intercepted the next Play click. Two consecutive unaccented callbacks with an identical timestamp reproduced the exception using real MembraneSynth voices. The preceding mastering timeout passed three isolated reruns and the clean replay. Its cause remains unconfirmed.

## December 13, 2026 · On-demand audio

The existing catalog searched local recipes and rendered one waveform at selection. Applying that approach to 218,016,153 bytes of external recordings would require audio before the user requests it. Rendering all results would also expand a 19-row list to 517 entries. The project backup path converted every byte to a JavaScript function argument in small blocks and built a second binary string. The largest new recording exposed a delay of over one second in that path.

Transfers, decode and playback have different lifetimes. Web Audio can finish decoding after Stop or project replacement. Guard both sides of the asynchronous work, serialize recorded previews, and keep only bounded recent WAVs. The existing service worker already excludes arbitrary same-origin GETs outside its shell, hashed asset and factory paths.

## December 12, 2026 · Project lifetime

Save completion and autosave used different revision bookkeeping. A pending preview could start a modeled voice after the project changed. Unloaded IDs and old plug-in setters survived replacement. The heap comparison across cycles 4–36 identified 26,208 additional per-track closures. Tone 15 also retained disposed effect inputs through a shared constant. Keep the targeted disconnection covered when upgrading Tone. The tall piano inspector at 1480 × 940 passed pointer and keyboard input without layout changes.

The catalog follow-up found limited Trap Starter peak margin across renders that contain synthesized drum noise. The raw render stayed below full scale, while the oversampled value crossed the stricter test ceiling. The demo master fader is the shared live and offline gain control for this correction.

## Dojo review and mixer resource audit

The review reader bounds header size, comment count, and project payload before decoding. Its separate IndexedDB writes leave the live project store available and preserve independent comments from simultaneous tabs. Bus metering avoids duplicating taps when two readers observe the same output. Offscreen strips release their reader, and window position updates write directly to the editor surface.

## Studio workspace audit

The QWERTY handler consumed Ctrl/⌘+K while a piano or bass was selected, and key-up could release a matching MIDI note. The new shortcut needs distinct QWERTY key ownership. The existing fixed transport fit its complete controls on a wide viewport but did not wrap for tablet widths. The redesigned shell checks focused action reachability, document width, timeline space, and layout recall in Chromium at 1440 × 900 and 1000 × 720. Phone task coverage uses touch input at 390 × 844 and 320 × 568.

An early candidate exceeded both initial JavaScript and shared CSS budgets. The existing decorative backdrop implementation and its styles now load with Basic. The main editing surface retains the current project's transport and active signal meters while opening only the requested inspector, dialog, track editor, or console.

## Trap Starter mix headroom and true-peak checks

The live mixer and offline export both use the demo's authored faders and master settings. The raw export check decodes the delivered WAV, checks for finite samples and measures the loudest sample and intersample peak. Reference signals isolate estimation error from the demo's varying modeled drum noise.

## Mixing and production

Track stereo analyser nodes are created on first observation and disposed with the voice. Rendered mastering analysis transfers bounded PCM chunks to a worker. Vocal pitch processing runs off the UI thread and retains the original take. The local decoder transfers the Blob's array buffer to Web Audio, saving one encoded-size copy. WAV encoding writes bounded Blob chunks. Higher sample rates still increase the native renderer's PCM allocation, which is checked before rendering.

## Previous-release static assets

Replit's deployment build verifies the preceding release's asset hashes and copies missing fingerprinted scripts and styles into the new static directory. The current manifest is written before copying. Subsequent deploys therefore carry one preceding generation while Studio keeps loading panels on demand.

The final artifact build owns retention. A separate retained manifest preserves the previous distinct build during a same-build republication. The recovery build compares pinned PR #10 output against the original file lengths and hashes before copying it.

## Firefox audio startup

Tone initializes the spatial listener as soon as Studio requests the output graph and uses cancel/hold for parameter ramps. Firefox uses Tone's compatibility context for both. Native transient sources bypass its graph bookkeeping, so a zero-valued Tone source keeps the wrapped master connected without adding to the output signal.

## Service worker upgrades

Shell installation drains each required response into Cache Storage before starting the next fetch. Activation retains only requested, fingerprinted JavaScript and CSS from the preceding runtime cache. Studio checks for worker updates when it becomes visible and limits these explicit checks to once per minute per tab.

## Mixer reliability

The live router coalesces edits within the same audio frame and fades affected edges. It retires graph cycles before adding conflicting edges. The delay planner visits the projected routing graph in dependency order. Range warm-up retains a bounded PCM window and keeps the previous export path for projects without reachable bus inserts.

## Bus processing

Bus inserts, fader and pan run on native Web Audio nodes. Breakpoint schedules use the existing transport clock. The editor commits values through the project store and does not drive an audio-rate update loop. The routing graph rejects feedback across dry and send edges and retires changed edges before attaching their replacements.

## Custom mixer routing

Live and offline reuse the same normalized topology. The live router retires changed edges before connecting replacements, so individually valid graphs cannot create a temporary cycle during an edit. Voice replacement disconnects its own edges. Project replacement releases the custom graph.

## Multitrack arrangement and input

The arrangement window, live player and offline renderer now interpret the same source order for reversed clips. Shared live sources keep a reference count, and disposed players reject a late decode. Waveform canvases choose a level from a bounded peak cache. Recording metering samples the capture stream on the existing visual ticker.

## Renderer memory and mobile emulation

The dense fixture spent 10.798 s of its 18.806 s median mobile-emulation export waiting on timer yields. Silent sampler history also allocated empty voice and region arrays and evaluated deterministic random draws whose result could not change the note. Whole-renderer working-set peaks clustered near 220 MiB across the desktop and mobile-emulation variants. [Measured comparison](../../docs/PERFORMANCE_BENCHMARKS.md#renderer-memory-and-mobile-emulation)

## Dense-history range exports

The export planner retained every historical attack and release until it could sort one expanded list. One dense fixture created over a million records and spent about 704 ms in the synchronous sort. Fixed-count timer yields added thousands of timer waits while replaying history. [Measured baseline](../../docs/PERFORMANCE_BENCHMARKS.md#dense-history-range-exports)

## Range-export round-robin state

The offline sampler restored prior keyswitches while earlier eligible hits and releases were excluded from its sequence counters. Range mixdown now replays the relevant history for one track at a time, with cancellation checks during event collection and dispatch. The event collection is sorted before playback and its peak size on dense arrangements remains unmeasured. [Audio engine](../../docs/AUDIO_ENGINE.md)

## Mapped retrigger ordering

The parent transport callback selected sample regions for every future hit in a burst immediately. WAV export sorted attacks and releases on its offline timeline. That difference affected articulation selection and whether a later group could choke a release layer that had yet to be scheduled live. Both paths now order mapped attacks and releases by audio time and share retrigger durations and velocity floors. [Audio engine](../../docs/AUDIO_ENGINE.md)

## Next-generation audio

Tracks reuse a single live clock. New instrument WAVs are inspected before decode, decoding is bounded, and disposal drops buffer references. Native sample scheduling is shared with offline export. Playback and export use whole-sample loads. Disk streaming, cross-instrument PCM budgeting, and physical capture latency require separate qualification. [Audio engine](../../docs/AUDIO_ENGINE.md)

## 2026-12-08 · Remaining workspace dependencies

The remaining advisory paths reached API code generation and development logging, React and Tailwind tooling, and the shared build tool. A normal TypeDoc glob check exposed an incompatible minimatch override. Orval 8.52.0 excludes TypeDoc from the resolved graph when documentation generation is unused. esbuild 0.28.1 also updates the existing Windows and Linux x64 package resolutions. See [the security audit](../../docs/SECURITY.md).

## 2026-12-08 · Workspace dependency scope

The high and critical advisory paths included the API generator, promotional video tooling, and shared Vite, CSS, globbing and validation dependencies. The dependency updates retain the established framework and package majors where compatible fixes are available. The shared Zod catalog moves to v4. See the [workspace dependency audit](../../docs/SECURITY.md) for the advisory history.

## 2026-12-08 · Production dependency scope

The three production audit findings affected the Express parser overrides and Zod used by the generated health response contract. The database workspace also declared Zod as a production dependency and supplied the Drizzle schema generator's peer. The shared development catalog and the full-workspace advisories are recorded in [Security](../../docs/SECURITY.md).

## 2026-12-08 · Transport after navigation

The transport provider previously cleared its arrangement events on unmount. Engine-level metronome and automation schedules, running transport, count-in timers and pending user intents outlived that cleanup. Recorder cancellation lived in a separate component. Back to home and browser Back can leave the shared store and audio graph running in the same page, so route teardown needs to retire both transport and capture before re-entry.

## 2026-12-08 · Transport, persistence, and export

- Stop awaited asynchronous microphone finalization before stopping the audio graph, and concurrent Stop callers could share the finalized result and both append it. Take length included time waiting for the stop event.
- Project save and draft serialization could enqueue a full buffer read for every uncached Blob. The fallback reproduced the fan-out, and a rejected fingerprint stayed cached for that Blob's lifetime.
- The native offline renderer receives a completion promise from the browser. The export progress meter previously used a wall-clock estimate during that phase. Encoding can report work from frame count instead.

## 2026-10-27 - Reporter fixture lifecycle review

Reviewed the actual child spawn, readiness-file writer, fixture timeout configuration, signal handling, teardown/report assertions and reporter exit fallback after hosted run `40546485852`. The readiness loop could wait on a child that had already exited or failed to spawn, with its diagnostics hidden. Its 10-second parent deadline could also expire before the fixture's 15-second runner budget. These are test-supervision defects; the old log does not prove an application regression or a specific child-startup cause.

The replacement observes error/exit/close, requires the exact readiness event, captures at most 4,000 characters per output stream and fails clearly for early exit, spawn error or an exhausted readiness budget. Other reporter, storage, browser and audio logic is unchanged. Real POSIX signal behavior still requires exact-head Linux hosted verification; the existing Windows-only SIGINT exclusion is retained.

## 2026-10-27 — Public landing, browser boundary, and storage-source review

Reviewed landing/router/main lifecycle, current import-validation boundary, local project deletion fixtures, static hosting/CI metadata, and browser test launch configuration at base `0c773b1d3fac72023d759508272b9d97fe6b6541`. The landing's simulated CSS workstation did not demonstrate the actual current product. The preview also lacked keyboard activation, the quick-start disclosure lacked expanded-state semantics, the feedback destination was a placeholder form, and the local browser test configuration disabled Chromium sandbox and web security.

The source changes use a real silent Basic-workspace capture, proper preview button, disclosure semantics, existing owned contact page, bundled licensed Inter font, and scoped landing touch targets/focus indication. Test launch configuration now enables Chromium sandbox and removes `--no-sandbox`, `--disable-setuid-sandbox`, `--disable-web-security`, and `--enable-unsafe-swiftshader`. No host/browser account setting was changed. Four focused public-entry Playwright checks pass using installed Chrome with external requests blocked. Fifty-two existing actual-storage VM cases pass (48 import/compatibility cases and four deletion/re-save cases); these use rejecting/mocked persistence boundaries, not production/browser-project acceptance.

This is a manual scoped source review, not a formal Codex Security scan or fresh dependency-advisory scan. The supported scan MCP is absent in the parent execution context. Actual published revision/runtime, device/browser audio, durable browser save/load, full release suite and ten-minute playback remain release acceptance work. `.replit` names Node20 for the static project while hosted CI names Node24; this metadata is not proof of the deployed runtime or vendor maintenance completion.

## 2026-10-19 - Post-merge database safety audit

`.replit` names `scripts/post-merge.sh`, whose previous schema push could use an inherited `DATABASE_URL` without a separately reviewed target, backup, write pause or schema-operation approval. Source metadata does not prove that a GitHub merge invokes this hook or that it has run against any live target. The narrow change removes that automatic push and documents a controlled operation outside the hook. Existing static hosting metadata, release gates and free-product policy are preserved; no application, audio lifecycle, stored-project or performance implementation is changed.

## 2026-10-19 - Validate external project JSON before acceptance

The shared import envelope parser now validates core nested structure before
summary construction, media hydration or persistence can proceed. Invalid
tracks, clips, notes, selected optional containers, non-finite numbers, malformed
embedded base64 and duplicate track/sample identities or duplicate clip IDs
within one track produce a descriptive field error. Legacy cross-track clip ID
reuse and blank sample names remain accepted; missing legacy clip arrays still
receive migration defaults. All 48 native tests pass, including actual default
and all eight demo data factories plus the unchanged JSON/migration fixtures.

Validation uses an iterative walk with depth 32 and 1,000,000 JSON-value budgets
to bound inspection of untrusted structure. These are browser-stability guards,
not paid limits or a claim that this many objects is a measured safe audio
workload. Existing file-size guards remain unchanged. Strings/base64 still
occupy the complete input in memory; JSON.parse is still synchronous.

Scope is external JSON import only. Migration and IndexedDB/draft recovery
behavior are unchanged. This is not a full project schema/catalog/cross-reference
audit: optional sound/effect/performance/modulation settings are not exhaustively
validated, and aggregate decoded PCM, scalar-driven UI allocations, note
scheduler work and whole-document parsing remain separate gates.

## 2026-10-19 - Delete versus persistence ownership

`deleteProject` bypassed the process-wide save/draft FIFO and retained cached
fingerprints after deleting their blobs. A subsequent save skipped unchanged
media that was no longer stored. Deletion could also overtake a pending save.
The pending recovery draft shares blob keys with the saved project, so deleting
every namespaced blob corrupted that retained draft.

The patch queues deletion with existing persistence operations, reads draft
references inside the same transaction, preserves referenced recovery media,
and invalidates only deleted keys after a successful commit. Project metadata
and existing draft-selection semantics remain unchanged. Four native tests
execute actual storage/migration code with a staged in-memory adapter and cover
resave, recovery, FIFO and failed commit/cache retention. The adapter does not
prove native IndexedDB locking, transaction auto-commit, quota, multiple tabs,
or browser/audio acceptance. Remaining optional import schema checks, replacement during edits and
route-unmount transport ownership remain separate follow-up risks.

## 2026-10-02 - Release-verification audit

Confirmed: `onTestEnd` counted attempts against the number of distinct tests,
retained transient retry errors, and scheduled `process.exit` before later
tests, teardown, and reports. CI-style two retries could therefore truncate a
run or misstate its outcome. `onEnd` also forced termination after 25ms on
every platform. The deterministic fail-once fixture reproduced exit 1 with
the later test, teardown, and report missing.

There was no GitHub release workflow or unified release command. Ordinary
browser tests started Vite development; production workflow tests were opt-in
and needed a separately managed preview server. Development tests importing
`/src/` cannot prove the static artifact works. The new gate retains those
checks and separately serves the emitted static build for route, startup,
save/export/reload acceptance. The Linux unit gate also exposed a hard-coded
Windows separator in the factory-file containment assertion; using Node's
platform separator retains containment and all provenance/hash checks.
The full Linux browser run also found two visible "Save project" buttons in
Basic mode; scoping the existing recovery tests to the header Save button
removes a selector race without changing their persistence assertions.
The existing free-product policy, app behavior,
security settings, dependencies, and production data are unchanged.

## 2026-09-12 — Basic/Advanced workflow and optional tutor

Requested scope: simplify the complete music-making workflow for children,
teens, and new DAW users while retaining the full Advanced studio. This is an
explicit workflow extension to the stabilization-only default, with the
existing framework, branding, free-product policy, and audio engine preserved.

Confirmed friction: Beginner previously changed mostly channel-strip details;
the transport, browser, instrument inspector, and creation path stayed dense.
Welcome's five choices were musical templates rather than complexity levels.
Its static tour ended before hands-on practice. Lessons blocked interaction in
a modal, with descriptions that did not match available controls. Welcome
could replace existing work without the preservation helper used by Load.
Global Enter/Space intercepted native focused buttons. Basic's clip selection
for grid editing also exposed an invisible whole-clip Delete/Backspace target;
those destructive shortcuts now belong to Advanced. Phone tutor instructions
now match its available controls and offer Basic for editable grid practice.

Basic now mounts a lightweight workspace on the same project/store, with
rhythm → notes → arrangement → levels → save/download steps. Advanced retains
the existing workspace. The optional tutor is independently persisted,
nonmodal, and event-driven. Mode changes have no project patch, transport
reset, audio initialization, or autosave payload. Existing expert preferences
migrate to Advanced with the tutor initially off.

Basic note operations use current track/clip ownership and preserve off-grid
notes, samples, recordings, and unrelated state. Generated parts align in a
new section; repeat appends a captured source once per click to avoid
exponential growth. Copied automation timestamps are unique at boundaries.
Undo requires the applied project and load revision to remain current.

No tutor timer, worker, network request, audio node, transport event, or
animation was added. Basic does not mount Advanced instrument/mixer/scope
components. Existing performance/audio lifecycles remain authoritative.

Test-environment findings: the repository requires pnpm; sandboxed tsx cannot
read Windows user information; cached Chromium did not launch, while installed
Google Chrome did. A factory-license hash failure was CRLF conversion on a
clean checkout, repaired with an exact-path LF attribute without changing the
license or manifest. Development watching also encountered Windows `EBUSY` on
a generated WAV; output/report directories are now ignored. Empty `REPL_ID`
no longer enables Replit-only dev plugins. Tests that require Advanced choose
it explicitly, and startup setup no longer deletes a live IndexedDB database
before a second navigation. After isolated checks and a fresh server without
concurrent source edits, the full browser suite passes (82 passed, three
expected opt-in skips). Production workflow and ten-minute playback checks
also pass. PERF_BASELINE.md records the acceptance boundary, including hardware
and learner testing still needed. This change makes no claim of reduced
measured audio latency.

## 2026-09-12 — Custom instruments and expanded factory sounds

Confirmed gaps: imported sounds could become audio clips or drum-pad assignments
but could not act as a pitched melodic source. Seven factory sampled instruments
were available. Existing preset replacement and native export assumed factory
selectors, and storage needed explicit source ownership across JSON imports and
Save As. The expanded Steinway set also uses a different source-filename octave
convention; measured-pitch tests established its correct C1–C6 roots.

The custom instrument now uses a single native AudioBuffer and disposable note
sources with `2 ** ((midi - rootNote) / 12)` playback rate. Source decoding has
bounded concurrency and stale-owner checks. Notes use the existing track
filter/mixer/effect graph. No audio node is constructed in a React render body;
the selected panel prepares its source after audio unlock and receives readiness
events, with no animation or note-rate React state loop added.

Replacing a sample, choosing a preset/legacy sound/pack, removing a track, or
replacing the project relinquishes the previous voice. Pack Undo tracks custom
source ownership and leaves later user changes intact. Missing/corrupt custom
sources remain silent with actionable status; WAV/MP3 and DAW-pack readmes report
omissions. Schema v7 validates roots, preserves sample blobs via the existing
storage path, remaps references, and creates recoverable missing-source entries.

Remaining limits: custom source pitch is set manually; resampling changes both
pitch and duration. Recordings end naturally, with no sustain loop or independent
time stretching. Factory instruments use sparse single-velocity zones, so remote
registers change timbre; the pipe organ sustain is finite. The complete asset set
is 101.38 MiB, though startup fetches none of these WAVs. Polyphony and decoding
are bounded, but many active tracks can retain substantial PCM outside caches.

Validation and current checklist: see PERFORMANCE_FIXES.md and PERF_BASELINE.md.

## 2026-09-12 — Sound-quality findings and corrections

These are the current findings; the August sections below retain their original
measurements and are not new September verification claims.

| Confirmed cause | Audible consequence | Correction and evidence |
| --- | --- | --- |
| VCSL source octave labels were passed directly to Tone | Existing factory instruments sounded one octave above the displayed notes | Convert C3-middle-C source labels to Tone C4-middle-C roots; spectral tests cover all seven families and a full Grand Piano WAV |
| Grand Piano had only an FM approximation | No recorded hammer/string decay | Six hash-pinned CC0 Kawai zones, same-origin lazy load, synthesis fallback preserved |
| Safe pluck wrapper used one triangle waveform and ignored dampening/resonance | Similar generic plucks, limited attack detail | Band-limited harmonic excitation, decaying low-pass envelope, velocity-sensitive brightness; real Tone offline render tested |
| Sampler controls received a synth-only envelope object | Attack/release edits did not control sampled voices correctly | Set Sampler attack/release directly and apply the same values in native export |
| Native melodic export chose one oscillator by track kind | Preset identity disappeared in WAV/MP3 | Render the selected recipe's harmonic family and ADSR; full export test distinguishes sub and bell on the same track kind |
| Live/export reverb and delay implementations/settings differed | Different spaces, levels, and repeat rhythm after bouncing | Shared stereo-impulse rooms/halls and filtered feedback delays; matching 375 ms dotted-eighth and 110 ms slap timing at 120 BPM |
| Sampled native export used 0.8 gain while live sampler used -8 dB | Unexpectedly louder sampled bounce | Native sample voice gain matches -8 dB, before existing track/master processing |
| Track drive did not oversample | Additional nonlinear aliasing risk | 2x drive oversampling; still allocated only when the existing rack needs it |

Architecture boundaries remain intact: no second live context, no additional
transport loop, no project-schema change, no new package or paid service.
The two impulse buffers are cached per context, feedback is bounded/filtered,
and master disposal disconnects every owned native effect node. Effect-tail
generation uses direct PCM, not a nested offline renderer or worklet graph.

Tradeoffs: stereo convolution and 2x drive use DSP time; there is no claim of
reduced CPU on every device. The sample library grows from 24.07 to 41.86 MiB
on demand. Sparse single-velocity zones are not a multi-gigabyte velocity/
round-robin piano. Synth fallback, sample repitching, and native export remain
approximations of advanced Tone modulation, glide, chorus, and rack processing.
Three seconds of export tail improves normal releases but cannot capture every
possible long combined release/feedback chain.

Compatibility: saved notes are unchanged. Correcting factory roots lowers
existing sampled playback by one octave to match the piano roll. To retain an
old intentionally high arrangement, duplicate the project and transpose those
notes up 12 semitones. Reverb character and bounced levels also intentionally
change; review old mixes before re-exporting.

Current checks and measurements are in `PERF_BASELINE.md`; the reproducible
commands and acceptance checklist are in `PERFORMANCE_FIXES.md`. A production
dependency scan also found two moderate transitive `qs` advisories in the
separate API server; patching that backend dependency remains separate work.

## Historical August audit

Audit date: 2026-08-30

## Executive Conclusion

The repository-wide review confirmed systemic problems rather than a single slow component: transport ownership was duplicated, first playback was incomplete, audio nodes and scheduled events survived replacement paths, heavy UI/export modules were loaded before use, persistence dropped newer state and sample metadata, and remote plugin loading crossed an unsafe trust boundary.

Those high-risk paths were repaired without a framework migration, paid feature,
account requirement, or destructive project-format reset. A second content phase
then added pinned CC0 sampled instruments and creative-learning value without
reintroducing startup or lifecycle pressure. The current audio-continuity pass
closes the remaining split ownership between store selection, async voice
construction, Panic, project replacement, recording, custom pad samples,
recovery, worklets, and offline export. The production app passes its build,
bundle budgets, dependency audit, expanded unit/browser suites, and the current
exact-source ten-minute production playback/Panic/cleanup gate. The profiler
now bounds protocol operations, retires a timed-out page safely, and measures
audio continuity separately from renderer responsiveness.

## Architecture Reviewed

- React 19 UI and external project store.
- Tone.js/Web Audio engine, track graphs, master chain, drums, melodic voices, Chop Lab, preview/world audio, metronome, automation, and transport.
- IndexedDB projects, drafts, sample blobs, portable JSON, MIDI, MusicXML, WAV/MP3/stems/DAW pack exports.
- Vite routes/chunks, prerendered landing page, service worker, PWA update path, performance diagnostics, and browser acceptance tests.
- Plugin registry, built-in extensions, remote WAM boundary, dependencies, workspace/package-manager policy, and Windows install behavior.
- Factory-content source/license integrity, same-origin delivery, bounded decoding, sampled preview/load/export, runtime caching, and creative-learning surfaces.

## Confirmed Root Causes and Disposition

| Root cause                                                                                                                                                   | Impact                                                                                                                                            | Disposition                                                                                                                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Desktop, mobile, and app shells each invoked `useTransport()`                                                                                                | Duplicate Tone schedules and lifecycle races                                                                                                      | One shared `TransportProvider` owns scheduling and state synchronization                                                                                                                                                                                       |
| First click built schedules before every voice/audio clip was ready                                                                                          | Drums could play while melodic/audio clips were absent                                                                                            | Full project schedule preparation now precedes transport start with bounded readiness waits                                                                                                                                                                    |
| Schedule fingerprint ignored relevant note edits and was costly                                                                                              | Stale playback or needless schedule work                                                                                                          | Relevant edits increment a schedule revision; serialized preparation is generation-safe                                                                                                                                                                        |
| Live pads/keys depended on a transport-created voice                                                                                                         | Silent live input before playback                                                                                                                 | Live triggering realizes the requested voice first                                                                                                                                                                                                             |
| Failed audio unlock latched the engine as unlocked                                                                                                           | Later user gestures could not recover                                                                                                             | Unlock state is set only after `Tone.start()` succeeds and can retry safely                                                                                                                                                                                    |
| Sound-set selectors changed independently from async voice construction, and old voices could be disposed before replacements were ready                     | Loading a new kit, preset, or pack could leave the UI correct but the track silent or stale                                                       | Store selectors are authoritative; named kits update recipe/timbre data on one persistent native lean drum voice without rebuilding a Tone graph, while melodic replacements build before swap and reject stale completions                                      |
| Trigger callbacks captured replaced sampler instances and live input did not recover a suspended context                                                     | Playback or pads could address a dead voice after a sound-set change or browser suspension                                                        | Trigger-time resolution uses the current registered voice, and each live note/drum/preview path performs bounded context recovery                                                                                                                              |
| Panic and replacement boundaries did not cancel every pending async owner                                                                                    | Delayed sample loads, microphone permission, record stops, Chop buffers, or previews could revive audio after a boundary                          | Silence generations plus explicit cleanup and identity guards for recorder, preview, Chop, custom-pad, and sampled-voice owners make cancellation synchronous and ownership-scoped                                                                              |
| Tone wrapper nodes, native Web Audio nodes, and worklet modules were connected/registered through incompatible abstractions                                  | A valid worklet or lean drum path could construct but fail to reach the master output                                                             | Compatible connect/disconnect helpers unwrap native leaves; worklets register on the actual native context; the proven Tone/native master chain remains the default and worklet voices retain fallback                                                         |
| Tone's default standardized context recursively scanned the downstream graph for cycles on each live voice connection                                      | In-play melodic pack changes could monopolize the main thread for seconds while the audio thread continued, making the app appear frozen or silent | Tone is installed on one browser-owned interactive `AudioContext` before graph construction; a browser regression proves the global Tone graph and transient sources are native, and CPU profiling no longer shows recursive cycle traversal                  |
| Project replacement left voices, Chop, automation, master nodes, and events behind                                                                           | Memory/CPU growth and stacked playback                                                                                                            | Replacement, Stop/Panic, and dispose paths now clear all owned resources                                                                                                                                                                                       |
| Native drum one-shots and asynchronous sampled-instrument/custom-pad resources had stale-completion or leak paths                                            | Accumulating sources, stale routes, and wrong instrument swaps                                                                                    | One-shots are capped/disconnected; sampled replacements reject stale generations, and track-owned pad resources dispose or reroute when their owning graph changes                                                                                              |
| Every dense sequenced drum hit reapplied unchanged gain, pan, cutoff, and resonance                                                                          | Redundant native AudioParam work ran inside the real-time scheduling path                                                                         | A lifecycle-safe primitive settings cache performs one apply per actual output change; 256 unchanged hits remain at one apply                                                                                                                                  |
| Chop/world/preview audio bypassed master/Panic                                                                                                               | Uncontrolled routing and audio surviving Panic                                                                                                    | All three paths route through master ownership and honor Panic/disposal                                                                                                                                                                                        |
| Landing and Studio eagerly imported the DAW, Tone, exporters, instruments, panels, and closed dialogs                                                        | Slow initial load and unnecessary parse/mount work                                                                                                | Route, vendor, panel, dialog, encoder, and editor code is split and loaded on demand                                                                                                                                                                           |
| Service worker eagerly cached lazy chunks                                                                                                                    | First visit paid for optional functionality                                                                                                       | Only the shell is precached; lazy assets use versioned runtime caching                                                                                                                                                                                         |
| Export and MP3 encoding were eagerly loaded and retained avoidable buffers                                                                                   | Startup and export memory pressure                                                                                                                | The native exporter is dynamically loaded; MP3 encoder buffers are reused with cooperative yields                                                                                                                                                              |
| Storage migration omitted sound-pack, performance, Chop Lab, and later custom pad ownership while accepting future versions                                  | Data loss and unsafe downgrade                                                                                                                    | Schema v6 preserves current state plus `padSamples`, migrates schema-v5 data additively, and rejects invalid/future schemas fail-closed                                                                                                                        |
| Project-only/portable JSON and IndexedDB clip storage lost metadata or blobs                                                                                 | Nonportable projects and silent sample loss                                                                                                       | All audio blob classes/metadata are preserved or explicitly reported as missing                                                                                                                                                                                |
| Blob fingerprints were awaited inside IndexedDB transactions and each save started before prior writes fully settled                                         | Transactions could expire, saves could reorder, and project/sample ownership could split                                                          | Fingerprints complete before transactions; save, draft, duplicate, relocate, and import writes share one rejection-safe FIFO; copied projects re-key every sample, clip, Chop, and pad reference                                                               |
| Settings wrote a millisecond autosave field while runtime read a separate seconds field                                                                      | The visible toggle/cadence did not control either save path                                                                                       | One enabled flag and bounded 15/30/60-second cadence now govern durable saves and recovery drafts; legacy values migrate safely                                                                                                                                |
| Sample loading performed probe plus download and Chop marker drags rebuilt audio continuously                                                                | Extra network/decode and editor jank                                                                                                              | One fetch/decode path; drag previews locally and commits once on release                                                                                                                                                                                       |
| Sample preview used visual-only state, mutated projects before durable save without an exact rollback fence, and pad assignment had no persisted voice owner | Preview could appear valid but remain inaudible, replacement projects could be mutated by a late save, and assigned pads could fall back silently | Native audible preview, decode gating, project-revision fences, exact rollback, and schema-v6 track-scoped pad resources now cover the full path; ready pads feed the owning native piece input and decode failure falls back to that kit                           |
| Missing-sample recovery matched broad library entries rather than exact clip owners and could patch state before validation/persistence                      | Relinking one file could hydrate the wrong clip or corrupt a replacement project                                                                  | Recovery decode-checks first, persists durably, then patches exact library/clip keys only if the project/revision still matches; unresolved placeholders remain visible                                                                                        |
| Recorder stop/permission completion relied on current UI selection rather than the recorder that actually began the take                                     | Rapid stop, project replacement, or permission completion could commit twice or attach audio to the wrong track                                   | Note and vocal recorders retain explicit owners/generations; stop is coalesced/idempotent, pending permission is cancellable, and the preview update targets the exact recorded clip                                                                           |
| MP3 used a separate Tone offline-graph path from WAV                                                                                                         | Duplicate render ownership risked timbre drift and live-context contamination                                                                     | WAV and MP3 now share one bounded native `OfflineAudioContext` render; MP3 only encodes its PCM result and never swaps the live/process-wide Tone context                                                                                                        |
| Arbitrary page-origin dynamic import was labeled remote WAM support                                                                                          | Code-execution trust violation without a working WAM host                                                                                         | Remote WAM loading is fail-closed until a sandboxed/validated host exists                                                                                                                                                                                      |
| MIDI text/ranges/overlap ordering were under-validated                                                                                                       | Corrupt or ambiguous MIDI output                                                                                                                  | UTF-8/VLQ names, clamping, sanitization, overlap normalization, and deterministic ordering added                                                                                                                                                               |
| Production tree contained four known transitive Express advisories                                                                                           | Supply-chain exposure                                                                                                                             | Exact compatible overrides resolve them; production audit reports zero known vulnerabilities                                                                                                                                                                   |
| Unbounded parallel sample decoding and no decoded-buffer ownership limit                                                                                     | Selection/export bursts could spike CPU and memory                                                                                                | Global concurrency is capped at 3, in-flight work is de-duplicated, and the decoded LRU is capped at 64 MiB                                                                                                                                                    |
| The native export renderer approximated every melodic preset                                                                                                | Sampled instruments would sound different after bounce                                                                                            | The shared WAV/MP3 native render decodes sample zones first, then selects and repitches the nearest roots through native buffer sources                                                                                                                         |
| Preset catalog exposed names but little musical context                                                                                                      | More content would not necessarily improve user creativity                                                                                        | Six instrument guides, six pack prompts, and three creative-practice lessons teach timbre, register, motif, and harmony in context                                                                                                                             |
| Sound-pack previews discarded their authored rhythm, melody, and prompt after preview                                                                        | Users could hear an idea but could not edit or learn from it                                                                                      | A pure preview-to-clip converter appends a two-bar sketch in one project patch, preserves tempo/work, and provides session-safe scoped undo                                                                                                                    |
| Pack sketches changed project selectors without reconciling realized voices; undo forgot prior sound and disappeared on tab changes                          | A new sketch could still play the previous kit, and Undo was incomplete                                                                           | Existing voices reconcile immediately/on preparation; bounded session state removes exact track/clip pairs and conditionally restores prior timbre/project metadata across tab unmounts                                                                        |
| Generated Compass/pack clips could begin outside the enabled loop                                                                                            | The UI told users to press Play but the transport could loop before the new idea                                                                  | Generation starts no earlier than the loop start, extends the loop through the new clip, and conservatively restores its prior end on Undo                                                                                                                     |
| The desktop header required roughly 1,427 px and clipped commands from 600 through 1,440 px                                                                  | Load, Export, learning, and settings controls became pointer-inaccessible                                                                         | Commands are grouped into compact Project, Learn, and More menus; measured header overflow is zero at five release widths                                                                                                                                      |
| Mobile omitted lessons/glossary and had no direct creative-learning action                                                                                   | Phone users received a reduced and harder-to-learn product                                                                                        | The bottom Create action and mobile menu expose Creative Compass, Lessons, Glossary, and existing command events                                                                                                                                               |
| Studio PWA installation was hidden below the 2xl breakpoint                                                                                                  | Tablet/phone users had to return to the landing page to install                                                                                   | Eligible install/Add-to-Home-Screen actions now live in More and the phone menu without increasing header width                                                                                                                                                |
| Returning-user Help could navigate back to mode selection and replace active work with a demo                                                                | A help refresher could silently destroy in-memory edits                                                                                           | Mode selection is now available only during first-run onboarding; normal Help is a non-destructive quick-start reference                                                                                                                                       |
| Scale Lock compared circular pitch classes but rebuilt the result in the input octave                                                                        | Boundary notes could jump almost an octave instead of moving one semitone                                                                         | Quantization compares absolute candidates in adjacent octaves with deterministic ties; 19,968 combinations are covered                                                                                                                                         |
| Creative variations rounded tonic resolution without subtracting the selected root and collapsed both pentatonic modes                                       | Upper roots could jump an octave and pentatonic guidance used wrong degrees                                                                       | Root-relative octave math, distinct major/minor pentatonic modes, five-degree progressions, true perfect-fifth pulses, and empty-source guards are covered across every root/scale                                                                             |
| Dense browser tabs and status feedback lacked complete keyboard/live-region semantics                                                                        | Discovery and assistive-technology feedback were weaker than the visible UI                                                                       | Browser tabs now use roving-focus tab semantics; status/error messages announce politely/assertively; reduced motion disables lesson pulsing                                                                                                                   |
| New/load/demo/import replacement could outrun the latest unsaved edit or erase the transient recovery draft                                                  | Recent work could depend on a best-effort lifecycle draft or be overwritten by a stale same-project read                                          | Normal projects are durably saved, transient demos retain a separate recovery draft through destination saves, World Picker uses the same guard, reads occur after preservation, failures abort replacement, and temporary-demo recovery requires confirmation |

## Performance and Load Findings

- The initial 605.11 kB gzip monolith is replaced by a 74.42 kB gzip landing startup and a 344.71 kB gzip Studio startup.
- The verified current route totals are 231.74 kB raw for landing and 1,201.03 kB raw for Studio; the audio-continuity coverage adds only bounded route code and preserves the lazy factory-audio contract.
- The Dojo and bounded jam-recovery panel remain lazy at 6.88 kB gzip; its pure musical recipes remain a separate 3.79 kB gzip chunk.
- Default public source maps were removed; a diagnostic opt-in remains.
- Bundle budgets enforce route payloads, CSS, lazy-chunk size, no public maps, and no eager service-worker caching of Tone/Studio/export chunks.
- The current deterministic gate passes root typecheck across four packages,
  52/52 unit tests, 56/56 resolved browser outcomes (55 pass plus one intentional
  default-worklet skip), a separate 1/1 opt-in real AudioWorklet test, production
  build/SSR/prerender, select-value and bundle guards, and a zero-vulnerability
  production audit.
- The exact-source `runtime-profile-1788144189876.json` gate passed in 618,582
  ms. During ten minutes of looped playback it changed three packs in
  355.8/309.6/326.4 ms, recorded 5,997 continuity ticks with a 123.1 ms maximum
  gap and zero sustained silence, then reached zero active one-shots, players,
  worklets, and Transport events after Stop/Panic. Heap returned from 41.43 MiB
  at ten minutes to 16.05 MiB after idle garbage collection.

Cold-load wall time varied materially across runs (234 ms before; 678, 916,
1,269, 920, and 935 ms in post-fix Chromium samples) even as the deterministic
transfer/parse payload fell 44.7%. Startup timing therefore remains an
explicit field-validation risk rather than a claimed runtime win.

The 24.07 MiB factory audio library is deliberately outside these startup
figures. No WAV is in the shell precache or initial module graph. A selected
instrument fetches only its four or six same-origin zones, with runtime cache
reuse after first use. The production browser gate observed four successful
kalimba requests and no more than three simultaneous decode jobs.

## Security and Product Boundary

- The Studio remains free forever: no billing, account, paywall, ads, upgrade prompt, or artificial limit was added.
- No secret, private endpoint, or user project content is sent to an analytics service.
- Remote executable plugin code is disabled rather than pretending to be safely supported.
- User projects retain forward-version protection, explicit import errors, and portable-blob reporting.
- The Dojo and jam recovery are deterministic and browser-local. No project,
  performance, or guidance data is uploaded, and no account or remote model is
  required.
- Recorded factory content is pinned to VCSL commit `c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e`, ships with the CC0 license and exact source/hash manifest, and never fetches a third-party origin at runtime.

## Remaining Risks

1. Very long/dense offline renders and full-buffer sample edits can still pressure the main thread and memory. Browser `OfflineAudioContext` and decode APIs limit how far this can be removed without a worker/streaming architecture.
2. Cold-load wall time was noisy in historical headless samples despite the substantially smaller bundle. Test real devices and collect privacy-safe field timings before setting a public SLA.
3. Dense active melodic and vocal projects can still create sophisticated Tone graphs; named drum kits use one persistent native graph. Muted/inactive-track graph virtualization could save more CPU but is a higher-risk audio-behavior change.
4. Automation/modulation work remains frequent when lanes are active. It should be profiled on large real projects before lowering its control rate.
5. Remote WAM extensions are intentionally unavailable. Safe support requires an isolated host, capability validation, explicit user consent, and lifecycle/CPU limits.
6. Factory audio increases the deployed static artifact by 24.07 MiB even though startup remains lazy. The hosting/provider upload limit and live cache headers still require deployment verification.
7. The 64 MiB cache bounds reusable decoded buffers, not buffers still referenced by actively loaded track samplers. A project intentionally loading many distinct sampled instruments can exceed that amount while those tracks remain active.
8. Headless Chromium proves sample requests, decode routing, preview state, and WAV structure, but cannot judge musical fidelity, real microphone/MIDI hardware behavior, Safari/iOS compatibility, or low-end mobile thermals.
9. The repository has no lint script. TypeScript, focused static guards, unit tests, and browser tests cover this pass, but lint policy remains absent.
10. Retrospective note capture intentionally excludes vocals/audio and formal
   recording takes. It recovers played MIDI-style note events, not microphone
   audio, and is bounded rather than an unlimited session archive.

## Release Assessment

Source/local build, type, unit, browser, bundle, select, dependency, and
exact-source sustained-performance gates: **pass**.

Public deployment acceptance: **not proven by this work**. It still requires an actual deploy plus human listening, device/browser checks, and live service-worker/update verification on the deployed origin.

## 2026-10-14 custom-sample lifecycle audit

Confirmed two live custom-voice defects: the original envelope did not fade at the transposed recording endpoint, and its `releasing` flag treated a future gate as an already-completed key-up. The native custom WAV path also allowed the recording to terminate before its gain envelope. A shared native envelope now accounts for actual sample duration, restores partial attack/fade ramps when cancellation removes their endpoint, and allows an earlier release without touching a later scheduled same-pitch note. Release controls cannot extend an existing source lifetime.

The production dependency audit remains blocked by existing API-server transitive advisories: critical `proxy-addr` GHSA-jqcg-44mw-7w3h, and moderate `qs` GHSA-x5fp-wj9c-mxmx / GHSA-4mjr-xmp4-gh2g. The static studio's audio changes introduce no package changes. These findings are not waived by a passing build or release workflow.

See [the dated evidence report](PERFORMANCE_SAMPLE_ENVELOPES_2026-10-14.md) for current public-route evidence and acceptance limits.

## 2026-10-14 static-route follow-up audit

Confirmed absent root deployment rewrites, a different fallback in artifact metadata, and a related offline failure: navigation responses with HTTP 404/500 replaced the cached working index shell. Root rewrites now cover only the four existing client routes and their trailing-slash variants; the strict local fixture keeps missing assets, source files, API paths, and unknown routes at 404. The service worker preserves failed HTTP responses for the online visit and retains the previous successful shell for offline recovery. The applied live provider configuration is still unknown.

Release browser tests now use a loopback, test-only static host that reads the actual `.replit` public directory and exact rewrites. It deliberately has no implicit SPA fallback. Its contract follows [Replit's static deployment documentation](https://docs.replit.com/features/deployment-customization/static-deployments-advanced): existing files shadow rewrites, and configuration changes require republishing. This fixture cannot prove provider configuration: Replit documents rewrite support on the deployment's primary domain. Confirm that the live custom domain is primary when authorized release access resumes, republish, and repeat direct-route/reload/offline checks against that domain. No provider setting was read or changed for this fix.

The previous production advisories and old canonical marketing URL remain historical findings; they are not silently waived by the routing correction.

## 2026-10-14 API dependency advisory triage

The historical advisory evidence above is retained. Compatible exact overrides now select `proxy-addr` 2.0.8 and `qs` 6.16.0; both satisfy the installed Express/body-parser semver ranges. The existing 1,440-minute minimum package age and build policy remain unchanged. No advisory suppression or unrelated major upgrade is included.

| Finding | Current application boundary | Local remediation |
| --- | --- | --- |
| [GHSA-jqcg-44mw-7w3h](https://github.com/advisories/GHSA-jqcg-44mw-7w3h) | `trust proxy` remains Express's `false` default; no application `req.ip`/`req.ips` consumer was found. The affected subnet configuration is absent. | `proxy-addr` 2.0.8 rejects unrelated IPv4 peers for those IPv6 ranges; valid IPv4, mapped IPv4 and native IPv6 trust controls are retained. |
| [GHSA-x5fp-wj9c-mxmx](https://github.com/advisories/GHSA-x5fp-wj9c-mxmx) | Express query parsing is `simple`; body-parser does not enable `comma`. Its required vulnerable comma configuration is absent. | `qs` 6.16.0 rejects both bracket and plain comma forms exceeding `arrayLimit` when `throwOnLimitExceeded: true`; within-limit inputs still work. This does not claim that `arrayLimit` alone caps every allocation. |
| [GHSA-4mjr-xmp4-gh2g](https://github.com/advisories/GHSA-4mjr-xmp4-gh2g) | URL-encoded middleware permits constructor keys, but no application `qs.stringify` sink was found; health returns constant data. No complete request-to-throw path was demonstrated. | `qs` 6.16.0 safely serializes parsed hostile constructor keys while preserving ordinary nested fields, repeated values and Buffer serialization. |

The studio artifact serves static files; the API artifact separately declares `/api`. Actual deployed API exposure was not verified. A clean local audit does not prove that the deployed server has received the patched lockfile.

## 2026-10-27 hosted browser selection

The configuration discovered the runner's `/usr/bin/chromium` snapshot before Playwright could select its installed browser. Chromium's upstream AppArmor guidance distinguishes downloaded builds from stable Chrome at `/opt/google/chrome/chrome`, which Ubuntu's existing profile covers. The runner image's versioned installation script installs Google's stable package at that standard location. Selecting Playwright's supported `chrome` channel in GitHub CI is a bounded alternative that retains `chromiumSandbox: true`; it does not establish that a future runner launch will succeed. No AppArmor, sysctl, setuid, browser policy or sandbox flag is changed. Runtime and actual audio acceptance remain separate.

## 2026-10-27 nested runner budget audit

Reporter fixtures shared a 15-second global runner deadline across plugin/global setup, test collection, retries and teardown, while their enclosing process had a 25-second deadline. A known 16-second setup could not complete even though the actual reporter scenario remained correct. Only fixture lifecycle budgets change: 30 seconds global, 45 seconds parent process and 35 seconds interrupt readiness. The actual test timeout stays 10 seconds; application and full-browser timeouts are unchanged. A separate intentionally stalled setup retains a short 500 ms global deadline and must fail with a diagnostic report, so a larger ordinary startup margin cannot silently turn hangs or failures green.

## 2026-10-27 optional metadata isolation and viewport audit

[Playwright's captureGitInfo contract](https://playwright.dev/docs/api/class-testconfig#test-config-capture-git-info) controls optional report metadata and can default on in CI. Synthetic reporter fixtures now explicitly disable commit/diff capture so they cannot implicitly fetch repository history. A test-only child-process guard records and rejects Git invocations; with CI/GitHub markers still enabled, the old configuration failed this test and the new configuration passes. Normal full-browser metadata capture and the workflow's separately recorded exact source identity are unchanged.

The Studio viewport now retains device width and initial scale while removing its maximum-scale cap. The source regression and final client/SSR-prerendered HTML verification passed. Desktop/mobile built-route browser assertions were added, but the local three-view run did not return from setup and was interrupted through its owned session; it remains unverified pending exact-head hosted acceptance. No browser setting, canvas input, audio handling, stored project or application timeout changes. Physical phone pinch-zoom and assistive-device acceptance remain unverified.
