# Virtual Studio implementation roadmap

The [recorded bank index](INSTRUMENT_DISCOVERY.md) and [source comparison](evidence/hand/pcm-audit.md) cover existing deliveries. Qualify more distinct source performances before increasing inventory claims. Track remaining dependencies in [the program](PROFESSIONAL_PROGRAM.md).

The [hand percussion bank](PALM_ROOM.md) covers bongos and congas. Next verify under real touch and hardware MIDI input, then qualify further recordings using the channel-level overlap audit.

**[Stereo export ceiling · rc.16](TRUE_PEAK.md)** — Qualify long bounded limiting, dynamic master automation, multiband processing and device-specific latency independently. Keep the current ceiling off by default until a user enables it for a supported mix.

**[Winds, installation and pitch editing · rc.15](WIND_INSTRUMENTS.md)** — Prioritize recorded electric piano, steel-string guitar, muted electric guitar, slap bass and independent drum kits. Verify acoustic source lineage before counting each instrument. Continue mobile qualification and listening.

**[Cabinet responses and vocal cleanup · rc.14](CABINET.md)** — Test cabinets on actual interfaces and review processed vocal material with permission. Keep multi-band processing, true peak limiting, broader automation and tempo maps as separate acceptance targets.

**[Bowed strings · rc.13](BOWED_INSTRUMENTS.md)** — Verify brass and woodwinds against all existing banks and Vault sources. Keep solo and section labels distinct and the loop adaptation explicit.

**[Glide, rhythm and lossless mixdown · rc.12](BASS_AND_EXPORT.md)** — Characterize long FLAC peak memory, key slides through loop wrap and physical touch input. Continue with orchestral recordings and measured vocal and cabinet processing.

**[Recording and reversible editing · rc.11](PCM_RECORDING.md)** — Verify physical input and background recovery. Extend single-pass comping to loop stacks and expand freeze beyond pitched sources when mixer parity allows.

**[Recorded bass and guitar · rc.10](FRETTED_INSTRUMENTS.md)** — Finish additional guitar articulations and qualify longer releases and expanded orchestral recordings on physical devices. Keep the separate iOS trusted-click gate.

**[Ninja Audio Engine 2.0 · rc.9](ENGINE_2.md)** — Verify controller automation, realistic recordings and device memory before enabling any alternate backend. Keep native fallback and old project compatibility.

**[Reference sessions · rc.8](REFERENCE_SESSIONS.md)** — Seven workflows now have editable references and rendered signal evidence. Qualify real recorded voices and physical devices separately.

**[Recorded mixes · rc.7](INSTRUMENT_MIXES.md)** — Tested scope is two opt-in insert chains and constant-tempo loop auditions. Further instruments, controller capture, device qualification and longer material need independent evidence.

**[Forge Room · rc.6](FORGE_ROOM.md)** — Next review decay, velocity transitions and repeated notes with players. Continue string and bass staging after checking existing editions. No separate rock and jazz counts for one kit.

**[Time stretch and local song forms · rc.5](STRETCH_AND_FORM.md)** — Next measure varied polyphonic and drum material with listeners. Implement tempo maps and qualify write automation separately. Continue real device work.

**[Shared dynamics · rc.4](CLIP_AND_SIDECHAIN.md)** — Next qualify general pitch-preserving stretch, time maps and larger automation matrices. Run hardware listening and mobile export checks before promoting the candidate.

**[Local versions and scores · rc.3](LOCAL_VERSIONS.md)** — Verify recovery across real device interruption and low storage. Continue catalog work with asset-level deduplication, pitches and audition tests. The 1,000-item target remains open.

**[Shogun Grand · rc.2](SHOGUN_GRAND.md)** — Verify device budgets and decay before expanding the piano. Next prioritize independent recovery, editable genre projects and shared processor evidence.

Follow the [professional queue](PROFESSIONAL_PROGRAM.md) in dependency order. Existing milestone sections below retain their historical scope.

## After the long mix pass

1. Use physical iPhone Safari and audio hardware to verify first tap, pause, calls, input permission, speaker routing, cold restore and audible output. Require the same saved song after restart.
2. Repeat the combined mix probe on slower devices at observed render sizes. Check sustained heavy sessions, first mixer paint and cable loopback independently.
3. Check long high-resolution files, dynamic sends, automation and sustained decays around 90-second joins against a continuous reference, including normalized output.
4. Evaluate separated material, damaged recordings and editable MIDI with independently licensed multitracks. Keep automatic processing off and external weights out of the application.
5. Audition restored Afterglow patches against the archive across hardware and older readers. Maintain local editing, recovery, release retention and the existing cloud-off deployment.

## Production audio clock · December 17

Verify a single running clock on an iPhone with a real hardware route across foreground changes and interruptions. The compiled browser regression test covers initial playback.

## December 17 · next acceptance work

1. Repeat the isolated runs with physical loopback on the intended USB and built-in outputs. Log callback headroom and browser underruns independently. A successful run on one host does not qualify other interfaces.
2. Qualify native Safari on an iPhone with permission denial and grant, interruption, background return, offline reopening and a cold restart.
3. Compare sustained sampled voices at their roots and transposed boundaries. Verify release length and velocity transitions on speakers and headphones.
4. Keep the acoustic study independent of auto-loaded assets. Track distinct raw recordings separately from repeated embeddings, MIDI scores and synthesized zones.
5. Repeat [recorded-stem evaluation](NINJA_PRODUCER_AUDIO_REVIEW.md) on independently authorized performances and test more restoration defects. General vocal isolation and model redistribution remain unapproved.

## First-visit offline recovery

Follow up on physical Safari before declaring mobile acceptance. Verify the new-tab path after disconnecting during first startup. Check the Offline indicator and the recovered song again after a cold browser restart.

## Playback and voice qualification

1. Repeat sustained 128-track playback with mixer changes on target audio hardware and under contention. Require zero browser underruns, uninterrupted transport and full spectral presence.
2. Repeat trusted iPhone onboarding, playback, save, offline restore and two-tab updates on actual hardware. Simulator setup and emulated WebKit results must remain distinct.
3. The five finite voice generators, modulation recall, SFZ and kit mappings and arrangement scores are implemented. Continue listening tests and velocity balancing.
4. The CPU file tool requires separate authorization for the model. Evaluate real approved multitracks before claiming vocal isolation, general restoration or transcription accuracy.

## December 15 · Follow-up priorities

1. Reproduce and eliminate the last [128-track underrun](STUDIO_STRESS.md). Repeat with dense synth and insert sessions, physical interfaces and longer runs. Retain the zero-underrun criterion. Profile memory on smaller devices before expanding the WAV limits.
2. Test first-use recovery on physical iPhone Safari, slow storage and constrained networks. Keep earlier release assets for returning tabs. Observe initial CSS headroom.
3. Evaluate [whole-song analysis](NINJA_PRODUCER.md) on long releases and reverb tails. Measure timing and false positives against licensed multitracks. Evaluate onsets, note lengths and restoration artifacts before offering [model tools](NINJA_PRODUCER_AUDIO_REVIEW.md). Check the exact redistribution terms separately.
4. Listen to the [new presets](SHAPE_SYNTHS.md) and [loop sets](VAULT_ORIGINALS.md) on speakers and headphones. Track unique material separately from MIDI representations and variations.

Portable v2 remains the default. The [v3 compatibility procedure](PORTABLE_BACKUP.md) needs no database migration. Hosted Dojo acceptance remains separate and production stays local.

## December 14, 2026 · Production assistance

- **Implemented for local review** — [Ninja Producer](NINJA_PRODUCER.md) works with the existing engine, editor, project storage and free exports. The release checks include signal fixtures, editing and companion simulations. No hosted database migration accompanies this change.
- **Before exposure** — audition dense and sparse passages on headphones and speakers, compare live and offline automation, check a physical iPhone and repeat save and restore with representative large sessions. Keep Dojo Cloud disabled. Submit a PR and publish only with release authorization.
- **Optional model qualification** — validate the selected local model and any approved external account on known instructions, including refusals and costs. Keep ordinary usage independent of models. A [shortlist](NINJA_PRODUCER_AUDIO_REVIEW.md) documents the separate rights, resource, signal and listening requirements for future audio models.

## December 13, 2026 · Recording delivery checkpoint

The P1 catalog now carries 493 individual recordings and five recorded loops, separate from playable preset and factory zone totals. Keep the 19 original recipes usable during network failures. Future collections need a reviewed inventory, a stable path for prior clients, new byte and memory measurements, and playback checks under the same P0 criteria. Physical monitoring, device latency, long exports and sustained large-project editing remain open. Production stays account-free with Dojo Cloud off.

Ship the reliability work on the dedicated development branch in independently reviewable commits. Keep the established Shotgun Ninjas styling, existing audio workflows, and [Free Product Policy](../FREE_PRODUCT_POLICY.md). Competitive parity is an acceptance program with measured exit criteria. The [feature matrix](FEATURE_MATRIX.md) records each current workflow, the remaining gaps, dependencies, and evidence.

## Dependency order and exit criteria

| Priority | Milestone | Builds on | Evidence required to close |
| --- | --- | --- | --- |
| P0 | Audio reliability and measurement | Existing Tone/native graph, release gate, current project format | Reproduce the reported failure or isolate a source-confirmed lifecycle defect. Exercise unlock, Play, Pause, Stop, Panic, seek, loop, edit, source replacement, and ten-minute built playback. Capture scheduling/event count, long tasks, output continuity, and resource growth across repeated runs. |
| P1 | Instrument fidelity and licensed content pipeline | P0 · bounded loading/voice ownership | Compare live and offline attack, RMS, pitch, decay, and sampled zones. Audition on reference monitoring. Require verifiable rights, pinned source identity, deduplication, per-pack upload and cache budgets, and recorded catalog acceptance. |
| P2 | Recording, timing, and editing | P0/P1 · transport clock, compatible project model, reliable media references | Establish microphone/line capture and recorded alignment across supported physical interfaces and browser/device combinations. Deliver deterministic undo for trims, cuts/fades, take lanes and comping. Verify MIDI timing, tempo maps, velocity, and import/export interoperability. |
| P3 | Mixer topology, automation, and DSP | P0–P2 · graph lifetime and shared parameter capability model | Establish live/offline parity for each supported effect and automation curve. Verify bypass, sends and buses, gain and dynamics, detector response, graph teardown, and stable state across mute, solo, and undo. Count 60+ effects only after distinct algorithms pass functional and parity tests. |
| P4 | Project persistence and offline recovery | P0–P3 · stable data model and media ownership | Recover from interrupted writes, duplicate-tab conflicts, quota limits, stale service workers, missing media, and old-version restore. Keep save/load and portable project restore independently usable without network access. |
| P5 | Export fidelity, formats, and resource bounds | P1–P4 · shared mix plan and source graph parameters | Compare live and offline fixtures. Validate stem identity, timing, tail handling and repeated deterministic renders. Add verified sample rate/bit depth options and cancel/failure recovery. Qualify long renders and ZIP generation against bounded memory. |
| P6 | Interface quality | P0–P5 · stable controls and error states | Preserve Basic/Advanced parity for shared project state. Complete touch and keyboard editing, screen reader, zoom, reduced-motion, and Chrome/Edge/Firefox/Safari desktop/tablet/phone workflows. |
| P7 | Capacity qualification | P0–P6 · measured scheduler, graph, persistence, routing and layout behavior | Qualify 128-track projects via a defined workload and reference device tiers. Report live and export resource ceilings separately. |
| P8 | Optional cloud synchronization and real-time collaboration | P4/P7 · stable revisions, portable assets, opt-in identity and permissions, authorized infrastructure | Design versioned project operations and blob access before building sync. Prove conflict handling, reconnect/offline convergence, invite/revoke authorization, asset integrity, version restore, deletion, and local-first independent operation. |
| P9 | Advanced creative and interop features | P1–P8 as needed · DSP budgets, stable edit transactions, data consent | Qualify pitch-preserving stretch, tempo mapping, reversible freeze, and intelligent assistance independently. Maintain remote plugin restrictions until execution isolation, asset rights, and dependable live/offline behavior are proven. |
| P10 | Business and ecosystem options | Paid-market, legal, and product-policy review | Subscription and marketplace concepts require owner decisions and external authorization. The published Studio remains free under its policy. Preserve account-free production and export in all release acceptance tests. |

### Current milestone

Dojo Sessions supports file-based reviews and a separately configured cloud workspace. Staging is the next dependency for real email authentication, production database and object storage, backup restoration, and revocation checks. Continuous synchronization and safe application of granular remote edits remain follow-up work. Sound Vault has 13 original assets and a separate staged acoustic pack. Continue rights and listening review before promoting recorded assets into hosted storage. [Content and cloud feature matrix](FEATURE_MATRIX.md#content-and-cloud-milestone)

The mixing milestone delivers reusable native bus effects and automation, per-track signal controls, offline vocal editing, input tuning, mastering measurement, high-resolution WAV, and separate dry-source and processed stem exports. Finish signal-driven sidechains and track insert parity before expanding the effects catalog. Qualify vocal correction on real recordings and reference devices before routing it into live monitoring. Mastering DSP expansion follows validated loudness and peak measurement. FLAC needs a compatible encoder and decoded fixture checks. [Feature matrix](FEATURE_MATRIX.md#mixing-and-production-milestone)

P0 starts with a checked-in baseline, issue review, local production fixture, source-confirmed audio ownership or scheduling defects, targeted regressions, and the release gate. Source evidence and current measured evidence are recorded separately in [Audio engine](AUDIO_ENGINE.md), [Performance benchmarks](PERFORMANCE_BENCHMARKS.md), and [Release checklist](RELEASE_CHECKLIST.md).

The existing recording, editing, mixing, persistence, and export paths stay in use while later milestones qualify improvements. Keep features that have no working audio implementation out of normal selection paths, or provide accurate unavailable states. Preserve imported legacy data when a currently unavailable setting is encountered.

The P0 route-exit patch puts playback, count-in and pending capture cleanup under the transport provider. Browser regressions exercise logo navigation, browser Back, reopening Studio and late microphone permission. Finalizing and saving an unfinished take during navigation remains a separate recording workflow. Keep that work separate from cross-tab project conflict handling in P4.

The previously reported desktop MOD overlap did not reproduce at 1480 × 940 on OperatorOS. A tall piano inspector now has a pointer and keyboard regression at that size. Keep other display scales in P6 device testing. Stems and DAW Pack still use older progress reporting and belong in P5 export verification.

December 12 addressed stale preview and automation ownership, repeated saves and odd-byte sample interoperability. Reference monitoring, physical-device latency and broader mobile Safari qualification remain open. [Local content intake](SAMPLE_LICENSES.md) distinguishes optional imports from the 19 built-in Sound Vault entries.

The next-generation audio milestone adds fractional arrangement clocks, imported multisample instruments, pinned factory-media staging, diagnostic source counts and manual input alignment. Project tempo and meter editing still requires a persisted map, clock transitions while editing, and matching offline and MIDI conversion. Broader SF2 and SFZ controls require shared DSP and parity tests before exposure.

Factory promotion requires rights-checked recordings for each advertised family and articulation, measured memory and download tiers, playback and listening acceptance, and authorized versioned storage. Reversible freeze needs a rendered audio path with clear ownership of the original notes, routing, and effects. It remains separate from existing WAV and stem bounce. Expanded synthesizer topology, wavetable and granular synthesis, arpeggiation and general modulation routing require independent audio tests.

The multitrack workflow milestone adds track commands, source-preserving arrangement edits, expanded note editing, banked patterns with MIDI output, and browser input metering on the existing engine. The next editing and recording milestones need clip gain and envelope parity, project-clock tempo and meter integration, worklet capture, and a take ownership model. Routing and scene launching need explicit graph and transport behavior before exposure. The [multitrack feature matrix](FEATURE_MATRIX.md#professional-multitrack-workflow-milestone) records acceptance by area.

Reference exclusion depends on the new renderer. When rolling a project back to a build without reference-track support, mute any reference lanes before rendering. IndexedDB format and schema version are unchanged. The new optional fields keep previous project data readable.

### Roadmap targets

| Target | Release accounting rule |
| --- | --- |
| 128 tracks | Specify active versus present tracks, media length, voice count, effects load, device/browser, and peak resource figures. Publish the workload, continuity results and limits. |
| 500+ instrument presets | Count only independently reviewable configurations with meaningful authored or sampled behavior. Exclude labels, duplicate mappings and transposition-only variations. |
| 10,000+ sounds and loops | Count unique cleared recordings or loop assets with provenance and content identity. Exclude aliases, format conversions, pitch variants, and duplicate copies across packs. |
| 60+ effects | Count independently useful processing behavior, with parameter controls, signal fixtures, and a documented live/offline path. Count each distinct processor once. |
| High-resolution audio and professional recording | Verify actual sample rate, bit depth, channel declarations, frame count and baseline signals. Separately measure end-to-end physical capture and monitoring latency with a reproducible device setup. |
| Desktop, tablet, mobile, sync and collaboration | Qualify actual devices and browser capabilities. Verify local recovery and cloud reconciliation with network interruption, stale revisions, and revoked access. |

## Reversible rollout

Project writers emit v12 only for the new mixer fields, effect kinds or curves. Clearing the v12 controls from a disposable copy restores compatibility with the previous writer. An older Studio rejects a v12 project at import before decoding media. Preserve the original portable project and audio assets for rollback.

Mixer routing uses optional project fields. Projects with custom buses use project format v9 to protect routing from older readers that would otherwise discard it. Projects with no custom routing retain their existing v7 or v8 writer format. The IndexedDB database version and media keys stay the same. Before rolling back, retain a v9 project backup. For an older build, use the current Studio to save a separate copy with custom buses removed, or transfer a routed mix and WAV stems. The compatibility copy plays its tracks directly through the master and preserves their source media.

Project format v10 protects configured bus inserts, active bus solo, automation and bus sends from older readers. Before rolling back to a v9 reader, retain the original v10 backup and render the routed mix and stems. To keep editable source tracks in v9, save a separate copy with the four advanced bus settings cleared. The copy retains its basic groups, track sends and original media, and plays without the advanced processing. No IndexedDB migration or media rewrite is required.

Project format v11 protects automation that targets specific bus inserts or aux sends. For an editable copy in a v10 reader, keep the original backup, then clear the points from those lanes in a separate copy. The copy preserves base insert and send levels, volume and pan automation, routing, and media. The IndexedDB database version stays the same.

1. Start from the recorded branch point with a clean status. Keep working changes and milestone commits on the dedicated development branch. Use the hosted PR gate before a production integration.
2. Keep the initial milestone free of database, IndexedDB schema-version and production configuration changes. Test existing IndexedDB and portable JSON fixtures through the actual user workflows.
3. For a later persistence change, document each previous schema or format accepted. Test an interrupted migration, preserve original media until integrity checks pass, and test an export/restore before retiring a reader. Treat IndexedDB version increases as forward-only for that browser profile. A compatible reader or tested portable recovery is required before a production migration.
4. Roll back an application-only regression with a targeted revert or redeploy of the last validated build. Verify `/`, `/studio`, worker update behavior and project access afterward. For a schema or asset migration, execute the tested recovery process for that release and preserve the prior data copy until acceptance.
5. Run workspace type checking, the available source guards, unit and browser tests, audit, production builds and a static preview after each milestone. Record target browser/device and test limitations. Publishing, remote pushes and infrastructure changes follow the authorization and review gates in the [release checklist](RELEASE_CHECKLIST.md).
