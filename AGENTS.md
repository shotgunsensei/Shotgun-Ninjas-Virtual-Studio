# AGENTS.md - Shotgun Ninjas Virtual Studio Stabilization Rules

For [direct synthesis](docs/DIRECT_SYNTHESIS.md), preserve the original block-aligned negative controls. Run the independent stereo ramp, 37-frame shift, MIDI, transport, Stop, Panic, project restore, split-window and WAV checks. Repeat at 44.1 kHz and in Dense Mix. Exercise the built workers in desktop Safari with test_modules enabled.

Run `audio-continuity.spec.ts` in Firefox and Chrome. Keep both the ordinary preview and forced compatibility path audible through the master. Check Stop and Panic release each preview input. Preserve the [dense demo heartbeat limit](docs/PERFORMANCE_BENCHMARKS.md#preview-and-dense-demo--rc26).

Test the [optional renderers](docs/INSTRUMENT_MODULES.md) with the verified external fixtures and on the built app. Check a corrupt same-length download, cancellation and both upstream and offline imports. Keep the original direct worklet trials separate. Run the Safari workflow with the module input enabled when changing the adapter.

## Engine 2 keyboard acceptance

Run [recorded-keys.spec.ts](artifacts/studio/tests/recorded-keys.spec.ts) at the default rate and separately with `STUDIO_KEYS_RATE=44100`. Keep native playback and 96 kHz export under the existing bank limits. Check all eleven inventories, including the keyboard previews and notices. Use [the listening procedure](docs/KEYBOARD_QUALIFICATION.md). Keep both WASM trials outside the application and separate simulated browsers from native device checks.

For [compatibility buffer requests](docs/AUDIO_ENGINE.md#buffer-requests-on-the-compatibility-path--rc25), count native AudioContext constructions before importing Studio in pcm-production.spec.ts. Exercise the default, Dense Mix and rejected block options on the wrapped path in development and on the built app. Report each browser's actual block size separately when available. Missing underrun telemetry cannot establish a clean hardware result.

For [Firefox clip playback](docs/AUDIO_ENGINE.md#firefox-clip-playback--rc25), test pcm-production.spec.ts on the built app and in development. Check the master before mute and after a whole muted loop. In audio-continuity.spec.ts verify sibling isolation, repeated track removal and failed construction on the compatibility context.

For [interrupted fades](docs/MIXER_ROUTE_REVERSAL.md#interrupted-fades--rc25), run mixer-fades.spec.ts on Chromium and Firefox. Compare each channel with its expected ramp, including edits sharing one start time and a held gain. Opposite gain errors can cancel in the sum. Run the live test separately in Firefox. In all profiles keep the silent parallel edits and the nine fully dry compressor swaps on an audible group. Verify both channels across each change.

For [archived upgrades](docs/PROJECT_OPEN.md#upgrading-from-an-archived-client), keep B distinct from both A and the starter, then save A last. Check the clean tab, the edited tab with restore off and the still-open landing page. Use the old shared selection only for clients predating rc.20.

For [large render blocks](docs/MIXER_ROUTE_REVERSAL.md#dense-mix-route-timing--rc24), run mixer-live-transitions.spec.ts once with the ordinary settings and separately with `STUDIO_MIXER_DENSE=1`. Check that the latter captures 768 frames per block and edits the original cabinet after input ends and before the delayed response. Keep the true clock error and missing-sample controls.

## Large mixer navigation

Run mixer-wide-project.spec.ts and mix-chamber-workspace.spec.ts. Keep every channel named and reachable. Pan sideways at the bottom of Mix Chamber and verify an unvisited strip loads without a focus event. Compare [rapid mixer trials](docs/STUDIO_STRESS.md#rapid-mixer-trial) in isolation. Report actual click timing separately from the automation duration.

For [tuned bass](docs/TUNED_808.md), open both playback and offline cases with the same returning-user editor settings. Keep the audio button check. Run the first-visit flow separately in basic-learning.spec.ts with a fresh profile.

## Current scope and mixer timing

The owner deferred iOS support for this cycle. Keep its independent checks and failures visible for future qualification. They do not block desktop work. Continue to require desktop Safari verification.

For [rc.23](docs/MIXER_ROUTE_REVERSAL.md), change the compressor count on a silent parallel path. Check the minimum and maximum on both the dry output and send throughout the edit. Include rapid changes and late cleanup. Verify a delayed cabinet response against a separate delay in both directions.

Retain [the independent sample sequence](docs/MIXER_ROUTE_REVERSAL.md#render-block-boundaries). Report isolated repeated clock readings only with continuous numbered samples and matching readings on both sides. A missing sample, skipped block or unresolved clock error must fail. Cover the default and Dense Mix block sizes.

## Processed mixer returns

Compare the ringing low-pass return with the uninterrupted reference in both directions. Require an active late reference, connected routes, complete frames and retirement of the old buses. A small adjacent sample step alone cannot establish preservation of the decay.

For [rc.22](docs/MIXER_ROUTE_REVERSAL.md), test a scheduled volume ramp through the original low-pass processor across reversal. Check the 0.50 left result separately from the constant-level 0.60 trial. With both buses automated, preserve both processors and wait for a safe connection.

## Native Safari second-tab recovery

Require a fresh blank-page acknowledgement on each simulator launch. Check a stale acknowledgement and a key press without input in the Safari tests. Keep native trusted input and exact text mandatory. Verify both direct and linked tabs with setup confined to A. Set the phone viewport before creating tabs and verify it in each document.

Use the [Safari recovery checks](docs/SAFARI_TOUCH.md) on both the title and touch-only paths. Compare the saved pointer, project record and revision before checking the rendered title or first bar. Keep the fresh browser profile negative control in project-open.spec.ts. Do not create a database or copy project data into the second tab to make a check pass.

## Live mixer route reversals

Run the [routing unit tests](artifacts/studio/scripts/live-mixer-routing.test.ts) and [live waveform check](artifacts/studio/tests/mixer-live-transitions.spec.ts) in isolation. Exercise both directions, delayed cleanup, rapid edits and automation. Keep capture gaps visible. See the [measurement procedure](docs/MIXER_ROUTE_REVERSAL.md).

## Explicit project selection

Run project-open.spec.ts in development and on the static build alongside revision-safety.spec.ts in development. Preserve explicit selection across one reload, restore prior history state and respect the launch preference on the next visit. Check a competing tab save, an aborted preservation write and an offline reopen. See [project opening](docs/PROJECT_OPEN.md).

Test **Save and reload** with pwa-upgrade.spec.ts on the built app. Use two independently saved songs, leave one tab edited and disable automatic restore. In pack-transfer.spec.ts keep the wide touchscreen and wide non-touch cases separate.

For offline readiness, run service-worker-update.test.ts and static-release.spec.ts. Verify a resolved cache write with no readable entry, missing HTML, entry assets omitted from resource timing and recovery after an online reload. In an archived upgrade, close the old tab's release notes before accepting the update.

## Release coverage

Check [all eleven inventories](docs/QUALIFICATION.md) against the publication tree. Execute the inventory script from source, the media verifier tests, the native Safari controls and the public browser probe. A failed rename stays failed even if touch persistence succeeds. Separate checked evidence from physical device acceptance.

## Vault discovery and listening gallery

Use [bank-index.spec.ts](artifacts/studio/tests/bank-index.spec.ts) to verify that finding a playable instrument downloads no recordings. Preserve the shared favorite and recent records. Run instrument-showcase.spec.ts and public-entry-quality.spec.ts on the landing page. Keep gallery waveforms and FLACs bound to the existing mix indexes. Separate the [screen-size and mix export trials](docs/STUDIO_STRESS.md) from concurrent local builds, playback and export checks.

## Palm Room and Safari diagnostics

Run python scripts/hand/verify.py --signal, python scripts/check-studio-pcm.py --hand --decode, the hand and hand-touch specs and the existing Forge and Shogun checks. Preserve the [stereo overlap report](docs/evidence/hand/pcm-audit.md). Keep the independent iOS field and trusted-click checks mandatory. Run the safari-session unit suite. A deferred independent failure must keep a failing job even if the app smoke passes.

**[Stereo export ceiling · rc.16](docs/TRUE_PEAK.md)** — Test the shared 8× detector, worker cancellation, independent decode and oversampling matrix, locked stereo gain and all excluded modes. Run the post-publication editor check in a new directory with the verified production receipt.

**[Winds, installation and pitch editing · rc.15](docs/WIND_INSTRUMENTS.md)** — Run the wind verifier, instrument-inventory.py and check-studio-pcm.py. Test all five banks and the interrupted install path. Compare the unedited parts of the vocal pitch render, including silent frames.

**[Cabinet responses and vocal cleanup · rc.14](docs/CABINET.md)** — Exercise cabinet, cabinet-processing and vocal-cleanup beside freeze, storage and portable recovery. Require independent first-tap and wet tests. The de-esser and noise profile are offline. Check the seven sizes after changing timeline fit or transport groups.

**[Bowed strings · rc.13](docs/BOWED_INSTRUMENTS.md)** — Verify the 307 distinct CC0 sources and both preview versions with scripts/bow/verify.py. Run bow, fret, forge-room, shogun and recorded mix tests together. Compare attacks for all three switches, preserve project media after pack removal and check the 320-pixel catalog.

**[Glide, rhythm and lossless mixdown · rc.12](docs/BASS_AND_EXPORT.md)** — Check tuned-bass, rhythm-lane and flac alongside mapped retriggers, PCM and WAV. Decode the paired files independently. Keep real iOS touch and text inputs separate from simulated browser profiles.

**[Recording and reversible editing · rc.11](docs/PCM_RECORDING.md)** — Run pcm-capture, pcm-production, freeze and revision-safety tests. Verify the real transport with generated input. Keep every displaced take and [the archived MIDI](docs/TRACK_FREEZE.md) through compact restore and rollback. Physical microphone qualification is independent.

**[Recorded bass and guitar · rc.10](docs/FRETTED_INSTRUMENTS.md)** — Run python scripts/fret/verify.py, repeat with --pitch when local audio dependencies are available, and run fret.spec.ts. Preserve the CC0 source locks and the single-dynamic label on Cedar Nylon. In simulator tests require the independent trusted button click before testing Studio.

**[Ninja Audio Engine 2.0 · rc.9](docs/ENGINE_2.md)** — Run instrument-backend.spec.ts and the [opt-in sample worklet checks](docs/SAMPLE_WORKLET.md). Verify exact offsets, zero-velocity silence and pinned PCM during disposal. Keep the FluidSynth lab outside the distribution.

## Reference session qualification

For [reference sessions](docs/REFERENCE_SESSIONS.md) verify the checked-in bytes and the shipping index together. Run reference-sessions.spec.ts. Preserve the synthetic cue labels, provenance of the seven arrangements and their independent project keys. Test the preview after the buffer’s render pre-roll.

## Recorded mixes and transport audition

Keep the [recorded mixes](docs/INSTRUMENT_MIXES.md) dry by default. Use the live graph to verify the wet detector and the combined phase response. Compare with a bypassed and a direct WAV. Confirm an interrupted or corrupted audition leaves playback untouched. Check transport alignment again after a loop wrap.

## Recorded drum acceptance

Run python scripts/forge/verify.py and both forge-room.spec.ts and shogun.spec.ts after changing shared delivery. Keep the upstream archive outside the checkout. Check all 10 pieces, two takes per recorded layer, hi-hat choke, preview, offline compact restore and WAV. Record the [limited scope](docs/FORGE_ROOM.md).

## Stretch and arrangement checks

Verify file hashes and loop metadata with python scripts/check-vault-loops.py. Test the worker, local Producer and tempo-aware Vault insertion using time-stretch.spec.ts, producer-form.spec.ts and vault-fit.spec.ts. Verify the complete public release including retained resources with [these instructions](docs/STRETCH_AND_FORM.md). Keep source assets and generated takes separate.

## Audio region and key checks

Keep clip-envelope.spec.ts and sidechain-control.spec.ts independent of any real microphone or loopback. Check sidechain-only stem feeds for leakage. Preserve shared source offsets in Producer splits. Use [listening and rollback notes](docs/CLIP_AND_SIDECHAIN.md).

## Local versions and score acceptance

Exercise two real tabs and an aborted media write in revision-safety.spec.ts. Keep the draft and durable revisions in the write transaction. Restore an independent snapshot after deletion of the source. Run genre-scores.spec.ts with STUDIO_SCORE_EVIDENCE pointing to a new JSON file for all 25 WAV exports. Never count score parts as new recordings. See [local versions](docs/LOCAL_VERSIONS.md).

## Layered piano and Studio gallery

Run scripts/shogun/verify.py with both demo WAVs, the Shogun offline test and studio-visual.spec.ts. Keep the optional WASM trial external. Check all seven gallery sizes and the tablet MOD drawer. See [piano evidence](docs/SHOGUN_GRAND.md).

## Long mix release checks

Keep the 128 compressor plus eight synth stress case separate from the clean, compressor-only, synth-only and WAV runs. Record the actual audio quantum where available. Keep the native Safari input control independent of Studio. Check stereo continuity across long WAV joins and test the archived Afterglow patches against their in-app render and compact restore. Never include loopback captures in evidence.

## Production audio clock · December 17

Keep the context bootstrap and latency reader in the same production chunk as Tone. Count all browser audio contexts from before imports, including those outside Studio diagnostics.

## Startup before the editor loads

Hold the first worker cache check, save and disconnect. If the outer Studio bundle fails, reconnect and tap Retry Studio. Verify the saved name and another offline reload. Preserve the same-origin startup-file checks in both boundaries.

## Interruption and heavy mix regression

Run each playback probe on its own with no concurrent local build, browser suite or export. Report the browser, selected latency, oscillator or insert counts, spectrum, clock and underrun totals. The last stereo meter reader must release the splitter and both analysers while the clip log stays available. Test a rejected audio resume followed by a successful tap. Keep the simulator and physical Safari results separate.

For the optional file tool, run `scripts/producer/test-multitrack.py` on the checked-in CC0 sources and repeat with a verified local model if available. Never add the model to the checkout.

## First-visit offline recovery

Test recovery with the failed tab still open and the missing file back in Cache Storage. Prove that the new tab loads the saved project.

Test a missing Basic Studio chunk separately from a missing entry script. Reopen the saved song from the recovery panel in a fresh tab. Test a network cut before and after the Offline check mark. Keep service worker installation sequential and limit post-activation cache requests.

## Dense playback, factory banks and audio tools

Verify the selected browser latency hint, exact-loop cutoffs, pause and resume, visibility of mixer strips, spectra and hardware underruns separately. Test the eight multisamples and their optional recipe on restore. Check acoustic files against the pinned CC0 evidence and protect the on-demand path. Run scripts/producer/test-audio.py with local dependencies and, when available, an authorized model file. Never put a model or private WAV in the distribution.

## Regression coverage for large sessions

Run the [stress checks](docs/STUDIO_STRESS.md) separately from competing browser suites when measuring underruns. Keep the [older-reader backup](docs/PORTABLE_BACKUP.md) and compact restoration fixtures. New [Shape](docs/SHAPE_SYNTHS.md) presets need live and offline signal checks. Keep [Vault](docs/VAULT_ORIGINALS.md) score variants separate from sound counts. The audio evaluation script is opt-in, has no installer and must stay outside the client.

## Ninja Producer checks

Keep the [Producer guide](docs/NINJA_PRODUCER.md), [audio review](docs/NINJA_PRODUCER_AUDIO_REVIEW.md) and [optional companion](scripts/producer/README.md) aligned with implemented capabilities. Preserve the offline path, restricted operations, permission for each plan, undo, mix evidence and original media. Test an offline accept with an unopened instrument editor and verify a split survives save and restore. Run the simulated companion cases without credentials. Keep provider keys out of the client and keep text consent separate from any future recording workflow.

## Mission

This repository contains Shotgun Ninjas Virtual Studio, a free browser-based DAW/web audio app.

The current priority is stability, latency reduction, crash prevention, and performance repair.

Keep repairs scoped during stabilization. The owner authorizes targeted professional DAW development and visual refinement in dedicated milestones. Preserve the shell, existing workspaces, free policy, single audio clock and release safeguards. Track dependencies and evidence in docs/PROFESSIONAL_PROGRAM.md. Check studio-build.json against the exact deployed source after each publication.

## Professional Studio Program

Develop the existing Studio into an original, professional browser DAW. Use Soundtrap, BandLab, and Audiotool as competitive references and FL Studio, Ableton Live, Logic Pro, Cubase, and Studio One as workflow references. Preserve Shotgun Ninjas branding and the existing implementation where it works. Use original or licensed code, assets, and interfaces.

Before each milestone, inspect the owning code, routes and integrations, platform compatibility, dependency and deployment configuration, version history, and relevant issues. Start on a dedicated branch from an identified Git revision. Preserve user edits, imported projects, and production configuration. Document rollback before changing any storage format or hosted infrastructure. Keep prior project formats readable and prove backup, restoration, and recovery paths before migrating user data.

Complete work in dependency order. Gate production exposure on audio reliability, then instrument realism, core recording and editing, professional mixing, project persistence, export reliability, interface quality, collaboration, and advanced features. The free product policy governs all production work. Subscription and marketplace concepts require an explicit owner decision and policy amendment before implementation. Keep core creation, editing, save, and export local and free.

Record shipped, partial, unavailable, and planned capabilities with dependencies, priorities, acceptance criteria, and actual test coverage. Hide or accurately disable incomplete controls. A synthesis model is labeled as such, licensed samples carry provenance, and progress claims are tied to measured work. Treat 128 tracks, 500 distinct presets, 10,000 legally distributable sounds and loops, 60 distinct effects, high-resolution export, cloud sync, collaboration, and intelligent assistance as targets. Count unique, tested capabilities from inventories. Distinguish aliases, pitch-shifted copies, presets, sample zones, effects, and variants.

Run the applicable type checks, lint checks, tests, dependency audit, and production build after each major milestone. Report actual failures and residual risk. Commit completed milestones locally. Obtain authorization before pushing or changing hosted infrastructure, and open a pull request before production integration. Obtain owner input for credentials, paid licenses, destructive actions, and product-policy changes.

Keep a single live audio clock. Verify real-time and offline instrument paths with original audio fixtures, retain existing project media across format changes, and document unsupported imported controls. Qualify device latency and sound quality separately from automated signal tests. Tie factory claims to asset-level rights, immutable hashes, and verified playback.

Keep shared project metadata, immutable recordings, and optional identity separate. The local editor, recovery and export must work when cloud services are absent or disconnected. Require verified identity and project-scoped authorization on every cloud request and recording read. Exercise database policies with a non-owner role. Stage additive migrations and verify backup and restore before enabling a hosted service. Keep remote revision updates out of active playback and preserve both versions when edits conflict.

## Business Rule

Shotgun Ninjas Virtual Studio must remain free.

Forbidden:
- Stripe
- paid tiers
- subscriptions
- locked exports
- forced accounts
- ads
- upgrade prompts
- paywall language
- artificial usage limits

Allowed:
- stability fixes
- performance mode
- diagnostics
- bug repair
- documentation
- accessibility improvements
- user-facing error handling
- free product policy preservation

## Stabilization Priorities

Fix in this order:

1. Page unresponsive crashes
2. Main-thread blocking
3. Audio latency/stutter
4. React render storms
5. Tone/Web Audio lifecycle leaks
6. Duplicate scheduler/transport events
7. Autosave/project storage freezes
8. WAV export memory explosions
9. Sample import/waveform freezes
10. Visualizer/meter/particle performance
11. PWA/service worker stale cache bugs
12. CSS layout/paint cost

## Non-Negotiable Rules

- Do not rewrite the app from scratch.
- Do not migrate frameworks.
- Refine existing workspaces in place. Separate requested creative work from stability repairs.
- Do not disable core features unless absolutely necessary and documented.
- Do not claim a fix unless it is tested.
- Do not hide failures behind spinners.
- Prefer small, targeted patches.
- Keep audio timing separate from React render state.
- Do not create Tone/Web Audio nodes inside React render bodies.
- Dispose or disconnect audio nodes when tracks/kits/effects are replaced or deleted.
- Store and clear Tone.Transport schedule IDs.
- Prevent duplicate scheduler loops.
- Avoid high-frequency React state updates.
- Use refs/canvas/shared tickers for meters and playheads.
- Lazy-load heavy panels.
- Debounce autosave and avoid rewriting unchanged blobs.
- Keep user projects safe.

## Required Documentation

Every stabilization PR/change must update or create:

- `PERF_BASELINE.md`
- `PERFORMANCE_AUDIT.md`
- `PERFORMANCE_FIXES.md`

Also maintain `AGENTS.md`, `CHANGELOG.md`, and the following source-of-truth documents in `docs/` for professional Studio milestones:

- `STUDIO_ARCHITECTURE.md`
- `FEATURE_MATRIX.md`
- `IMPLEMENTATION_ROADMAP.md`
- `AUDIO_ENGINE.md`
- `SAMPLE_LICENSES.md`
- `PERFORMANCE_BENCHMARKS.md`
- `SECURITY.md`
- `RELEASE_CHECKLIST.md`

## Required Testing

At minimum run:

```bash
npm install
npm run build
npm run lint || true
npm run test || true
npm run preview || true
```

If scripts differ, inspect package.json and use the available equivalents.

For the Studio workspace, see [the release checklist](docs/RELEASE_CHECKLIST.md) for the pnpm gate and [the sample inventory](docs/SAMPLE_LICENSES.md) for the opt-in local instrument fixtures.

For Sound Vault changes, check the recorded file inventory, source notices, catalog hash and byte limits together. Verify that browsing downloads no WAVs and that inserted recordings survive local save and portable restore without network access.

Required Manual Test Checklist

Document results for:

App loads without console errors.
Enable Audio works.
Spacebar play/pause works.
Stop releases audio.
Panic stops all audio.
Demo project loads without freezing.
Playback runs 10 minutes without page unresponsive dialog.
Mixer opens during playback without freeze.
Visualizer opens during playback without freeze.
Normal sample import does not freeze page.
Project save does not freeze page.
Project load does not freeze page.
JSON export works.
WAV export works or limitation is clearly documented.
Autosave skips unchanged projects.
Hidden visual panels stop animation loops.
Repeated kit/instrument switching does not steadily leak memory.
Repeated project load/unload does not stack Tone.Transport events.
Performance Mode reduces visual load.
Production build behaves better or equal to dev build.
Final Response Format

When finished, respond with:

Root causes confirmed
Fixes applied
Files changed
Tests run
Before/after observations
Known remaining risks
Recommended next action
