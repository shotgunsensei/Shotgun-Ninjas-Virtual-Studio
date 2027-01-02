# Changelog

**4.6.0-rc.27** · [Direct synthesis](docs/DIRECT_SYNTHESIS.md). Choose live FluidSynth or sfizz when importing a local instrument. Play and export the same program with independent timing for up to four voices per instrument. Prepared and native imports remain available.

**4.6.0-rc.26** · [Optional instrument renderers](docs/INSTRUMENT_MODULES.md). Import an SF2 preset through FluidSynth with a selectable range, duration and velocity layers. Bake SFZ stereo placement and static filters with sfizz. Prepared samples play and export offline through the native instrument. Native import remains the default.

Sound Library pack previews now reach the master in Firefox. Stop and Panic release the preview channel’s connection without interrupting other channels.

## Unreleased · recorded keyboards

Updated the development-only Orval YAML parser to 4.3.3. [Both dependency audits and the generated API comparison passed](docs/SECURITY.md#keyboard-release-follow-up--api-tooling).

Added a four-layer Shogun Grand Reference profile with longer piano decay and a playable three-layer TX81Z FM piano, Neon Keys. The existing Lite and Studio sounds are unchanged. New installations verify cache writes and can resume using the space needed for the missing files. Standard-rate instrument recordings now use bounded decoding during high-rate export. See [recordings and controls](docs/KEYBOARD_FIDELITY.md).

## 4.6.0-rc.25 · December 30, 2026

- Passed the saved latency setting through the [compatibility audio path](docs/AUDIO_ENGINE.md#buffer-requests-on-the-compatibility-path--rc25). Browsers can ignore the requested size. Firefox on Windows fell behind under the combined 128-track stress load.
- Restored imported audio that could play silently in Firefox while the transport advanced.

- Kept the existing signal audible during compressor changes while replacement delays fill. When a browser reports zero base latency, allow 24 ms for connections before counting the delay.
- Preserved the leading part of a mixer fade when another edit cancels its endpoint in a browser without native hold support. Covered repeated edits on the same frame.
- [Verified the rc.24 publication](docs/STUDIO_QUALIFICATION.md#december-30--rc24-on-replit), including two real upgrades with separate projects open.

## 4.6.0-rc.24 · December 30, 2026

- Reduced abrupt changes during live Dense Mix rerouting by allowing two large render blocks for the paths to connect. At 48 kHz with 768-frame blocks, the edit can begin 20 ms later. [Signal trials and limitations](docs/MIXER_ROUTE_REVERSAL.md#dense-mix-route-timing--rc24).
- Updated the archived release check to distinguish saved songs in separate tabs from a fresh demo and the shared last save.
- Delayed unseen channel headers in large mixers until scrolling or keyboard focus brings them into use. Kept track names available to assistive technology and retained the controls of previously visited channels.
- Added a rapid mixer playback trial and corrected the live browser check so the editor and listening gallery share a fresh browser profile. [Verified the public rc.23 build](docs/STUDIO_QUALIFICATION.md#december-30--rc23-on-replit).

## 4.6.0-rc.23 · December 30, 2026

- Kept a playing track and its send audible while a longer compensation delay fills after a compressor change on a parallel path.
- Allowed one render block for the audio thread to receive a new replacement path. Warm paths keep their existing timing.
- Added [continuous level and cabinet decay checks](docs/MIXER_ROUTE_REVERSAL.md). iOS support is deferred for this cycle.
- Stabilized the [Tactical 808 test](docs/TUNED_808.md) when the first-visit dialog opens. This affects test setup only.

## 4.6.0-rc.22 · December 29, 2026 · [Candidate PR #47](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/pull/47)

- [Reversing a mixer route](docs/MIXER_ROUTE_REVERSAL.md) can now keep a source effect or automation lane running when the destination has no inserts or automation. If both ends carry state the mixer still waits for a safe disconnect.
- The [filter decay test](docs/MIXER_ROUTE_REVERSAL.md#filter-decay-through-both-directions) compares a live return against an uninterrupted reference through two reversals after the input stops.

## Safari recovery qualification · December 29, 2026

- Verify [simulator startup](docs/SAFARI_TOUCH.md#establish-simulator-readiness) on a blank page and distinguish trusted key events from actual text entry before diagnosing an editor failure.
- The [iOS 18.6 touch check](docs/SAFARI_TOUCH.md#linked-tab-evidence-at-3a894a1) preserved two drum edits across separate tab updates. Native text entry still failed. The phone-sized browser test now starts linked tabs at the requested dimensions.
- The native test now compares storage across two tabs before checking the reopened song. The browser suite also checks a separate, empty profile. No change to production project storage.

## 4.6.0-rc.21 · December 29, 2026 · Local candidate

- A [plain mixer bus](docs/MIXER_ROUTE_REVERSAL.md) can reverse a route during playback while the old path fades. Buses with effects or automation keep their processing history.
- Live route and insert fades allow up to 12 ms for rapid edits to settle. Initial track connections and offline renders retain their existing timing.

## 4.6.0-rc.20 · December 29, 2026 · Local candidate

[Explicit project opening](docs/PROJECT_OPEN.md) honors Load, sidebar selection, backup import, New and Save as even when automatic restoration is off. Another tab saving during a restart cannot redirect that selection.

Accepting **Save and reload** keeps each tab on its own saved song. The next ordinary restart follows the launch setting. Transfer checks now cover wide touchscreens alongside non-touch desktops and narrow screens.

The Offline check mark now requires a readable startup page and editor files. If the browser discards them, reconnect and reload Studio before working offline.

## 4.6.0-rc.19 · Release qualification

- Check the release tree for all ten audio inventories, demos, session files and source notices. Report delivered bytes and likely related performances separately.
- Preserve iOS typing failures and probe first-bar touch edits through Save and both update consents when the independent and Studio fields accept no input.
- Reconcile project rollback by reader version, DSP scope and the 49 original Vault recipes. See [qualification](docs/QUALIFICATION.md).

## 4.6.0-rc.18 · Recorded instrument discovery

- Search the 16 playable banks by name, instrument, study, technique and credit. Audition dry excerpts, open a matching pack, star it or collect it with sounds.
- Compare existing performances on the public page. The gallery loads when approached. Audio waits for Play. See [workflow and screenshots](docs/INSTRUMENT_DISCOVERY.md).
- Shorten the phone mixer transition and respect reduced motion on its backdrop and panel.
- Add touch-layout transport and mixer measurements and a separate stereo reference-tone export check to the opt-in harness.

## 4.6.0-rc.17 · Palm Room

Eight playable hand drums use 48 recorded mappings and the editable Harbor Steps study. The [comparison](docs/evidence/hand/pcm-audit.md) identifies 15 source takes shared with earlier Vault edits. Short phone layouts keep the pads and hit velocity together. Status messages clear the action bar. Safari qualification now reports a silent independent input failure separately from Studio checks.

**[Stereo export ceiling · rc.16](docs/TRUE_PEAK.md)** — Added an optional linked, two-pass intersample limiter for short integer PCM mixdowns. Preserved existing live master behavior, recording, float output and stem rendering. Added a production browser check for the full freeze, restore and download sequence.

**[Winds, installation and pitch editing · rc.15](docs/WIND_INSTRUMENTS.md)** — Added flute, clarinet, French horn, trumpet and tenor trombone. Bounded transfer slots preserve ordering. Vocal Lab edits measured notes on an independent take. Partial master settings receive defaults for missing values during restore.

**[Cabinet responses and vocal cleanup · rc.14](docs/CABINET.md)** — Added a native cabinet insert and two offline take processors. Grouped the master output controls, expanded short arrangements to pane width and gave the default mixer more room on tall screens.

**[Bowed strings · rc.13](docs/BOWED_INSTRUMENTS.md)** — Added Solstice, Amber Row, Ember Row and Bedrock. Each has switchable bow, spiccato and pizzicato, original MIDI, an optional mixer group and a verified offline install.

**[Glide, rhythm and lossless mixdown · rc.12](docs/BASS_AND_EXPORT.md)** — Unified 808 pitch motion between transport and bounce. Added editable drum cycles and a lazy FLAC worker. Measured a 2.408 second simulator button hold and removed the artificial pause. Added independent text entry evidence.

**[Recording and reversible editing · rc.11](docs/PCM_RECORDING.md)** — New optional 24-bit recording and single-pass punch modes use the existing clock. Keep displaced performances in muted lanes. Freeze pitched instruments before the mixer and recover their score with Thaw.

**[Recorded bass and guitar · rc.10](docs/FRETTED_INSTRUMENTS.md)** — Added four on-demand recorded instruments with a lazy fretboard and four editable MIDI studies. The iOS simulator harness now releases gestures before inspecting events and records cold-driver failures.

**[Ninja Audio Engine 2.0 · rc.9](docs/ENGINE_2.md)** — Fixed early sample hits and zero-velocity playback in the optional worklet. Added cache ownership, shared mapped-bank validation and MIDI expression. WASM evaluation stays external.

## 4.6.0-rc.8 · December 18, 2026

Add seven [reference sessions](docs/REFERENCE_SESSIONS.md) in Sound Vault. Preview an excerpt, keep a new local project or download the editable session. Include live, render and stress evidence.

## 4.6.0-rc.7 · December 18, 2026

Add optional [Blue Lantern and Backline mixes](docs/INSTRUMENT_MIXES.md), recorded A/B excerpts, live filter plots, compressor reduction and beat-aligned Vault auditions. Restore version history in About and correct the Studio address in exported and shared material.

## 4.6.0-rc.6 · December 18, 2026

Add [Forge Room](docs/FORGE_ROOM.md), a licensed stereo drum set with one-shot pads and an editable Iron Gate performance. Use the shared pack loader and preserve original project media.

## 4.6.0-rc.5 · December 18, 2026

Add offline time stretch, tempo fitting for five WAV loops, eight-section Producer plans, PCM and rights verification and public rollback asset checks. [Scope, tests and limitations](docs/STRETCH_AND_FORM.md).

## 4.6.0-rc.4 · Reversible region edits and keyed dynamics

[Gain, fades and track-keyed compression](docs/CLIP_AND_SIDECHAIN.md) use shared native processing during playback and export. Dry stems bypass region processing. The v13 writer is conditional. Save a backup before downgrading.

## 4.6.0-rc.3 · Local versions and Studio Originals

- Detect conflicting writes across tabs before changing media. Keep individual drafts and expose save failures and quota warnings.
- Save independent snapshots and restore them as editable project copies.
- [25 genre projects](docs/LOCAL_VERSIONS.md) add original MIDI performances, tempo-aware chorus previews, track insertion and independent saves to Sound Vault.

## 4.6.0-rc.2 · Shogun Grand and Studio controls

- Added [Shogun Grand](docs/SHOGUN_GRAND.md) with two resource profiles, offline verification and Glass Steps.
- Kept MOD reachable in tall and tablet inspectors. Added arrangement Fit, precise clip dragging, keyboard menus and sharper waveforms.
- Added an interactive studio tour and two real piano exports. Reused the Studio audio clock for waveform decoding.

## 4.6.0-rc.1 · Release identity and capacity checks

Added UTC build time and Git source identity to Diagnostics and the static build. Reconciled export, reverse, mixer and automation coverage. Added selectable track counts, a seven-size capture script and simulator input diagnostics.

## December 17, 2026 · long mixes

- Dense Mix requests larger render blocks. Bypassed compressors release their processing nodes. Meter visibility is shared across strips.
- Longer WAV exports render in sections with overlap, one global normalization pass when requested and a single output file. Audition extended tails across joins.
- Load either existing Afterglow bank directly in Sound Vault or edit the four archived voices in Synth Lab. Existing downloads and project media remain usable.
- Ninja Producer's optional local tool can repair isolated sample spikes to a separate file. The capability listing explains the limits of restoration.
- The native Safari check separates touch press and release and compares onboarding against a plain button. Physical acceptance remains open.

## Production audio clock · December 17

The compiled app now initializes Studio's selected clock before Tone can start its default clock. A production regression check measures open browser contexts during audible playback.

## 2026-12-17 · first-save recovery

- Retry Studio now refreshes missing application preloads before reloading, including after an interrupted first cache check.

## 2026-12-17 · optional study

- [Afterglow](docs/AFTERGLOW.md) adds a separate download for piano and cello scores and a local patch editor. The Studio shell does not fetch it during launch.

## 2026-12-17

- Hidden mixer strips release stereo analysers when their last view closes.
- An interrupted session can expose Enable Audio again. Failed resumes show a retry message.
- Playback benchmarks can add compressor inserts, synth layers and optional Chrome callback diagnostics.
- The optional local transcription tool streams predictions and detects severe stereo phase cancellation. A repeatable three-stem evaluation checks restoration, separation and note timing.
- Updated the development semver dependency to 6.3.2.

## First-visit offline recovery

The startup check also handles a failed WebKit import whose file has already returned to storage.

When an editor module is missing, reconnect, choose Check startup files and then Open Studio in a new tab. The original tab retains its recovery controls. Startup files for an open editor now cache up to three at a time after activation.

## Studio voices and playback

- Settings now requests the chosen audio latency at startup. Exact-length loops keep their native source between transport cycles. Onboarding scroll resets between steps.
- Open Synth Lab on a melodic track to render and save a subtractive, wavetable, FM, granular or plucked-string voice.
- Sound Vault adds six original loops, eight editable three-track arrangements, 36 CC0 takes for two orchestral instruments and four mapped kits.
- Ninja Producer lists a separate local file tool for harmonic and percussive estimates, stationary hiss reduction and optional polyphonic MIDI. No model ships with Studio.

## December 15, 2026 · Studio resilience and Studio Originals 1.3

- Reduced the initial Studio download, added startup retry and verified first-visit offline recovery in Basic. Advanced editors load as needed.
- Reduced idle mixer processing and delayed future synth note construction during long WAV exports. [Playback measurements](docs/STUDIO_STRESS.md) include an outstanding underrun.
- Added [compact project downloads](docs/PORTABLE_BACKUP.md) alongside the standard format. Ninja Producer can [scan the song](docs/NINJA_PRODUCER.md) incrementally and revisit a problem passage.
- Added [four sets of loops, six hits and six MIDI parts](docs/VAULT_ORIGINALS.md). Bring any synthesized Vault loop into the piano roll or drum editor. Blend and save [six Shape instruments](docs/SHAPE_SYNTHS.md).
- Screened local audio models on original synthetic signals. No weights or new providers ship. Dojo Cloud remains off.

## December 14, 2026 · Ninja Producer

- Retain a single local copy of a split recording when restoring a portable backup or duplicating the song. Reuse its encoding during export and include the project details in the split size check.

- Added a separate [Ninja Producer panel](docs/NINJA_PRODUCER.md) for editable MIDI sketches, arrangements, groove, humanization, short recording analysis and measured mix suggestions. The Dojo keeps its own entry.
- Review a plan, audition A/B, accept individually or together, revert or save the plan for this local project. Existing recordings stay intact. The review explains the portable backup cost of splitting a take.
- Native offline renders now follow supported linear volume and pan automation. Repeated drum hits use reproducible noise during comparison. Accepting a plan keeps the current instrument selected so offline edits do not open a missing editor.
- Local rules work independently. A separate optional [companion](scripts/producer/README.md) can interpret approved text with an installed model or the owner's external service. No provider keys, models or new recordings ship in the client. Hosted configuration is unchanged.

## December 13, 2026 · Sound Vault recordings

- Prevent equal-time metronome restarts from interrupting rapid track and project changes. The iPhone verification now checks the document URL and onboarding control together.
- Browse 498 CC0 recordings across five collections. Filter by **Sound source** in the Sound Vault catalog. Preview, download or add a recording to fetch its WAV. The five recorded loops keep their source tempo.
- Recordings added to songs are saved locally and included in portable backups. Changing a selection or project cancels pending work. Corrupt files cannot replace project media.
- Portable backups use native Base64 conversion where available. The project format and older browser support are unchanged. Dojo Cloud remains off.

## Unreleased

- Fixed redundant writes after manual Save, including the keyboard shortcut and mobile controls. Delayed completions respect later edits and project replacement.
- Stopped pending previews, discarded automation callbacks and disconnected stale effect inputs when tracks or projects are replaced.
- Deferred MIDI file parsing until import and accepted complete odd-length PCM WAVs without a final alignment byte.
- Added Porch and Relay to Sound Vault. Each set includes two-bar drums, bass and keys. Separate CC0 guitar, bass and percussion imports retain credits, licenses and hashes.

- Added three original, tempo-matched WAV loops and a synthesized riser. Vault loop previews repeat on the audio clock, and inserting a loop renders to project tempo.
- Staged a CC0 clarinet and contrabass pack with pinned recordings, velocity layers, round robins, and reproducible SFZ mappings.
- Improved Dojo Cloud’s offline feedback and automatic recovery of the shared activity feed when a connection returns.
- Increased Trap Starter master headroom to accommodate peak variation from synthesized drums.
- Added the Sound Vault catalog with nine original one-shots, MIDI sequences and presets, project-tempo preview, favorites, tags, collections and arrangement insertion.
- Added an opt-in Dojo cloud workspace with verified invitations, scoped recording access, incremental revisions, conflict detection, revision recovery and shared chat. Local Studio and file-based reviews remain available without an account.
- Added Dojo Sessions project review files with embedded audio, beat-linked comments, and mergeable feedback.
- Added simultaneous desktop plugin windows and post-fader stereo meters for group and auxiliary buses.
- Added a graphite Studio workspace with dockable inspection, resizable panels, saved layouts, and a searchable keyboard command palette.
- Added focused entry points for the sound library, beats, vocals, amp controls, full-screen mixing, mastering, and local composition tools.
- Added movable track effect and bus insert windows in Mix Chamber and touch-first phone views for instruments, beats, vocal capture, MIDI, effects, mixing, and export.
- Rebalanced the Trap Starter demo and removed its hot master preset so unnormalized WAV mixes have headroom.
- Improved mastering true-peak estimates with an eight-times streaming interpolator and added tone, transient, and render-boundary reference tests.
- Added channel trim, polarity, pre-fader auxiliary sends, stereo RMS and peak metering, and a resizable mixer.
- Added versioned native bus EQ and filter inserts, compensated wet/dry mixing, insert presets, and smooth parameter automation shared by playback and export.
- Added offline vocal correction, fixed-interval harmony and doubling with local pitch analysis and separate editable takes.
- Added guitar and bass input tuning and a native amplifier with four editable voicings.
- Added offline loudness, true-peak estimation, stereo analysis and reference comparison to the master channel.
- Added 24-bit PCM and 32-bit float WAV, four sample rates, optional integer dither, peak normalization, export-tail selection and opt-in mix title and creator tags.
- Added a separate dry-source stem ZIP that preserves the arrangement and sampler performance before mixer processing.
- Fixed WAV rendering for imported projects with the same clip ID on separate tracks.
- Preserve the preceding static build's fingerprinted scripts and styles so open Studio tabs can load panels they have never cached.
- Retain those files during Replit's final artifact build and preserve the preceding release across same-build republications.
- Wait for service-worker activation to finish before reloading an update, so WebKit tabs can complete the switch.
- Show the save-and-reload update prompt in Advanced Studio on phones.

- Restored Firefox Studio startup and playback through Tone's compatibility context while preserving the native instrument and mixer paths.

- Fixed Studio updates across open tabs. Each tab waits for its own confirmation. Updated clients save pending edits before reload, and the worker keeps cached scripts and styles from the immediately preceding build for tabs still using it.

- Added automation for bus filter cutoff, compressor threshold and ratio, and sends to aux. Live mixer edits fade the affected paths, and parallel paths align around the custom bus compressors.
- Ranged bounces warm the reachable bus inserts before encoding the requested audio window.
- Added ordered high-pass, low-pass and compressor inserts, bus solo, volume and pan automation, and sends from groups and auxiliary buses. Both playback and export use the same bus processing.
- Added nested mixer groups and parallel auxiliary returns. Track outputs and post-fader sends follow the same routing in Studio, mixdown, and stem export.
- Fixed live master compressor threshold transitions to and from 0 dB, including opening a project with glue compression disabled.
- Added track creation, renaming, color, duplication and reordering with shared undo and redo. Reference audio stays available for comparison in Studio and is excluded from mixdowns and stems.
- Added nondestructive audio splits, playhead scrubbing, zoom, time ruler and multi-resolution waveforms. Split takes share their source, and reversed audio follows the same order in Studio and export.
- Expanded the MIDI editor to the full note range and the selected arrangement clip. Added touch editing, chord and selected-note tools, and a phone MIDI editor.
- Made the drum grid edit the selected pattern, page through long patterns and export the selected pattern as MIDI. Added a local Roman-numeral chord palette for melodic clips.
- Added mono/stereo capture preferences, muted input metering, clipping feedback and browser-reported capture metadata.
- Reduced dense export wait time on browsers with prioritized task scheduling and trimmed allocations during silent sampler history replay.
- Reduced sort stalls and JavaScript heap growth when exporting short ranges after dense multisample arrangements.
- Fixed custom and loop WAV exports to carry keyswitch and round-robin state forward from earlier notes without including pre-range audio.
- Fixed mapped instrument retriggers so intervening keyswitches and chokes take effect in order in Studio playback and WAV export. Seeking clears queued hits from the previous playhead position.
- Added local SF2 and SFZ multisample import with explicit unsupported-feature errors, project sample ownership, and shared live and offline playback. Supported SFZ maps can use velocity layers, round robins, key switches, release samples, continuous loops, and choke groups.
- Preserved fractional transport positions for arranged notes and audio and added a tested timing model for tempo and meter maps. Added manual recording input alignment and sample instrument memory diagnostics.
- Added browser-local saving and portable JSON import and export for edited modeled synth presets. Added hash-verified staging for reviewed factory WAVs, licensed preview excerpts, and attribution.
- Cleared the remaining four moderate and two low workspace dependency advisories. Updated Orval, esbuild, Fast Copy, the Tailwind Typography selector parser, and Babel. Both dependency audits report zero advisories.
- Updated Orval, cross-spawn, Vite and their affected workspace dependency paths. The workspace audit now reports zero critical and high findings.
- Updated the production API and database dependency paths to patched Zod, body-parser and qs releases. The production-only dependency audit reports zero advisories.
- Leaving Studio stops playback, clears transport schedules and count-in timers, and releases recording resources. Reopening starts a fresh transport session on the same project.
- Playback stops immediately while a recording finishes. Repeated Stop requests finalize the take once, and the recorded duration ends at the Stop request.
- Project save and recovery writes queue audio fingerprints one at a time. A failed read can retry on the same audio blob.
- Export shows the actual loading and mixdown phases, plus measured encoding progress. Cancelling an in-flight native mixdown prevents encoding and delivery of its output.
- Unimplemented automation targets and signal-follow modulation controls show their limits while saved settings remain readable.
- Documented the Studio architecture, feature coverage, sample provenance, security review, benchmarks, and release gates.

The existing public release history is available from the Studio's `/changelog` page.
