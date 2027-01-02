# Studio professional program · 4.6 candidates

[Direct instruments · rc.27](DIRECT_SYNTHESIS.md) depend on verified local module storage and a single running Studio clock. Qualify each engine, export and host separately. Native and prepared modes continue to support lower-memory devices.

[Preview compatibility · rc.26](AUDIO_ENGINE.md#sound-library-previews--rc26) reuses the wrapped input activation introduced for track playback. Check audible output, individual connection cleanup and dense pack switches alongside the instrument release.

[Optional instruments · rc.26](INSTRUMENT_MODULES.md) depends on separately downloaded pinned js-synthesizer 1.13.0 / FluidSynth 2.4.6 and sfizz-webaudio files. Desktop preparation and export have independent checks. The direct worklet trials, binary redistribution and musician acceptance remain separate.

## Keyboard fidelity milestone · local candidate

[Reference and Neon Keys](KEYBOARD_FIDELITY.md) depend on the existing mapped player, project-owned media and editable groups. [Qualification](KEYBOARD_QUALIFICATION.md) records the local evidence and outstanding listening, device and licensing work. Do not include WASM binaries in the release. No paid feature, hosted dependency, project migration or publication was introduced.

[Compatibility buffer selection · rc.25](AUDIO_ENGINE.md#buffer-requests-on-the-compatibility-path--rc25) follows PR 54. The existing Tone factory and local preference require no new packages, hosting changes or migration. Revert the bootstrap and its version note to restore the prior implicit buffer choice.

The [rc.25 Firefox follow-up](AUDIO_ENGINE.md#firefox-clip-playback--rc25) follows PR 53 and addresses silent imported audio. It reuses the existing output clock and requires no new packages, accounts, storage or hosting. Revert the master and voice changes together to roll back the activation link.

**[rc.24 on Replit](STUDIO_QUALIFICATION.md#december-30--rc24-on-replit) and [rc.25 desktop candidate](MIXER_ROUTE_REVERSAL.md#interrupted-fades--rc25).** Audio reliability remains the priority. The candidate uses existing Web Audio automation and the shared clock. Revert the fade helper, live routing, insert scheduling and version together to restore rc.24 behavior. No dependencies, data conversion or service changes are required.

**[Archived upgrade verification](PROJECT_OPEN.md#upgrading-from-an-archived-client)** follows the two rc.24 runtime changes. This test-only follow-up uses the original build receipts. The application and saved project formats remain unchanged.

**[rc.24 audio follow-up](MIXER_ROUTE_REVERSAL.md#dense-mix-route-timing--rc24)** uses the existing Web Audio timing and introduces no dependency, service or project change. The wider timing allowance affects edits during playback. Revert the timing and associated test edits to restore the earlier cap. Keep this evidence separate from the rc.23 publication and the earlier wide mixer comparison.

**[rc.23 public verification](STUDIO_QUALIFICATION.md#december-30--rc23-on-replit) and rc.24 mixer performance** follow PR 49. The candidate reuses the existing scroll observer and the existing project and audio formats. No package, hosted service or storage change is required. Reverting the channel strip and version edits restores the prior interaction behavior. For a deployed rollback use the [verified release and project precautions](STUDIO_QUALIFICATION.md#project-protection-and-rollback).

The [rc.23 follow-up](MIXER_ROUTE_REVERSAL.md#render-block-boundaries) corrects a one-block dip found during release verification. Its numbered reference uses the same audio context with no new dependency. The [Tactical 808 check](TUNED_808.md) starts directly in the editor. First-visit coverage remains separate.

**[rc.23 · live mixer timing](MIXER_ROUTE_REVERSAL.md)** follows the processed return work merged in [PR #47](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/pull/47). It uses the existing delay plan and audio clock. The owner deferred iOS support for this cycle on December 30. Keep the iOS diagnostics and their conclusions separate from desktop acceptance. Desktop Safari stays in scope.

**[rc.22 qualification](SAFARI_TOUCH.md)** covers simulator readiness and independent text delivery. Maintain the failed check when input is missing. The separate [live filter comparison](MIXER_ROUTE_REVERSAL.md#filter-decay-through-both-directions) measures sustained decay with the existing mixer and no new dependency.

**[Mixer reliability · rc.22](MIXER_ROUTE_REVERSAL.md)** extends the rc.21 routing change without touching persisted projects or hosted services. The verified cases cover a processed source with a plain destination. Two protected processors still use the prior conservative transition. Device listening and iOS recovery are independent gates.

**[Mobile recovery qualification](SAFARI_TOUCH.md)** follows rc.21. Distinguish a missing storage marker, a missing saved record and a rendered project mismatch before changing project recovery. Keep real iOS and independent keyboard checks open until verified.

**[Audio reliability · rc.21](MIXER_ROUTE_REVERSAL.md)** follows the rc.20 merge. The live mixer reuses the existing clock and processor factory. Keep automated continuity, stateful bus transitions, physical listening and mobile input acceptance separate.

**[P4 · explicit project selection · rc.20](PROJECT_OPEN.md)** builds on rc.19. The current tab selects a project independently of the shared startup pointer. The repair needs no new package, hosted change or project migration.

**[Qualification · rc.19](QUALIFICATION.md)** — The published catalog check includes the older WAV libraries and recorded sample credits. Input failures, touch persistence and physical hardware remain separate acceptance gates. Continue with real device acceptance and recorded steel-string guitar coverage.

## Delivery order after the current candidates

1. **Persistence and real devices.** Keep the [recovery checks](LOCAL_VERSIONS.md), trusted-input failures and [published build receipts](STUDIO_QUALIFICATION.md) visible. Test audio unlock, real input, touch, suspend and resume, local restore, offline startup, PWA update and export on physical Android hardware. Require equivalent iPhone acceptance before claiming future iOS support. Check Bluetooth and USB MIDI separately.
2. **Measured audio and capacity.** Reproduce short reference sessions on target hardware. Test heavy DSP and synth workloads separately from clean loops, then qualify long sessions, memory, latency and export windows. Keep experimental engines external until their reuse terms, timing and recovery pass.
3. **Recordings and content.** The [current bank search](INSTRUMENT_DISCOVERY.md) adds no recordings. Apply the channel comparison before staging steel-string, muted electric and slap instruments, electromechanical keys, orchestral solos and alternate acoustic kits. Test dynamic layers, releases and the saved mix on the same study. Require musician listening and verified license provenance.
4. **Timeline and DSP.** Generalize tempo and meter before changing global automation or scheduling scenes. Keep originals in loop takes and swipe comping. Require matched gain, bypass, impulse, delay, automation, live and offline measurements before counting a new processor. Prioritize the pedalboard, multiband processing and monitored voice correction. Avoid counting a preset as an effect.
5. **Assistance and collaboration.** Expand local Producer suggestions with measured examples and reversible edits. No automatic media uploads. Keep Dojo file review available offline. Hosted work depends on a separate cost, identity, privacy, authorization and rollback decision.

**[Palm Room · rc.17](PALM_ROOM.md)** extends the recorded collection with one hand percussion bank. Keep stereo and edited mono variants together when counting. The [current qualification ledger](STUDIO_QUALIFICATION.md) supersedes earlier open items for shipped winds and manual pitch editing.

**[Stereo export ceiling · rc.16](TRUE_PEAK.md)** — The optional final export ceiling has independent waveform checks for short stereo integer mixes. Live control, longer limited renders, multiband mastering, hardware measurements and subjective acceptance remain open.

**[Winds, installation and pitch editing · rc.15](WIND_INSTRUMENTS.md)** — Nine inventories contain 1,589 individual audio files and 1,555 pre-edit PCM fingerprints. The independent catalog target remains open. See [performance and source coverage](evidence/wind/PCM_FINGERPRINTS.md).

**[Cabinet responses and vocal cleanup · rc.14](CABINET.md)** — Local short cabinet responses and two reversible offline vocal tools have signal fixtures. Full pedalboard, live correction, graphical pitch editing, natural vocal evaluation and long audio qualification remain open.

**[Bowed strings · rc.13](BOWED_INSTRUMENTS.md)** — Four playable banks cover two solo instruments and two sections. The 68 sustained attacks have two dynamics. Further work includes winds, solo viola and cello, and real legato transitions.

**[Glide, rhythm and lossless mixdown · rc.12](BASS_AND_EXPORT.md)** — Dedicated 808 slides, Euclidean drum editing and stereo FLAC have browser coverage. Global tempo maps, more automated parameters, long FLAC qualification and native phone acceptance remain open.

**[Recording and reversible editing · rc.11](PCM_RECORDING.md)** — Optional PCM recording and reversible single-pass replacement have generated-input coverage. [Freeze](TRACK_FREEZE.md) parks pitched MIDI. Continue with tempo maps, loop stacks, swipe comping and physical input calibration.

**[Recorded bass and guitar · rc.10](FRETTED_INSTRUMENTS.md)** — Hollow Five, Bolt Five, Cedar Nylon and Neon Bridge map 240 takes, including 34 present in Sound Vault and 206 additional source recordings. The two basses use separate performances. Continue with steel-string and muted electric guitar, slap and upright bass, orchestral and keyboard coverage.

**[Ninja Audio Engine 2.0 · rc.9](ENGINE_2.md)** — The native bank and sampler controls now share validation and timing. Optional WebAssembly produced test signals in two desktop browsers. Qualification for project playback and distribution remains open.

**[Shogun Grand · rc.2](SHOGUN_GRAND.md)** — The baseline counts below predate the new optional piano. See the separate asset, browser and signal evidence.

## Historical inventory before 4.6

The pre-change release uses version 4.5.0-instruments. On 18 December the live entry was index-BHI9QqZZ.js. SHA-256 of studio-release-assets.json was a214c8d28371fc9307a468cca0e2e4dd9a2973ccd844787f68877dce47700835. All 111 listed assets matched live bytes and a clean production rebuild of 10feaf70f044fcd1d20bc55440b2690aecb8068f. PR #25 head eca36dab31b3094faca68721f1446944e9e9e595 has the identical tree 6aa1f12c23103a9e6e944f0077beb556d855eb36. The old site cannot distinguish commits with identical source. This comparison covers the manifest, not all public media.

| Inventory | Count and scope |
|---|---|
| MELODIC_PRESETS / SOUND_PACKS | 45 entries including six Shape voices, 19 packs |
| VCSL | 12 sampled factory presets, 62 zones |
| Sound Vault | 49 original recipes including 27 loops, 498 separate on-demand audio files |
| VSCO 2 CE | 36 staccato clarinet and pizzicato bass zones plus 40 Afterglow acoustic recordings. Count each take once across arrangements. |
| MIXER_INSERTS | Nine native bus types shared by live and offline paths. Seven biquad types, compressor and amp. Track rack controls, preset names and master analysis are separate. |

## Instrument path

Factory voices select layers and rotate hits in sounds/samples.ts. The VCSL mappings span a single velocity window. The separate SFZ and finite PCM16 SoundFont importers feed the same mapped definition. MultisamplePlayback uses absolute context times, inclusive ranges, attack and release regions, key switches, round robin, choke, continuous loops, envelope and per-instrument allocation. Sustain, bend and CC1 are live controls. Controller recording, SFZ loop_sustain and unrestricted ARIA scripts remain open. Export rebuilds state in the offline context. Keep 128 assets, 512 zones, 48 MiB encoded and 96 MiB decoded bounds. Worklet drum samples use a separate optional path with Tone fallback. Do not create a second clock. Network, decode and storage stay outside process().

## Order and acceptance

1. **Release and recovery.** Identify actual builds. Keep installation sequential. Require restore with an existing offline tab, stale writer rejection, snapshots with owned media and interruption/quota tests before changing persistence. Validate each desktop and phone size and keep the existing workspace shell.
2. **Sound.** Start with a provenance-pinned, layered Salamander v3 selection and hammer releases. Require MIDI, heard signal, edit, save, network-free reload and WAV. Extend signed-off recordings through drums, bass, guitars, strings, winds, brass and keys. Check pitch, onset, release, pedal, round robins, sustained and repeated passages, cold/warm memory and listening before expanding profiles. Keep WASM evaluation outside the default app until distribution terms, deterministic offline output and worklet deadlines are verified.
3. **DSP and recording.** Shared parameter/automation parity precedes detector-driven compression, time stretch, clip envelopes and crossfades, meter maps, worklet capture, punch, comping and freeze. Require generated PCM, bypass, blend, latency, routing, disposal and reload tests per processor. Then tackle glide, drums, IR/pedals, vocal processing, mastering, FLAC and scenes.
4. **Content and Producer.** Author distinct editable genre sets and intelligent plans using existing undoable commands. Require canonical deduplication, provenance, preview, offline recall and mix evidence. Keep model experiments local. No provider receives recordings. Test seven reference production workflows through export.
5. **Workspaces and launch.** Carry selection, transport and project across tools. Verify responsive layouts, keyboard, scrolling, density, real meters and lazy panels. Use actual screenshots and original performances. Keep private cloud disabled pending separate infrastructure, privacy, cost and owner review. File reviews are asynchronous.
6. **Qualification.** Compare isolated 8/16/32/64/128 channel runs and 600-second endurance. Qualify physical iOS and Android, Edge, Firefox, Chrome and Safari including microphone, MIDI, Bluetooth, interruptions and installed updates. A successful build alone does not qualify a device.

## Evidence and rollback

[Live gallery](evidence/identity/live) · [Local gallery](evidence/identity/before). Each folder includes the seven PNGs and cold navigation samples. Browser-reported JS heap omits native audio allocations. Rerun scripts/studio-gallery.mjs from the Studio package with an output folder and optional live argument.

[Native run 50101409573](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/actions/runs/50101409573) passed desktop Safari. Both iPhone jobs delivered pointerdown and touchstart without a trusted click on a plain document and timed out at Studio onboarding. The iOS 18 runner also retried a simulator boot timeout. This is an input infrastructure blocker. It cannot rule out a separate Studio defect. The harness now holds for 100 ms inside one W3C sequence to avoid an intervening driver round trip. Keep both checks mandatory and record physical results separately.

Retain the prior deployment and its hashed assets at the same origin. To roll back, restore that artifact with cloud off, leave IndexedDB intact, verify a sample-inclusive v2 backup in a second profile and exercise independent two-tab consent. A downgraded reader needs the v2 fallback described in [portable backup](PORTABLE_BACKUP.md).
