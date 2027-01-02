# Performance Fixes — Shotgun Ninjas Virtual Studio

[Direct performance](../../docs/DIRECT_SYNTHESIS.md) · Prime FluidSynth, open each voice at its own origin, adapt the transferable buffer queue to base latency and leave room for live input. Check independent bounces across the 12-second boundary. Frozen tracks release their slot. The direct SFZ host owns all four envelope stages. The legacy sample worklet uses the shared Tone connection helper for Firefox.

[Sound Library previews](../../docs/AUDIO_ENGINE.md#sound-library-previews--rc26) reuse the compatibility graph’s silent activation source. The preview owns its individual connection through setup, cancellation, natural completion, Stop and Panic. The dense playback test waits for the Pause control before requesting a full accessibility assertion.

[rc.26](../../docs/INSTRUMENT_MODULES.md) confines downloads, verification, module creation and WAV encoding to instrument preparation. A cancelled or finished job terminates its worker. Prepared notes moved exactly 37 frames in both engines’ mapped playback tests.

## Recorded keyboards · bounded preparation

Updated the scoped Orval parser override from 4.3.2 to 4.3.3. [Generation and audit checks](../../docs/SECURITY.md#keyboard-release-follow-up--api-tooling) verified the development tool change without modifying the live audio graph.

A decode-only context prepares standard-rate instrument media at up to 48 kHz for high-rate graphs. The original audio graph handles rate conversion. Pack installation verifies readable bytes, records separate optional receipts and estimates missing storage. [Reproduction and results](../../docs/KEYBOARD_QUALIFICATION.md).

[Buffer requests · rc.25](../../docs/AUDIO_ENGINE.md#buffer-requests-on-the-compatibility-path--rc25). Route the same preferences through Tone's compatibility factory, reuse that context and keep the native PCM lookup separate. Retain the latency request if the render size is rejected.

[Track activation](../../docs/AUDIO_ENGINE.md#firefox-clip-playback--rc25) reuses one silent signal for wrapped inputs. The native fast path stays unchanged. Twelve replacement cycles and a forced failure left no extra test connections.

[rc.25](../../docs/MIXER_ROUTE_REVERSAL.md#interrupted-fades--rc25) restores the shortened ramp on the existing AudioParam. A repeated edit reuses the same boundary value. Live transitions also allow time for the audio thread to connect a replacement before filling its delay. This adds no timer, audio node or per-frame UI work.

**Archived project selection.** The [upgrade test](tests/pwa-upgrade.spec.ts) reads the predecessor build version in the test runner and gives the second saved project a unique name for modern clients. It exercises both automatic restore settings. No runtime asset, project data format, cache algorithm or audio timing changes.

**Dense Mix edit lead.** [The shared fade scheduler](src/lib/audio/mixerTransitions.ts) allows up to two render blocks for live graph changes when the browser reports large blocks. The observed lead rose from 12 to 32 ms in Dense Mix. This can postpone a live edit by 20 ms. The fade still lasts 12 ms. First connections and the ordinary 128-frame path keep their prior timing.

## rc.24 · mixer headers on demand

[ChannelStripsBar](src/components/ChannelStrip.tsx) reads the mode once. A distant strip keeps its named keyboard target, track color and width. Its empty target stays at the top of the scroll viewport until the shared observer or keyboard focus loads the header and controls. Existing effects, automation and mute state survive a scroll back. [Measured results](../../docs/evidence/rc24/rapid-mixer.json) cover opening the mixer. Visiting all tracks can still create every strip.

The [rc.23 follow-up](../../docs/MIXER_ROUTE_REVERSAL.md#render-block-boundaries) gives a newly connected replacement path one audio block of additional fill time. A separate test input numbers each sample. The probe rejects missing data and records isolated repeated timestamps alongside the waveform measurements.

Both [tuned bass cases](tests/tuned-bass.spec.ts) now set the same editor preferences before navigation. Twelve independent Tactical 808 runs passed with retries disabled. The existing readiness timeout, signal tolerances, welcome flow and shipping code are unchanged.

[rc.23](../../docs/MIXER_ROUTE_REVERSAL.md) fills a replacement delay before fading the matching routes together. A second edit preserves the current mix weights until the next fade. The existing cleanup alarm owns retirement. Initial attachment and suspended contexts keep their immediate paths.

On the [cold iPhone starter](../../docs/SAFARI_TOUCH.md#linked-tab-evidence-at-3a894a1) the harness prepares the target and the first-click observer in one command. The real touch is still separate and cannot be repeated after an ambiguous result.

The [phone-sized recovery check](../../docs/SAFARI_TOUCH.md#verification-scope) now creates all three tabs at 390 × 844 and reads each window's inner dimensions before accepting its result. This removes the popup resize during navigation.

The [Safari harness](../../docs/SAFARI_TOUCH.md#establish-simulator-readiness) checks page readiness before requesting a simulator session. It records tap preparation separately from action time and counts trusted keyboard events separately from edits.

The [rc.22 waveform check](../../docs/MIXER_ROUTE_REVERSAL.md#filter-decay-through-both-directions) now rejects a missing decay even if every step is small. Five isolated trials matched the reference in both directions. The comparison adds no work to the shipping mixer.

[rc.22](../../docs/MIXER_ROUTE_REVERSAL.md) plans endpoint replacement before removing any live buses. It keeps the existing preference for plain sources and can move the transition to a plain destination. Neither endpoint is eligible if it had or will have inserts or automation of its own.

The [Safari verification harness](../../docs/SAFARI_TOUCH.md) reads metadata and counts the project key in a read-only transaction. No new database read runs in the shipping editor. The probe cannot replace a failed native action or a failed project assertion.

[rc.21](../../docs/MIXER_ROUTE_REVERSAL.md) replaces a plain bus only when the requested direction conflicts with a connected path. Input fades carry the transition. The old output retires after those fades and the mixer retains the existing cleanup mechanism.

[rc.20](../../docs/PROJECT_OPEN.md) takes the explicit project ID before any asynchronous read and skips the shared last-ID lookup for explicit opens and starts with restore disabled. The existing full editor reset and recovery checks remain in place.

Updates check a clean project's IndexedDB key without copying media. Edited tabs pass the selection only after a successful save and a second identity and revision check. The ten transfer tests passed on Chrome with explicit input profiles and unchanged runtime budgets.

Offline confirmation checks the cached document and required entry assets, then reads back fresh cache writes. The worker keeps three concurrent reads at most per backfill batch. Chrome passed missing-shell recovery and the first-visit offline test.

The two fallback requests resolve against the worker registration scope explicitly. The navigation tests cover both HTTP 404 and 500 before reconnecting and loading the last good page.

The rc.19 operator check keeps four bounded requests, performs hashing outside Studio and limits each response to the exact expected size. The global timeout increases to seven minutes for the larger set. No changes to runtime download concurrency.

The phone mixer keeps the background stationary and shortens the drawer and overlay transitions together. [Touch emulation at 8 and 128 tracks](../../docs/evidence/discovery/CAPACITY.md#phone-mixer-after-the-motion-change) measured 230 ms to dismiss in both cases. Other drawers keep their original behavior.

The public instrument comparison defers its component and uses stored waveform peaks with a single active audition. Vault filters use a static normalized index. Controls share the existing pack loader and installed-file verification.

The Palm Room face shares the lazy pad component. Hits reuse the existing mapped voices with a 16-voice cap. The compact layout exposes eight 44-pixel pads on short phones and transient notices avoid the bottom actions.

**[Stereo export ceiling · rc.16](../../docs/TRUE_PEAK.md)** — Use an isolated, cancellable worker, preserve the original rendered buffer and remeasure both channels after linked gain. Avoid simultaneous peak normalization and limiting. Release the worker on failure or cancellation.

**[Winds, installation and pitch editing · rc.15](../../docs/WIND_INSTRUMENTS.md)** — Use two constrained or four desktop slots with a separate encoded budget. Preserve a verified prefix on cancellation. Retry a failed fetch once before headers and validate every delivered byte. Normalize master values during migration.

**[Cabinet responses and vocal cleanup · rc.14](../../docs/CABINET.md)** — Respect sample boundaries, disconnect convolution nodes, bound imported impulses and process vocal takes in the existing worker. Group output controls. Fit against the measured pane until the user selects a zoom.

**[Bowed strings · rc.13](../../docs/BOWED_INSTRUMENTS.md)** — Load one selected bank at a time. The existing hash cache, owned project media and compact mapping path avoid preloading the orchestra or converting every note into a new file.

**[Glide, rhythm and lossless mixdown · rc.12](../../docs/BASS_AND_EXPORT.md)** — Share the pitch scheduler and queue a single PCM batch per worker acknowledgment. Preserve the compressed chunks only. Wrap the export controls and check focus at both narrow sizes.

**[Recording and reversible editing · rc.11](../../docs/PCM_RECORDING.md)** — Eight reusable PCM blocks bound in-flight recording data, with a 48 MiB PCM take guard and explicit input failure. Freezing removes scheduled MIDI work until thaw or fresh input.

**[Recorded bass and guitar · rc.10](../../docs/FRETTED_INSTRUMENTS.md)** — Small, hashed recording subsets use the existing decoder and instrument caps. The browser can release the fretboard when no fretted track is selected.

**[Ninja Audio Engine 2.0 · rc.9](../../docs/ENGINE_2.md)** — Bounded frame dispatch replaces block-start dispatch. Reuse decoded project samples with reference counts, separate encoded and decoded idle limits and least-recently-used eviction.

**[Reference sessions · rc.8](../../docs/REFERENCE_SESSIONS.md)** — Load individual project files only on request. Stop playback of a reference on collapse and abort in-flight transfers on close.

**[Recorded mixes · rc.7](../../docs/INSTRUMENT_MIXES.md)** — Limit response reads to visible inserts on the common ticker. Fetch a single six-second excerpt on request and dispose it on cancellation or close.

**[Forge Room · rc.6](../../docs/FORGE_ROOM.md)** — Use a dedicated pack cache, sequential decode, transfer cancellation at file boundaries and existing decoded and encoded budgets.

**[Time stretch and local song forms · rc.5](../../docs/STRETCH_AND_FORM.md)** — Offset and reverse are applied before worker dispatch. Worker termination, abort checks and preview URL revocation bound ownership. Reopening requires only the ordinary WAV path.

**[4.6 rc.4](../../docs/CLIP_AND_SIDECHAIN.md)** — Use native detector and region gain graphs. Retire the key analyser after idle and preserve the existing unedited loop optimization.

**[4.6 rc.3](../../docs/LOCAL_VERSIONS.md)** — Compare revisions before writing blobs, keep fingerprints outside IDB, cache only committed writes. Render two chorus bars for genre previews. The full collection is opt-in for QA.

**[4.6 rc.2](../../docs/SHOGUN_GRAND.md)** — Shared audio context, visible-only scope, bounded per-file piano preparation and explicit offline transfer. Bundle budget passed. No increase to decoded limits.

Parameterised the existing capacity probe without changing its default. Kept source metadata in the diagnostics chunk. The simulator now sends a single touch sequence with a hold across frames. Require a fresh native result before attributing success.

## Long mix pass

- Dense Mix retains the 80 ms request and asks for 768-frame render blocks. Fall back on rejected options. Other latency modes are unchanged.
- Dispose bypassed channel compressors and rebuild only on enable. Share mixer observation within a scroll container, detach stale strips and defer hidden controls.
- Encode WAV above three minutes from bounded sections with a shared sample timeline, history, overlap and one global peak when normalizing. Check [audio engine limitations](../../docs/AUDIO_ENGINE.md).
- Keep Afterglow recordings out of startup and service worker installation. Check length and digest before committing a requested bank. Reuse rendered samples on offline restore.
- Keep the Safari control outside the app. Require a trusted click even after splitting driver touch actions. Compare actual device tests separately.

## Production audio clock · December 17

Vite now groups the native context bootstrap and latency reader with Tone. Production Chromium and Firefox reported one open context during playback. Mobile WebKit kept the same single clock through suspension and resume.

## Early offline failure

Both application startup and editor recovery share the same bounded, user-initiated refresh. Mobile WebKit 26.4 passed a cold retry and second offline reopen after the initial cache request was held and the network disconnected. The Chromium static suite also requires a fresh App fetch on retry.

## December 17 · runtime cleanup

The last visible track meter reader now detaches the stereo observation graph. A new reader recreates it on demand. The project clip history keeps its independent tap. Audio context changes, page restoration and visibility changes restore access to the user's enable gesture during a stalled session. Retrying uses the same audio context and transport. A failed attempt displays a retryable error.

The optional transcription tool now consumes successive activation windows without concatenating all frame predictions. Storage for emitted events and MIDI still grows with detected note count. See [measured coverage](../../docs/PERFORMANCE_BENCHMARKS.md).

## First-visit offline recovery

Removed the Cache Storage shortcut from manual recovery. Recheck the loaded page's startup links when the user chooses Check startup files. This work runs only on request in the error panel. A production regression now puts the missing URL back into isolated Cache Storage before retrying.

Only the active worker fills missing, validated editor JavaScript and CSS in batches of three. The installer drains one response at a time. The unit fixture blocked all writes and measured three in flight. Chromium recovered a saved song after the BasicStudio import failed. Keep physical iPhone testing separate.

## iPhone control labels

Suppress selection and the WebKit callout on buttons and nested label spans. Keep selection on project name inputs. Test the actual starter label and a trusted tap, and retain the separate Apple runtime checks.

## Dense Mix

Request 80 ms only with explicit selection in Settings. Low, Balanced and Playback remain available. Apply after saving and reloading to preserve a single live clock. Confirm baseLatency on the test device.

## Offline recovery

Bundle the small confirmation dialog with the Studio header so users can review a backup on the first offline import. Extend the compact-backup test to exercise the file chooser and summary while disconnected.

## Sustained loop follow-up

The first ten-minute Playback run still missed two complete spectra. Exact-duration regions can now keep the same source across seams, with transport-renewed finite stops. Pause and seek release scheduled sources. A shared start listener resumes inside regions and detaches with the last region. Measure scheduler continuity separately from output underruns.

## Playback and onboarding

Request the saved browser latency hint before Tone initialization, reuse decoded media, schedule one native source per region start, prime automated sends and reuse meter arrays. Record glitch timing and mixer state in the opt-in benchmark. Settle onboarding scroll and use native touch actions in Simulator. Retain strict zero-underrun and trusted input assertions. Roll back by reverting these source changes. No migration or automatic reload.

### Skip the landing preview on direct launches

Hide only the server-generated landing snapshot on the Studio path before initial layout. Its lazy image need never load there. The first-visit browser regression checks the request list both online and offline.

## December 15 · Recovery and render cost

Split Advanced panels at their use sites and check the active worker cache after startup. Offer a manual retry on module failure, preserving site storage. Dry tracks now attach sends and feedback on demand. A single biquad and pan/volume stage replace redundant per-strip nodes. Defer unseen mixer controls. Long native synth renders enqueue 12-second note batches on the same offline clock. [Measurement limits](../../docs/STUDIO_STRESS.md) include a nonzero glitch count. [Compact export](../../docs/PORTABLE_BACKUP.md) limits duplicated media in optional portable files.

## December 14, 2026 · Ninja Producer

The [Producer panel](../../docs/NINJA_PRODUCER.md) is a lazy module. Analysis transfers copied PCM to a disposable worker and retains one rendered channel at a time for analysis. A/B uses two short excerpts, a shared monitor trim and Studio's live audition context. Native bounces now honor bounded linear fader and pan automation. Deterministic per-hit noise reduces unintended A/B changes.

Keep the selected editor when applying new parts so offline acceptance avoids a lazy instrument import. The WebKit reproduction passed after this change, including preset review, acceptance, undo and redo. A single history entry restores mixer settings, automation and changed project fields. Split proposals retain source audio and estimate the size of a portable backup before acceptance.

An export now caches the encoded form of an immutable Blob for its lifetime. Import and duplication keep matching same-track regions together under a fresh project-owned key. The split estimate uses the writer's v2 envelope and UTF-8 project details. No data migration is needed. See the [benchmark results](../../docs/PERFORMANCE_BENCHMARKS.md) for the build budget, original signal fixtures, visual workload and browser coverage.

## December 13, 2026 · Metronome collision

The fallback metronome now coalesces starts at the same output frame, preserves the beat count and ignores a retired callback after a new schedule takes over. Overdue ticks use five milliseconds of scheduling margin. The normal scheduled time and AudioWorklet path are preserved. The collision test in `audio-continuity.spec.ts` failed before the change and passed after it. Two separate 12-cycle lifecycle checks also passed.

## December 13, 2026 · Sound Vault

Fetch a pinned 338,953-byte catalog when the catalog dialog opens and draw 48 stored peaks per selected recording. Render at most 32 results. Use up to two file transfers, one recorded preview decode, and at most eight recent WAV blobs totaling 24 MiB. The 30-second timeout measures inactivity. Changing a selection or project, stopping a preview, cancelling, and closing revoke stale work. Add captures the playhead before fetching. Projects own the original verified bytes independently of cache eviction.

Native Base64 encoding and decoding eliminate the intermediate binary string where available. The fallback now yields every 512 KiB on export. No data migration or new dependency. See [the measurements](../../docs/PERFORMANCE_BENCHMARKS.md) and [release checks](../../docs/RELEASE_CHECKLIST.md).

## December 12, 2026 · Save and unload

All four manual save entry points now acknowledge only a successfully written current revision. Failure leaves recovery active. A project change cancels live and pending previews and drops old voice IDs, microphone tokens and plug-in targets. Undo restores affected targets. Track effect disposal detaches only its own input from the shared constant. Regressions live in `manual-save-autosave.spec.ts` and `audio-project-lifecycle.spec.ts`. The built save probe recorded one project write, zero media writes and no repeat over three timer ticks.

## Review and mixer changes

Dojo Sessions loads on demand. Fingerprinting reuses the storage worker path and the project import guard. Desktop editor windows share a scoped stacking layer, with foreground and audio controls available between edits. Group and auxiliary metering reuses the shared visual ticker and allocates native observation taps only for visible strips.

## Studio workspace interaction and payload

Desktop split handles update panel dimensions during pointer input and persist a single preference change on release. Keyboard steps update the same bounded values. Mix Chamber replaces the inline mixer while open and reuses its controls and existing audio graph. The command palette, mixer, mastering, and phone task controls are split into demand-loaded chunks. Timeline colors use track color where a clip has no explicit color, with the existing waveform peak cache.

Phone task controls keep the transport in reach throughout the focused recording, instrument, beat, effects, MIDI, mixing, and export flows. The 320 px test checks 44 px task targets and native scrolling into the Effects Rack.

## Trap Starter gain staging

The demo starts with separate drum, bass, keys and lead fader levels and uses the Clean preset. Its master makeup is 0 dB and master soft clipping is off. A follow-up lowered the demo master fader from 0.82 to 0.66 after a browser oversample measured a −0.95 dB peak. The change gives the synthesized drum noise more peak margin and applies when a new copy is loaded. [Audio measurements](../../docs/PERFORMANCE_BENCHMARKS.md#trap-starter-and-true-peak-validation)

## Mixing and production

The dry compressor branch uses the same lookahead length as the compensation plan. Mixer changes reuse the existing route fades. The reference audition retains at most 12 seconds per source. See the [production measurements](../../docs/PERFORMANCE_BENCHMARKS.md#mixing-and-production-measurements) for generated signal and worker evidence.

## Previous-release static assets

The release rehearsal opened the older Settings dialog after the worker changed. The browser had never requested the panel before the switch. The new host served the retained file, and the tab kept its original document until its own update click. [Cold-panel browser result](C:/Dev/_codex-verification/studio-release-followups/cold-panel-browser-result.json)

Replit now copies the previous assets after its final Vite build. The PR #10 recovery can reconstruct all 71 fingerprinted files from the pinned source. Tests cover recovery from an incomplete publication, tampered archived bytes, and retention across a same-build republication.

## Firefox audio startup

Studio checks native listener and ramp capabilities before initializing Tone. The compatibility path owns one zero-valued source at the master input, with teardown alongside the other master nodes. The built playback regression checks that a playing project reaches the master.

## Service worker upgrades

The Effects Rack now loads with the instrument inspector. The built Studio startup budget check measured 372.76 kB compressed against its 380.00 kB limit. Previous-build script retention is bounded to one cached generation.

## Mixer reliability

Native gain ramps retire superseded edges and processing branches. Fixed compressor delay aligns parallel paths at each summing point. Range bounces encode a view of the requested frames after warming the inserts and trimming common delay. [Measurements](../../docs/PERFORMANCE_BENCHMARKS.md#mixer-transitions-delay-and-range-state)

## Bus processing

Configured buses reuse their input, fader and pan across settings edits. Insert ownership follows the enabled chain and a send owns one native gain node. The transport hook lives only while the current graph has automation. Projects without custom buses retain the direct route. The mixer loads with its panel and the advanced settings load when first opened. [Audio engine](../../docs/AUDIO_ENGINE.md#custom-mixer-routing)

## Custom mixer routing

The live mixer only allocates dedicated gain and pan nodes for custom buses and a gain node for each active custom send. Legacy projects use the direct path. Offline stems render only the tracks and connected buses that feed the selected stem. [Audio engine](../../docs/AUDIO_ENGINE.md#custom-mixer-routing)

## Multitrack arrangement and input

Split clips reuse the original media key and share one decode per live source orientation. The waveform cache derives multiple resolutions from that source and the drum editor limits visible steps to one bank. The microphone meter uses a muted renderer graph, with independent explicit monitoring. [Audio engine](../../docs/AUDIO_ENGINE.md)

## Renderer memory and mobile emulation

Browser background tasks replaced nested timer yields where prioritized scheduling is supported. The timer fallback retains cancellation. Silent history updates sequence state without voice or region-list allocations, and fixed groove outcomes skip random draws. Dense median export fell from 18.806 s to 4.724 s under 4× CPU emulation. Whole-renderer peak stayed near 220 MiB and WAVs matched byte for byte. [Benchmark and scope](../../docs/PERFORMANCE_BENCHMARKS.md#renderer-memory-and-mobile-emulation)

## Dense-history range exports

Bounded parent-note sort batches and incremental hit and release scheduling lowered the median longest sort call from 703.6 ms to 0.7 ms. Time-budgeted yields lowered the median longest planning task from 706.4 ms to 9.2 ms. Median observed additional JS heap fell from 130.56 MiB to 29.63 MiB, with identical WAV bytes and the same sample-source count. [Benchmark and scope](../../docs/PERFORMANCE_BENCHMARKS.md#dense-history-range-exports)

## Range-export round-robin state

Custom and loop ranges reuse full-export event ordering and sampler region checks to carry forward round-robin counters and articulation state. History advances those counters without creating sources. The PCM regressions compare both range modes to the full WAV and cover overlapping retriggers whose parent was outside the range. [Performance benchmarks](../../docs/PERFORMANCE_BENCHMARKS.md)

## Mapped retrigger ordering

Tone's existing audio-clock tick drains mapped hits after publishing the current transport anchors. Stop, Panic, schedule removal, instrument replacement and seeks retire pending work. Pause preserves hits before its effective boundary, and releases from a continuous playback pass still cross loop wraps. The full release gate, including the ten-minute built playback test, passed. [Audio engine](../../docs/AUDIO_ENGINE.md) · [Release checklist](../../docs/RELEASE_CHECKLIST.md)

## Next-generation audio

Fractional arrangement events retain their timing on the shared clock. Mapped voices bound sustain and release sources and share zone selection with native offline export. The Chromium fixtures verified stereo output, sample layers, switches, pedal and bend, choking, and zero active sources after Panic. [Performance benchmarks](../../docs/PERFORMANCE_BENCHMARKS.md)

## 2026-12-08 · Remaining workspace dependency patches

Orval 8.52.0 removed the unused TypeDoc dependency path. esbuild and its TypeScript runner, Fast Copy, Tailwind Typography's selector parser and Babel resolved to patched releases. Both dependency audits report zero advisories. The generated health API passed client, query hook and schema compatibility checks. The full release gate passed with all seven built browser cases, including ten minutes of playback with transport and mixer responsiveness checks. See [Security](../../docs/SECURITY.md) and the [release checklist](../../docs/RELEASE_CHECKLIST.md).

## 2026-12-08 · Workspace dependency patches

Updated Orval, cross-spawn and the affected high-severity dependency paths. Two OpenAPI generation runs produced identical output. That candidate's workspace audit reported four moderate and two low findings. Its production-only audit reported zero findings. The full release gate passed, including the ten-minute built playback test. See [Security](../../docs/SECURITY.md) and the [release checklist](../../docs/RELEASE_CHECKLIST.md).

## 2026-12-08 · Production dependency patches

Updated the production Zod paths to 4.6.6 and the existing parser overrides to body-parser 2.4.0 and qs 6.16.1. The frozen install, API code generation with identical output, and a local Drizzle schema probe passed. The production-only audit reports zero advisories and the full workspace audit reports 77. The full release gate passed, including the built ten-minute playback test. See [Security](../../docs/SECURITY.md) and [Release verification](../../docs/RELEASE_CHECKLIST.md).

## 2026-12-08 · Studio route teardown

The transport provider revokes pending playback and recording, aborts preparation waits, clears its arrangement schedules and count-in, cancels recorders, and hard-stops the shared engine when the route unmounts. Reopening Studio starts with idle transport and prepares fresh schedules. Unfinished takes still cancel on exit. The project and completed takes stay available on re-entry. The full release gate and built ten-minute playback check passed. See [release verification](../../docs/RELEASE_CHECKLIST.md).

## 2026-12-08 · Reliability foundations

Stop clears count-in timers and stops playback before a vocal finalization can finish. The original track and project revision own the take commit. The recorder captures duration when Stop is requested, and Stop restores the project metronome after an interrupted count-in.

Project audio fingerprints queue one uncached digest at a time. Successful digests still share a per-Blob cache. A failed digest can retry and a timed-out worker is retired before falling back. Browser regression observed one full-buffer read at a time for eight distinct fingerprints, corrected retry, and preserved three existing IndexedDB workflow checks.

Export reports loading and native mixing as indeterminate and encoding as measured progress. Native mixing may finish after Cancel, and its in-flight result is discarded before encoding or delivery. See [release verification](../../docs/RELEASE_CHECKLIST.md).

All 14 focused browser regressions and the six built static workflow checks passed. The candidate completed the opt-in ten-minute static playback check. The combined development run required focused reruns for three cases and identified the route-exit defect addressed above. See [current benchmarks](../../docs/PERFORMANCE_BENCHMARKS.md).

## 2026-10-27 - Lifecycle-aware SIGINT fixture readiness

Reporter regression supervision now waits for the actual `interrupt-ready` event or rejects on child error/exit, with bounded stdout/stderr diagnostics. A 20-second outer readiness budget covers the unchanged 15-second runner budget plus launch allowance; a dead child fails immediately. The test still requires successful SIGINT delivery, exit code 130 with no terminating signal, completed teardown and a JSON report. It does not skip failures or accept a successful exit for an interrupted run.

Six synthetic lifecycle checks cover delayed readiness, early child exit, exit before inherited pipes close, spawn failure, a stale ready marker on a dead child and timeout with bounded diagnostics. A dedicated exit-without-close regression failed before the helper was corrected to settle immediately on exit. Capture streams are destroyed during disposal. The supported local reporter suite reports 13 passed and the one unchanged Windows SIGINT exclusion; Linux signal and full release acceptance remain pending hosted CI. No application code, dependency, credentials, provider, deployment or production data changes are included.

## 2026-10-27 — Credible public entry and safe isolated QA

The public entry now presents the real Basic workspace, clearer free/no-account messaging, six existing capabilities with Lucide icons, accessible keyboard launch and tutorial disclosure, an owned feedback destination, local licensed typography and visible 44px landing controls. Audio/DSP, free-product rules, project formats, modes, lessons and DAW control layout are unchanged. The real preview asset is `public/images/studio-workspace.png`; bundled font licensing is in `public/fonts/Inter-LICENSE.txt`.

Validation: four new public-entry browser tests passed on 2026-10-27; frontend TypeScript passed; 52 existing storage import/delete VM cases passed. Client/SSR/prerender build results and hashes are recorded in the final local source manifest under workspace `evidence/quality-oct27/public-companions/`. Before/after desktop/mobile screenshots were inspected. The first browser font assertion failed because it checked before the lazy route's font was loaded; the final test waits for a loaded Inter FontFace and rejects Google-font resource requests. No audio throughput, latency or memory-improvement claim is made. No install, provider/account action, database change, commit or deployment occurred.

## 2026-10-19 - Post-merge dependency setup only

Removed automatic database push from `scripts/post-merge.sh`, retained `pnpm install --frozen-lockfile` and failure propagation, added `test:post-merge` plus the dependency-free actual-hook fixture, and documented target/backup/write-pause/approval requirements in `docs/POST_MERGE_DATABASE_SAFETY.md`. Candidate native checks passed 2/2: exact single frozen-install call and install failure stopping at 23. The preserved baseline fails on its blocked push attempt (97). Only fake pnpm ran; no installation, database/provider access or audio playback occurred. The existing full release gate and manual audio checklist were not rerun for this source-only hook change, and no new audio-performance claim is made.

## 2026-10-19 - Reject malformed core project imports

Both summary and parse now reject malformed core project data before embedded
audio decoding. Legacy v1/v2 imports, absent legacy clip arrays, portable and
project-only sample references, custom roots and missing-source recovery remain
covered by unchanged compatibility fixtures. No invalid import is repaired by
silently dropping its notes or clips.

`node --experimental-vm-modules --test scripts/storage-import-validation.test.mjs`
passed 48 tests under Node 24.16.0. Tests execute actual storage, migration and
validation source; they substitute unrelated diagnostics/branding and an IDB
boundary that rejects unexpected access. Invalid cases assert zero database
calls and zero base64 decoding; existing JSON roundtrip and migration fixtures
also run unchanged. Actual default/all eight demo data factories round-trip,
and cross-track clip ID reuse and blank sample names stay compatible. The same
final tests fail 35 cases against baseline code while 13 compatibility cases
pass. A Node 20 fallback uses the existing TypeScript dependency
but was not executed here. No dependency was acquired and no real DB was opened.

Full build/typecheck, full test:unit, browser/production release gates, preview
and the required manual audio/performance checklist remain unexecuted because
matching installed dependencies are unavailable. Native tests do not prove
React rendering, real IndexedDB, audio, memory or production acceptance.
No measured performance improvement is claimed.

## 2026-10-19 - Preserve media across project deletion

Deletion now joins the persistence FIFO, retains media referenced by the
pending recovery draft, and clears deleted-blob fingerprints only after the
transaction commits. Saving a still-active deleted project can therefore write
its unchanged media again. Unreferenced namespaced blobs are still removed;
other projects' blobs are preserved. Failed deletion leaves the cache intact.

`node --experimental-vm-modules --test scripts/storage-delete.test.mjs` passed
4/4 tests under Node 24.16.0 without dependency acquisition or real database
writes. The tests load actual TypeScript storage/migration modules, substitute
an in-memory staged transaction adapter and content-based hashing, and are
included after the existing `test:unit` suite. Twenty-five existing pure source
assertions also passed separately. Full build, full unit/browser release gates,
preview and the required manual audio/performance checklist remain unverified
because available installed dependencies do not match the tracked lockfile.
No audio or visual performance improvement is claimed.

CI uses Node 24. For older runtimes without native TypeScript stripping, the
regression harness uses the already-declared TypeScript devDependency; that
fallback has not been executed in this pass. No Node/runtime setting changed.

## 2026-10-02 - Trustworthy release gates

The reporter logs each attempt but derives its final decision from
Playwright's `FullResult`. Only Windows arms an unreferenced five-second exit
fallback in `onExit`; runner failure codes and global errors stay nonzero.
Browserless fixtures prove retry recovery with a later delayed test,
exhaustion, global setup failure, expected-failure policy, fail-on-flaky,
POSIX SIGINT, and Windows fallback timing/status semantics. Delayed global
teardown and a second JSON reporter must finish in the recovered-retry case.

`pnpm verify:release` combines existing typecheck, 73 unit tests, production
workspace builds, select-value and bundle-budget guards, full development browser
coverage, and separate built static route/save/export/restore verification.
The workflow checks out the exact PR head and saves HTML/trace evidence.
Independent loopback ports and fresh browser contexts keep test data isolated.

Local isolated Linux `CI=true pnpm verify:release` passed: all workspace
typechecks/builds, 73/73 unit tests, 8/8 reporter regressions, select-value and
bundle guards. The full development browser run resolved 89 tests: 83 expected,
one recovered sample-preview timing failure, and five explicit skips. All
later tests and HTML reporting completed. Static verification passed 4/4
active cases, with the optional ten-minute soak skipped: direct `/` and
`/studio`, reloads, built network scripts, no runtime/asset errors, demo/preset
startup, and actual save/JSON/WAV/export/restore. Blob AudioWorklet scripts
remain enabled and are distinct from network-loaded asset requests.

Windows checks passed: workspace typecheck, 73 unit tests, 7 reporter cases
(the real POSIX SIGINT case is Linux-only), studio client/SSR/prerender build,
select values, bundle budgets, and the portable factory-integrity assertions.
Landing JS is 75.21 kB gzip, initial studio JS 353.48 kB, shared CSS 23.53 kB,
and the largest lazy chunk 58.39 kB; these match the prior recorded baseline.

Product runtime code, audio ownership, dependencies, and database schema are
unchanged. Automated coverage exercised Enable Audio, Play/Stop/Panic,
demo/import, save/load, JSON/WAV exports, mixer controls, and replacement/audio
ownership. No new ten-minute soak, hardware microphone/MIDI, heap profile,
hidden-panel animation profile, subjective listening, or manual desktop
acceptance was performed for this tooling change. Publication and deployed
route acceptance remain unverified; no new latency/memory improvement is claimed.

## 2026-09-12 — Basic/Advanced and integrated learning

- Added a lazy Basic workspace with drum/note grids, editable starter ideas,
  clip/bar selection, simple sound/volume controls, fixed-source repetition,
  guarded undo, and save/export actions using the existing store and engine.
- Kept the full Advanced workspace and all project data. Both views work with
  the same transport provider. Mode/tutor choices persist independently.
- Added a lazy nonmodal seven-lesson tutor with explicit on/off, back/next,
  restart, task navigation, and truthful audio/edit feedback. It subscribes
  only to low-frequency state and cleans up its event listener on unmount.
- Introduced both versions and the optional tutor in welcome and the landing
  page; updated Settings, Footer, quick start, and the practice library.
- Simplified Basic transport and export labels. Kept Stop/Panic accessible and
  provided real WAV/MP3 and full project backup downloads. Additional export
  formats remain available behind a disclosure.
- Added **Open project backup (JSON)** directly to Load, using the existing
  import review and project-preservation path. A production roundtrip downloads
  the backup, restores it through Load, reloads, and compares exported music.
- Preserved current work before welcome template replacement. Protected native
  keyboard activation and dialog focus from global transport shortcuts.
- Restricted whole-clip Delete/Backspace shortcuts to Advanced, protecting
  Basic grid edits. Phone tutor lessons offer Basic practice when they require
  note grids or the arrangement tools absent from the Advanced phone layout.
- Added exact-path LF handling for the pinned factory license on Windows;
  the normalized license bytes equal HEAD and the existing manifest hash.
- Excluded generated test downloads/reports from development watching to avoid
  locked-WAV `EBUSY` crashes, and disabled Replit dev plugins for empty REPL_ID.

Primary source: App.tsx, BasicStudio.tsx, GuidedTutor.tsx, Header.tsx,
TransportBar.tsx, HelpDialog.tsx, SettingsModal.tsx, LessonsPanel.tsx, Footer.tsx,
LandingPage.tsx, lib/settings.ts, and lib/learning/basicWorkflow.ts. New tests
cover preservation, alignment, linear repetition, undo, onboarding, tutor
persistence, phone layout, live playback, and real production downloads.
Legacy Advanced UI tests now request that version explicitly. Startup test
setup uses its fresh browser context without deleting a live IndexedDB database.
The 73-unit suite and full browser suite (82 passed, three opt-in skips) pass.
After the final refinements, three keyboard/phone regressions and the production
backup roundtrip pass on the final build. The full root build also passes.
Production checks pass for real downloads/save/load and ten minutes of playback
with 20 responsive version/mixer checks. See PERF_BASELINE.md for test boundaries.

Before: a largely full-control Beginner screen plus modal help. After: a
five-task Basic workflow with optional in-place lessons and one-click access
to Advanced. The guide adds no scheduling loop or audio owner. Detailed test
results and device limitations are in PERF_BASELINE.md; user instructions are
in BASIC_ADVANCED_GUIDE.md.

## 2026-09-12 — Factory and custom instrument expansion (4.5.0)

Added Steinway B Grand, French Harpsichord, Chapel Pipe Organ, Concert Marimba,
and Orchestral Glockenspiel from the pinned CC0 VCSL source. The library now
contains 39 melodic presets and 12 sampled instruments with 62 original WAV
zones. Hash, format, provenance, pitch, decode-budget, and lazy-request tests
cover the additions. No account, billing, ads, paid gates, or new dependency.

The new Custom Instrument controls open the existing lazy sample import dialog
for upload, name, trim, and source-note selection. Creating an instrument saves
one source Blob and a pitched track; the keyboard/piano roll/MIDI/QWERTY reuse
that recording across octaves. Selected sources prepare after audio unlock.
Project samples can also replace another melodic track. Current custom/factory
names appear in the mixer; inapplicable custom decay/sustain/glide knobs are
hidden. Attack/release, filters, mixer and effects continue to work.

Native source disposal and decode ownership protect Stop, Panic, preset changes,
relinks, track deletion and project replacement. Schema v7, Save As, JSON,
drafts, native WAV/MP3, missing-source recovery and scoped pack Undo preserve
the same custom instrument. DAW-pack readmes retain missing-source warnings.

Files: `src/components/{SampleInstrumentPanel,SamplePreviewDialog,ChannelStrip,
MelodicParams,MobileStudio,LeftBrowser,PresetBrowser,PluginBrowser,SoundLibraryPanel}.tsx`,
`src/App.tsx`, `src/{store,types}.ts`, `src/lib/audio/{engine,voices,export,
sampleInstrumentVoice,sampleInstrumentDecode,missingSampleRecovery}.ts`,
`src/lib/storage/{db,migrate}.ts`, `src/lib/creative/packSketch.ts`, factory
catalog/presets/assets/provenance/fetcher, unit/browser tests, user guide,
READMEs, release notes, About, Landing, Press, and these performance documents.

Verification on Windows with Node 24, pnpm 10.34.5, installed Chrome:

| Check | Result |
| --- | --- |
| `pnpm install --frozen-lockfile` | Pass; repository requires pnpm instead of npm |
| Root `pnpm run build` with `PORT=5173`, `BASE_PATH=/` | Pass across workspace |
| Studio `typecheck`, `build` (client/SSR/prerender) | Pass |
| Studio `test:unit` | 62/62 pass |
| Studio `test` (port 5184, installed Chrome) | 74 pass, one existing opt-in-worklet skip, 75 resolved |
| Final UI/source-selector/mixer tests (port 5188) | 6/6 pass after keyboard-event guard and accurate factory mixer labels |
| Studio `test:bundle`, `test:select-values` | Pass; no empty Radix options |
| Lint | No lint script exists; TypeScript and select guard run |
| Studio `serve --port 5186 --strictPort` | Production preview starts; browser page/controls load with no page errors |
| `node scripts/instrument-soak.mjs` from Studio | Pass: 600.256 seconds with all five new factory instruments plus one custom track |
| `git diff --check` | Pass |

The initial frozen install needed normal Windows user access after sandbox
network failures. The root build initially lacked PORT required by the sibling
video project; supplying its existing environment settings resolved it. Initial
UI-test imports reused a server with stale HMR module identities; a fresh server
passed. One existing pack test timed out under concurrent work, then passed
isolated and in the full suite. The Vite large-chunk advisory remains. Production
first-run welcome has an existing missing-dialog-description warning; a fresh
onboarded production load has no console errors. No claim of manual listening.

Required checklist (browser automation or inspection, not human device testing):

| Scenario | Current result |
| --- | --- |
| App loads without console errors | Pass: fresh UI tests and production preview |
| Enable Audio | Pass: real-audio UI/continuity suites |
| Spacebar play/pause | Pass: production browser changes Play → Pause → Play with Space; Stop/Panic controls also exercised |
| Stop releases audio / Panic stops all audio | Pass: native custom sources fall to zero and existing continuity tests pass |
| Demo loads without freezing | Pass: startup, welcome, project replacement and dense-demo tests |
| Ten-minute playback | Pass: 600.256 seconds, 20 audible checkpoints, no page errors or crashes |
| Mixer opens during playback | Pass: 3 reopens in 399/302/231 ms without loss of output |
| Visualizer opens during playback | Pass: existing always-mounted master scope redrew at each mixer checkpoint; no separate visualizer panel added |
| Normal sample import / project save / project load | Pass: UI upload, durable source roundtrips, relinks and project replacement |
| JSON export | Pass: portable/project-only mapping, source preservation and missing-file recovery |
| WAV export | Pass: source pitch measured across octaves, missing/corrupt silence+warnings; MP3 also passes |
| Autosave skips unchanged projects | Existing hash/revision paths preserved; policy unit tests pass; unchanged-write runtime count not reprofiled |
| Hidden visual panels stop animation loops | No visual ticker changes; new panel uses readiness events only; full hidden-ticker audit not rerun |
| Repeated instrument switching does not steadily leak | Bounded decode/source and late-disposal tests pass; heap cycles with GC in the soak (not a formal long-term leak proof) |
| Repeated project replacement does not stack Transport events | Replacement/ownership browser regressions pass; custom path creates no Transport event IDs |
| Performance Mode reduces visual load | Existing ownership regression passes; reduction not quantitatively remeasured |
| Production behaves better/equal to dev | Both load correctly; production build/budget and smoke pass; no controlled comparative latency benchmark |

Ten-minute evidence: `runtime-profile/instrument-soak/result.json` (ignored
local artifact), reproduced with `node scripts/instrument-soak.mjs` from Studio.
The runner defaults to port 5182 and installed Windows Chrome; override
`STUDIO_SOAK_PORT` and `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` as needed. It opens
an isolated dev server with HMR disabled, uses real browser audio and shuts down
its own browser/server. The final UI-only label/keyboard changes were separately
verified by the six-test run and production rebuild.

Measured 11,989 heartbeat ticks, worst gap 322.2 ms, zero console/page errors,
and audio at all 20 checkpoints. Custom polyphony peaked at 5 of 32 allowed
sources. Factory cache stayed at 66,398,824 bytes, below 64 MiB, with no queued
decodes after initial loading. JS heap cycled between 39.34 and 64.77 MiB and
ended at 48.04 MiB. After Stop, level was -122.95 dB with zero custom sources;
after restarting and Panic, -120.93 dB with zero sources. This is headless
responsiveness/audio evidence, not human listening, an OS dialog observation,
or a production-versus-development performance benchmark.

Remaining risks: source pitch requires manual selection, recordings end naturally,
and resampling changes duration/timbre. Factory single-velocity sparse zones are
not a large multilayer orchestral library. The finite organ recording does not
sustain indefinitely. Many active tracks retain PCM outside the bounded caches.

Recommended next action: audition the five new presets and create an instrument
from a clean, sustained single note; select its real source pitch before recording.

## 2026-09-12 — Resonance sound-quality update

Implemented in `src/lib/audio/{soundQuality,spatialEffects,voices,master,engine,export}.ts`
and `src/lib/audio/sounds/{presets,factorySamples}.ts`: expressive harmonic plucks,
warmer electric FM keys, working sampler envelopes, native preset-family exports,
shared stereo rooms/halls and filtered delays, matched sampled output level,
and 2x track drive. Grand Piano now loads six real CC0 Kawai zones on demand.
All factory sample roots now use the correct sounding octave.

Content/provenance changes: root `scripts/fetch-vcsl-factory-samples.mjs`,
`public/samples/factory/vcsl/kawai-grand/*.wav`, `SOURCES.json`, factory README,
product READMEs/user guide, version/changelog, About, Credits, Landing, and Press.
No new environment variables, credentials, packages, schema migration, accounts,
billing, ads, or paid gates are required.

Verification (commands run from repo root unless noted):

| Command | Current result |
| --- | --- |
| `corepack pnpm install --frozen-lockfile` | Pass, unchanged dependency tree |
| `corepack pnpm typecheck` | Pass across workspace |
| `corepack pnpm --filter @workspace/studio build` | Client, SSR, prerender pass; existing large-chunk advisory remains |
| `corepack pnpm --filter @workspace/studio test:unit` | 53/53 pass |
| `corepack pnpm --filter @workspace/studio test` | 59 pass, one intentional opt-in-worklet skip, 60 resolved |
| `corepack pnpm --filter @workspace/studio test -- tests/factory-instruments.spec.ts` | 3/3 after root-pitch correction |
| `corepack pnpm --filter @workspace/studio test -- tests/sound-quality.spec.ts` | 4/4 including added full-WAV timbre/pitch check |
| `corepack pnpm --filter @workspace/studio test:bundle` | Pass; Studio initial JS 346.50 kB gzip |
| `corepack pnpm --filter @workspace/studio test:select-values` | Pass |
| `corepack pnpm audit --prod` | Two moderate `qs` advisories in API-server dependencies; not a clean audit |
| Lint | No repository script available |
| Production preview, then `node scripts/runtime-profile.mjs --mode playback10` from Studio | Pass in 618,339 ms; 5,997 ticks, 114.7 ms max heartbeat gap, zero measured silence/errors; cleanup zero active sources/events |

The opt-in worklet run initially failed a suspension test's setup: it suspended
the context while async Enable Audio was still completing. The test now waits
for the real unlocked UI state (no fake success/delay). Targeted worklet
audibility + one-click resume pass 2/2 with `VITE_STUDIO_ENABLE_AUDIO_WORKLETS=1`;
default resume + independent velocity/dampening pluck checks also pass 2/2.
Use `pnpm --filter @workspace/studio exec playwright test ... --grep ...` for
precise filtering; the script runner's extra `--` treats later flags as paths.

Before/after: generic triangle plucks now have measurable harmonic/dynamic
contrast; generic native melodic bounces now retain distinct preset families;
factory samples previously one octave high now align with displayed pitch.
Factory PCM grows by 17.79 MiB on demand; the current build remains within all
route/CSS/lazy-chunk budgets. Subjective musical improvement is not certified
by signal tests.

Current acceptance checklist (not a claim of human testing):

| Required check | September status |
| --- | --- |
| App loads; no page/console errors in affected flows | Browser regressions pass |
| Enable Audio; Stop; Panic/replay | Browser regressions pass |
| Spacebar play/pause | Historical coverage; no new dedicated keyboard test |
| Demo loads without freezing | Browser regressions pass |
| Ten-minute playback without unresponsiveness | Production soak pass; local `runtime-profile-1789191537865.json` |
| Mixer during playback | Production soak pass |
| Visualizer during playback | Historical matrix; not rerun separately |
| Normal sample import | Save/assign/relink browser regressions pass |
| Project save/load | Storage and replacement browser regressions pass |
| JSON export/import | Portable-project unit checks pass |
| WAV export | Native sampled/model/timbre/pitch tests pass; advanced FX still approximate |
| Unchanged autosave skipped | Policy unit checks pass; no new profiler scenario |
| Hidden visual panels stop animation | Unchanged; historical matrix only |
| Repeated instrument/kit switching | Rapid-switch browser and sustained cleanup pass; idle/GC heap 16.15 MiB |
| Repeated project load/unload does not stack events | Browser replacement/lifecycle tests pass |
| Performance Mode reduces visuals | Unchanged; historical matrix only |
| Production vs dev performance | Production budgets/soak and dev regressions; no controlled speedup claim |
| Subjective quality; real MIDI/mic; Safari/iOS/Android | Human/device checks still required |

Rollback: revert this sound-quality commit as a unit; there is no project-data
migration to reverse. Do not delete user projects or imported samples. Original
VCSL recordings are unmodified and reproducible from the pinned source. Saved
notes are preserved; duplicate and transpose affected sampled parts +12
semitones if intentionally preserving the old octave-high sound.

## Historical August full oversight

This pass stabilizes the existing browser DAW first, then adds performance-safe free sound/preset/extension value using the current architecture. It does not rewrite the app, redesign the interface, weaken project safety, or add monetization.

## Audio, Transport, and Lifecycle

- Consolidated all desktop/mobile/app scheduling under one `TransportProvider`.
- Prepared complete note and audio schedules before the first transport start.
- Added generation-safe serialized schedule preparation and a relevant-edit revision instead of broad project stringification.
- Moved tempo, loop, swing, metronome, and master synchronization out of desktop-only UI effects.
- Made audio unlock retry-safe and live-pad/key voice creation independent of prior playback.
- Stopped the lookahead interval when it has no events and prevented duplicate scheduler loops.
- Added full project-replacement cleanup for track voices, automation/modulation, scheduled players/events, Chop Lab, and master resources.
- Completed master-chain disposal for meters, buses, sends, processors, and watchers.
- Hardened lean drum hits with source caps, ended-source disconnection, correct gain/solo routing, and no raw-destination fallback.
- Removed redundant per-hit lean-drum AudioParam writes. A primitive settings
  cache reapplies volume, pan, mute, cutoff, and resonance only when those
  values change and is cleared on removal, promotion, and project teardown.
- Made asynchronous melodic sampled-voice replacement generation-safe and made
  custom-pad resources track-owned and disposable, so late loads cannot replace
  or revive a disposed route.
- Changed melodic and sampled-instrument replacement to build-before-swap. The
  previous playable voice remains connected until its replacement is ready,
  and sampler identity/generation checks reject every stale completion.
- Made the native lean drum voice authoritative for named kits. Kit selection
  updates recipe/timbre and per-piece bus targets on the existing graph; it does
  not construct per-piece Tone voices or rebuild/swap the track mixer.
- Resolved drum and melodic trigger callbacks against the current registered
  voice at trigger time, preventing scheduled callbacks from retaining a sampler
  that a later sound-set change disposed.
- Centralized kit, melodic preset, legacy preset, fader, and pan application in
  authoritative store actions that immediately hydrate the live engine.
- Added bounded audio-context suspension recovery to live notes, drum pads,
  previews, and vocal realization, with a silence generation that prevents
  post-Panic async work from reviving audio.
- Added a Tone/native connection compatibility layer for lean voices and native
  AudioWorklet leaves. Custom processors register on the actual Web Audio
  context; the default master remains on the proven Tone/native path while
  sampled and metronome worklets retain transparent fallback.
- Installed Tone on one browser-owned interactive `AudioContext` before any
  Studio graph is constructed. This removes standardized-audio-context's
  recursive cycle scan from live voice connections, keeps the user-gesture
  resume contract, and reuses the same context across Vite HMR.
- Made vocal monitoring transactional and recorder ownership explicit. Pending
  microphone permission, duplicate stop, project replacement, reset, Panic, and
  unmount now cancel or coalesce without attaching a take to the wrong track.
- Made Chop and Performance Mode ownership track project replacement and panel
  lifecycle without destroying an intentional in-project Chop buffer on a normal
  tab remount.
- Routed Chop Lab, sound-pack preview, and world/welcome audio through the master chain and Panic ownership.
- Removed a second full Chop PCM copy and stopped rebuilding Chop audio on every marker pointer move.
- Removed the remote Salamander piano download dependency; Grand Piano is now an immediate offline modeled piano with optional local licensed-layer hot swap.

Primary files: `src/hooks/useTransport.ts`, `src/lib/audio/engine.ts`,
`src/lib/audio/master.ts`, `src/lib/audio/toneConnection.ts`,
`src/lib/audio/toneContext.ts`,
`src/lib/audio/leanDrumVoice.ts`, `src/lib/audio/leanDrumTrackSettings.ts`,
`src/lib/audio/lookahead-scheduler.ts`, `src/lib/audio/chopEngine.ts`,
`src/lib/audio/worklet-manager.ts`, `src/lib/audio/worklet-sample-player.ts`,
`src/lib/audio/sounds/kits.ts`, `src/lib/audio/sounds/samples.ts`,
`src/lib/audio/recorder.ts`, `src/lib/worldAudio.ts`,
`src/contexts/WorldContext.tsx`, and instrument components.

## Startup, Rendering, and PWA

- Lazily loaded the Studio route so the public landing page no longer downloads the DAW.
- Split Tone.js into an audio-vendor chunk and MP3/ZIP exporters into on-demand chunks.
- Lazily loaded instrument/editor panels, mobile studio, sample preview, world picker, sound/plugin browsers, performance panels, Help, recovery, missing-sample, settings, lessons, glossary, diagnostics, share, project-info, and other dialogs.
- Stopped mounting closed dialogs and duplicate Help surfaces.
- Removed a duplicated large editor-control block from `WorldPicker`.
- Replaced a Lucide namespace import with an explicit icon map for tree shaking.
- Disabled public source maps by default with an explicit diagnostic opt-in.
- Changed the service worker to precache only the shell and runtime-cache lazy assets.
- Removed unused Next.js-only client directives from Vite UI primitives, eliminating build-report warnings.
- Added a manifest-driven bundle budget check covering landing/Studio payloads, CSS, lazy chunks, source maps, and service-worker policy.

Final bundle-budget measurements:

| Budget             |                            Final |
| ------------------ | -------------------------------: |
| Landing initial JS |    231.74 kB raw / 74.42 kB gzip |
| Studio initial JS  | 1,201.03 kB raw / 344.71 kB gzip |
| Shared CSS         |    157.23 kB raw / 23.36 kB gzip |
| Largest lazy chunk |                    58.39 kB gzip |

Primary files: `src/router.tsx`, `src/App.tsx`, `src/components/Header.tsx`, `src/components/Footer.tsx`, `src/components/LeftBrowser.tsx`, `src/components/TransportBar.tsx`, `src/components/ChannelStrip.tsx`, `public/sw.js`, and `vite.config.ts`.

## Storage, Autosave, and Export

- Advanced project storage to schema v6 while preserving `soundPackId`,
  performance state, Chop Lab Blob/state, and custom per-track `padSamples`.
  Schema-v5 projects migrate additively.
- Reject invalid and future schema versions instead of silently downgrading them.
- Preserved full audio-clip metadata in IndexedDB.
- Made portable JSON embed track clips, sample-library blobs, and Chop Lab audio.
- Made project-only import explicitly report all nonportable references and remove stale blob keys.
- Moved Blob fingerprinting outside IndexedDB transactions and serialized all
  project/draft save, duplicate, relocate, and import writes through one
  rejection-safe FIFO so transactions cannot expire or overtake one another.
- Re-keyed and re-owned library samples, timeline clips, Chop audio, and custom
  pad samples during duplicate/import, including formerly missing keys.
- Skipped unchanged blob writes and added guarded page-hide/visibility/unload draft flush.
- Replaced the disconnected millisecond/seconds autosave controls with one
  enabled flag and a bounded 15/30/60-second durable cadence. Both recovery
  drafts and lifecycle flushes re-check the live policy; legacy values migrate
  to the safe minimum instead of restoring high-frequency writes.
- Made project replacement preserve the current source first: durable projects
  are saved, transient demos receive a recovery draft, storage failure aborts,
  and recovering over a temporary demo requires explicit confirmation.
- Kept a transient recovery draft when the replacement destination is saved,
  covered the World Picker path, and made same-project Load/Restore save before
  reading so a stale IndexedDB object cannot overwrite the newest edit.
- Moved lightweight filename/download helpers out of the heavy audio exporter.
- Loaded native export logic and the MP3 encoder only when a user exports.
- Reused MP3 frame buffers and yielded during encoding to keep UI progress responsive.
- Predecoded sampled source banks before native offline graph construction. WAV
  and MP3 share the same bounded `OfflineAudioContext` render, and MP3 only
  encodes that PCM buffer; export never calls `Tone.setContext` or swaps the live
  context.
- Added exact missing-sample recovery: decode validation and durable persistence
  happen before an exact library/clip patch, guarded by project identity and
  revision so replacement projects cannot be mutated by late completions.
- Made sample preview genuinely audible, decode-gated, and project-atomic. Pad
  assignment creates a track-scoped resource routed into the native piece input,
  preserving its EQ, effects, sends, and meter; bounded master routing is used
  only when the owning route is unavailable or cannot connect, and decode
  failure returns to the named native kit. Recorded preview updates target the
  exact timeline clip while
  retaining the reusable library copy.

Primary files: `src/lib/storage/migrate.ts`, `src/lib/storage/db.ts`,
`src/lib/storage/missingSampleRecovery.ts`, `src/lib/audio/drumPadSamples.ts`,
`src/lib/audio/export.ts`, `src/components/SamplePreviewDialog.tsx`,
`src/components/MissingSamplesDialog.tsx`, `src/components/LeftBrowser.tsx`,
`src/App.tsx`, `src/components/Header.tsx`, `src/lib/export/download.ts`, and
`src/lib/audio/master-defaults.ts`.

## Sound, Preset, Pack, Extension, and Creative-Learning Expansion

The first expansion used existing offline synthesis engines. The factory phase
adds a pinned same-origin CC0 asset library while keeping all WAV files out of
the startup module graph and service-worker shell precache.

- Melodic preset count: **14 → 34**.
- Sound-pack count: **9 → 19**.
- New built-in melodic instrument extensions: **20** total across both phases, automatically registered from the new presets.
- Added presets: Neon Glass Keys, Tape Upright, Ronin Reese, Acid Circuit, Tactical 808, Koto Night, Nylon Ghost, Neon Air, Choir Shadow, Arcade Pulse, Silk Katana, Steel Kalimba, Crystal Shrine, and Shogun Brass Stab.
- Added packs: Tape Alley Sessions, Subzero Drill, Ronin Synthwave, and Temple Air.
- Added sampled presets: VCSL TX81Z Piano, Folk Harp, Vibraphone, Tanzanian Kalimba, Ocarina, and Tenor Sax Stabs.
- Added sampled packs: VCSL Neon Keys, Harp Temple, Midnight Vibes, Kalimba Circuit, Ocarina Horizon, and Tenor Alley. Their previews schedule both drums and pitched phrases against the audio clock.
- Added one expandable guide per sampled instrument: family, useful register, character, listening cue, and a concrete creative move.
- Added three Creative Practice lessons: motif variation/call-and-response, arrangement by timbre/register, and Scale Lock/Chord Mode as harmony training.
- Centralized full-recipe melodic preset and drum-kit application in the store so every browser/pad/world entry point applies and persists the same sound.
- Added catalog tests for uniqueness, safe ranges, local-only URLs, valid kit/preset references, 16-step grids, pitched preview phrases, and creative prompts.

Factory-content controls:

- 26 original PCM WAV zones, 25,236,041 bytes (24.07 MiB), from pinned VCSL commit `c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e`.
- Reproducible fetch script verifies every upstream Git blob before writing; the shipped manifest records source paths, blob IDs, byte sizes, and SHA-256 hashes.
- Factory integrity tests re-hash every asset, parse every RIFF/WAVE PCM header, validate the license, and prove every preset URL resolves to the manifest.
- Same-origin zones load only on preview/load/export; the global queue allows three concurrent decodes, de-duplicates in-flight URLs, and bounds reusable decoded PCM to 64 MiB.
- The service worker runtime-caches selected factory zones for offline reuse without eagerly downloading 24.07 MiB on installation.
- Sampled preview cancellation is generation-safe; Panic and engine disposal stop active preview tails.
- The shared native WAV/MP3 render chooses the nearest sampled root, applies playback-rate transposition and a bounded envelope, and falls back to the model only if no zone decodes.

Primary files: `src/lib/audio/sounds/factorySamples.ts`, `src/lib/audio/sounds/presets.ts`, `src/lib/audio/sounds/samples.ts`, `src/lib/audio/sounds/soundLibrary.ts`, `src/lib/audio/export.ts`, `src/lib/plugins/builtins.ts`, `src/components/PresetBrowser.tsx`, `src/components/SoundLibraryPanel.tsx`, `src/components/LessonsPanel.tsx`, `public/samples/factory/vcsl/*`, `public/sw.js`, and `scripts/fetch-vcsl-factory-samples.mjs`.

## Guided Creation, Responsive Hierarchy, and Accessibility Follow-up

- Added a lazy Creative Compass that analyzes four understandable arrangement
  foundations: Pulse, Home, Weight, and Contrast. It recommends one next move
  without scoring or judging the user's music.
- Added deterministic motif, chord, pulse, and groove recipes plus answer,
  octave-lift/half-time, and pocket variations. Every result is an ordinary,
  editable two-bar clip appended after existing material.
- Added one-click scoped undo for the latest Compass result. It removes only
  the generated clip and never rewinds unrelated user edits.
- Extended an enabled loop just enough to include each generated Compass or
  pack clip, then conditionally restored the prior loop end on Undo so the new
  idea is audible without replacing the user's arrangement.
- Added a pure Sound Pack preview-to-sketch converter. It mirrors preview
  timing, preserves tempo, applies kit/preset data, appends clips in one project
  patch, and offers **Undo Sketch** without auto-playing audio. Undo survives
  lazy browser-tab unmounts, removes only exact generated track/clip pairs,
  and restores prior sound/project metadata only when later edits have not
  superseded those generated values.
- Reconciled already-realized melodic voices and updated the persistent native
  kit selector after a pack sketch so Pack B cannot continue playing Pack A; an
  audio-enabled Play/Panic regression covers the live engine path.
- Reapplied merged preset sound parameters to realized voices and to preset
  rebuilds, so Undo restores both the persisted track and its audible ADSR,
  filter, glide, and send state.
- Corrected Scale Lock's octave-boundary quantization by comparing absolute
  neighboring MIDI candidates instead of reconstructing a circular pitch-class
  winner in the wrong octave.
- Preserved major/minor pentatonic identity, added scale-length-aware chord
  progressions and true root/fifth pulses, corrected root-relative answer
  resolution for upper roots, and rejected empty variation sources.
- Replaced the overflowing command row with compact Project, Load, Export,
  Learn, and More controls. Production measurements show no header overflow at
  600, 768, 1,024, 1,366, or 1,440 pixels.
- Added the same Creative Compass, Lessons, and Glossary access to mobile, with
  a persistent bottom **Create** action. The Compass has a bounded, scrollable
  320/390-pixel layout.
- Kept eligible PWA Install/Add-to-Home-Screen actions reachable inside the
  desktop More menu and phone menu without expanding the compact header.
- Made Beginner view the default only when no stored preference exists. Existing
  users keep their chosen UI mode and every expert control remains available.
- Prevented returning-user Help from reopening mode selection and replacing the
  active project with a demo.
- Added keyboard-correct browser tabs, live status/error announcements, a
  high-contrast brand-red text token, and reduced-motion suppression for lesson
  highlighting.

Primary files: `src/components/CreativeCompassPanel.tsx`,
`src/lib/creative/creativeCompass.ts`, `src/lib/creative/packSketch.ts`,
`src/components/Header.tsx`, `src/components/MobileStudio.tsx`,
`src/components/SoundLibraryPanel.tsx`, `src/components/HelpDialog.tsx`,
`src/components/LeftBrowser.tsx`, `src/components/StatusToast.tsx`,
`src/lib/performance/scaleUtils.ts`, `src/lib/settings.ts`, and `src/index.css`.

## MIDI, Plugins, Dependencies, and Tooling

- Corrected MIDI UTF-8/VLQ track names, lowercase/flat note parsing, MIDI range clamping, input sanitization, same-note overlap handling, retrigger ordering, BPM/range validation, and deterministic output.
- Disabled arbitrary page-origin remote WAM imports. The UI now states that remote WAMs require a future isolated host instead of advertising a nonfunctional unsafe loader.
- Preserved built-in plugin functionality and added all new local presets as extensions.
- Removed deprecated `@types/jszip`.
- Added compatible transitive dependency overrides; `pnpm audit --prod` now reports no known vulnerabilities.
- Replaced the Unix-shell preinstall guard with a cross-platform Node guard that enforces pnpm and removes conflicting root npm/yarn lockfiles.
- Added focused Node tests for MIDI, sound catalog, storage migration, and portable JSON.

Primary files: `src/lib/export/midi.ts`, `src/lib/plugins/wam-loader.ts`, `src/lib/plugins/host.ts`, `src/lib/plugins/registry.ts`, package/workspace files, `scripts/enforce-pnpm.mjs`, and `artifacts/studio/scripts/*.test.ts`.

## Verification Completed

| Check                                                       | Result                                                                              |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Frozen pnpm install                                         | Pass                                                                                |
| Root workspace typecheck                                    | Pass across four packages                                                           |
| Studio production + SSR/prerender build                     | Pass                                                                                |
| Focused unit tests                                          | 52/52 pass                                                                          |
| Select-value static guard                                   | Pass                                                                                |
| Bundle budgets                                              | Pass                                                                                |
| Playwright browser acceptance                               | 56 discovered; 55 pass plus 1 intentional default-worklet skip; exit reporter 56/56 |
| Opt-in real AudioWorklet audibility                         | 1/1 pass                                                                            |
| Production dependency audit                                 | No known vulnerabilities                                                            |
| Current exact-source production runtime matrix              | Pass; 618,582 ms with zero console/page errors                                       |
| Current exact-source ten-minute playback/Panic/cleanup gate | Pass; 5,997 ticks, 123.1 ms max gap, 0 ms silence, zero active sources/events        |
| Diff whitespace validation                                  | Pass before documentation update; rerun at handoff                                  |
| Factory sample integrity                                    | 26/26 hashes and PCM headers pass; license/manifest/preset links pass               |
| Factory browser path                                        | 4/4 zones, max 3 concurrent, guide/preview/load and sampled WAV pass                |

## Required Manual Checklist Status

| Acceptance item                                          | Status                                                                  |
| -------------------------------------------------------- | ----------------------------------------------------------------------- |
| App load, no console/page errors                         | Automated pass                                                          |
| Enable Audio, spacebar play/pause, Stop, Panic           | Automated pass                                                          |
| Demo load and short-path playback/replay                 | Automated browser pass                                                  |
| Ten-minute playback on current exact source              | Automated production-preview pass                                      |
| Mixer/visualizer during playback                         | Automated pass                                                          |
| Normal and large sample import responsiveness            | Automated pass                                                          |
| Project save/load and unchanged autosave behavior        | Automated pass                                                          |
| JSON export/import                                       | Automated pass                                                          |
| WAV export                                               | Automated pass for default/demo projects and a sampled tenor-sax preset |
| Repeated preset and project replacement cleanup          | Automated pass                                                          |
| Performance Mode reduction                               | Automated pass                                                          |
| Service-worker update/cache path                         | Automated production-preview pass                                       |
| Audible sound-quality review                             | Human check required                                                    |
| Real microphone and MIDI device                          | Hardware check required                                                 |
| Safari/iOS, Android, low-memory hardware                 | Device check required                                                   |
| Factory instrument request/decode/export path            | Automated pass                                                          |
| Very long/dense sampled export                           | Remaining product/performance work                                      |
| Audible continuity through rapid kit/preset/pack changes | Automated signal/continuity pass; human listening check still required  |

## Rollback Notes

- Project schema changes are additive for current data, but future-version imports intentionally fail closed.
- Schema v6 adds `padSamples`; rollback to a schema-v5 reader would ignore that
  custom-pad state even though the original library/clip data remains intact.
- Remote WAM loading can only be restored after an isolated host exists; reverting to page-origin dynamic import would reintroduce the security issue.
- The audio scheduling ownership change should be reverted as a unit with its `TransportProvider` wiring, not piecemeal.
- Melodic build-before-swap, the persistent native kit selector, Panic
  generations, and project-revision fences form one continuity contract;
  reverting only one can restore the silent-after-sound-set race.
- New presets/packs are data additions using existing engines and can be removed without migrating saved projects; unknown preset IDs already fall back safely.
- Factory assets are additive static files. Remove their preset definitions and packs before deleting files; retained saved preset IDs will still fail safely to the normal model.
- Keep the service-worker factory-path exception and cache-budget changes together. Removing only one can either break offline reuse or accidentally broaden sample caching.

## The Dojo and Never Lose the Jam

- Evolved Creative Compass into **The Dojo** without replacing its lazy chunk,
  pure recipe engine, editable clips, or scoped Undo contract.
- Added Teach, Surprise, and Quiet guidance levels. The local deterministic
  session reads the current project's foundations and changes its explanation,
  creative constraint, target, and recipe without mutating the arrangement.
- Added a bounded retrospective performance buffer at the successful live-audio
  trigger boundary. One-shot notes, held notes, chords, drums, MIDI, QWERTY,
  gamepad, and on-screen instruments converge there; scheduled transport events
  remain outside it.
- Formal note recording explicitly suspends retrospective capture, preventing a
  normal recorded take from appearing twice.
- Added 15/30/60/120-second recovery windows, natural or light 1/16 timing,
  compatible destination-track selection, exact-event consumption, explicit
  discard, and restoration of claimed events when the recovered clip is undone.
- Stored only bounded event metadata in local browser storage, with debounced
  writes and page-hide flushing. No audio Blob, project export, network request,
  account, or telemetry path was added.
- Removed Tone Transport look-ahead from direct drum and custom-pad gestures;
  live hits now use the audio context's immediate time, while scheduled events
  retain their explicit timestamp. Lean automation ramps use the same immediate
  clock so a mute lane and a human hit cannot cross by 100 ms.

Primary files: `src/lib/creative/dojo.ts`,
`src/lib/performance/jamCapture.ts`, `src/lib/audio/engine.ts`,
`src/lib/audio/recorder.ts`, `src/components/CreativeCompassPanel.tsx`,
`src/components/Header.tsx`, `src/components/MobileStudio.tsx`, and
`scripts/dojo-and-jam-capture.test.ts`.

## 2026-10-14 custom-sample sound and cleanup repair

Added `sampleEnvelope.ts` and reused it in `SampleInstrumentVoice` and native custom-instrument WAV export. It adds a bounded 5 ms natural-ending fade (shorter for tiny recordings), preserves partial attacks and fades, shortens early key-up gates, and avoids redundant native stop calls. The existing 32-source limit and immediate Stop/Panic/disposal cleanup remain intact. An optional native context lets the actual voice run inside OfflineAudioContext tests with no device destination.

Five focused browser regressions cover two sample rates and three pitches, early and duplicate note-off with a future same-pitch note, zero/exact-attack/natural-fade gates, 4,096 retriggers with zero remaining sources, and a musical carrier bounced through the native WAV path. No speaker listening or physical-device latency claim is made.

See [the dated evidence report](PERFORMANCE_SAMPLE_ENVELOPES_2026-10-14.md) for final release-gate results and remaining risks.

## 2026-10-14 direct static routes and offline-shell repair

- Added exact `.replit` rewrites for `/studio`, `/changelog`, `/credits`, `/press`, and trailing-slash forms, targeting the existing landing shell without an external redirect or wildcard fallback.
- Replaced Vite Preview in the release fixture with `scripts/static-release-server.mjs`, which reads this hosting configuration and keeps missing resources at 404. Added direct HTTP checks for configured routes, existing-file precedence, query strings, missing resources, and built-page reloads.
- Cache only successful navigation responses in `public/sw.js`. Two source-level service-worker tests cover HTTP 404 and 500 followed by offline recovery, then a successful update and offline recovery of that new shell.
- Preserved the verified audio commits and their previous evidence. No provider configuration, GitHub publication, speaker playback, or project migration is included.

Validation: complete workspace typecheck and production builds passed; all 76 studio unit tests, select-value guard, bundle budgets, and changed-source formatting passed. The strict built-static browser suite passed five tests on their first attempts, including direct `/studio` and reload, Basic save/export/import/reload, demo/preset startup, and all configured route/404 checks. The optional ten-minute soak was intentionally skipped in this follow-up; its completed 600,792 ms evidence remains in the original audio report. Public route repair remains pending republish and primary-domain verification.

## 2026-10-14 compatible API dependency repairs

Changed only the existing `qs` override to 6.16.0 and added `proxy-addr` 2.0.8, regenerated the lockfile, and declared the already-used workspace `tsx` development runner for API tests. Added four API tests covering the three advisory triggers, alternate hostile inputs, legitimate proxy/parser controls, and the actual app's loopback health/form/JSON behavior. `verify:release` now runs these regressions so dependency downgrades cannot silently restore the defects.

The three dependency tests failed on their original triggers before the patch while the application control passed. After the patch all four passed and `pnpm audit --prod` reported no known vulnerabilities. Original finding documentation and the prior audio commits remain intact. GitHub writes and deployment remain held by the parent; no live remediation is claimed.

Final verification: frozen installation, complete workspace typecheck/build (including API), all four API tests, all 76 studio unit tests, changed-source formatting, release-script syntax and whitespace checks passed. The rebuilt strict static production suite again passed five tests without retries; the optional ten-minute soak remained intentionally skipped. A fresh independent reviewer found no evidence-backed bypass/regression, confirmed both Express and body-parser use patched versions, and exercised alternate comma, constructor and proxy-trust forms. Its restricted sandbox denied the API loopback connection; the same actual-app integration test passed in the permitted parent execution environment and passed again after review. No relevant local verification remains blocked. The repository has no lint script; formatting, static guards and TypeScript are the available checks.

## 2026-10-27 sandbox-preserving hosted browser route

GitHub Actions (`CI=true` and `GITHUB_ACTIONS=true`) now selects the runner's preinstalled stable Chrome through Playwright's `chrome` channel. Both development and strict built-static suites inherit this choice. Other CI environments and local explicit/detected executables preserve their existing selection. All paths keep `chromiumSandbox: true` and the existing shared-memory argument. The workflow replaces browser/dependency installation with a read-only standard-path and version check. A missing browser fails the gate rather than installing it or disabling isolation.

Focused configuration regressions cover hosted selection, local overrides, other providers, both required markers and shared release configuration. No application, audio, dependency or lockfile change is included. The new route still requires exact-head hosted verification after independent source review; no workflow rerun or deployment was performed to prepare it.

## 2026-10-27 bounded reporter startup margin

Give the nested reporter fixture a 30-second global lifecycle budget, a 45-second process guard and a 35-second readiness deadline. Keep per-test limits, reporter implementation, retry/failure expectations, SIGINT status 130, reporting and cleanup unchanged. Add a deterministic 16-second setup case to reproduce the previous early timeout, and a real stalled-setup case that still exits nonzero and emits timeout diagnostics. The underlying hosted plugin scheduling delay remains unproven; this repairs an independently reproduced too-small fixture margin rather than claiming a Chrome or application fix. No manual CI rerun, installation, security change or deployment is part of this repair.

## 2026-10-27 source follow-through after concrete metadata diagnosis

Set `captureGitInfo: { commit: false, diff: false }` only in the synthetic reporter fixture and add an actual nested-runner regression proving it invokes no Git process in CI mode. Preserve the normal browser configuration, source-recording workflow, failure policy, retry behavior, SIGINT and all existing budgets. Local reporter results: 16 passed, zero failed, one unchanged Windows-only SIGINT exclusion; Linux acceptance remains the hosted gate.

Remove only `maximum-scale=1` from the Studio viewport. Preserve width/initial scale, verify the source contract, and extend built desktop/mobile route checks to ensure the shipped document retains it after reload. No application or audio feature is added. New source still requires independent review and exact-head hosted acceptance before merge; no production acceptance follows from local green checks.
