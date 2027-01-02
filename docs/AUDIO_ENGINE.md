# Studio audio engine

[Direct WASM · rc.27](DIRECT_SYNTHESIS.md) uses independent lane origins for off-grid attacks, a device-sized queue, generation resets and continuous DSP state across offline windows. The original external worklet experiments remain separate.

## Sound Library previews · rc.26

Native one-shots bypass the compatibility context’s activity tracking. Each preview channel connects to the master and registers with its existing silent activation source when present. Disposing the preview disconnects only that channel. The native path adds no source. To roll back this change alone, restore the earlier preview connection and remove `connectPreviewChannel`. The earlier Firefox silence may return.

[Optional renderers · rc.26](INSTRUMENT_MODULES.md) run pinned FluidSynth and sfizz modules before the audio thread receives any notes. The existing mapped instrument handles all live and offline timing, controller events, voice limits and routing. The 37-frame test measures that path. It does not qualify the two direct worklet trials.

## Instrument event timing and resident PCM

See the [backend audit](KEYBOARD_FIDELITY.md#architectural-audit). A shared event list uses absolute audio seconds, stable ordering and MIDI velocities. An idle mapped instance can restore its selection independently of other tracks. For high-rate output, standard-rate instrument media stays at a bounded preparation rate. Source nodes convert it into the existing graph. Loop positions stay in seconds. Clip and master export rates are unchanged.

## Buffer requests on the compatibility path · rc.25

When native listener controls or hold automation are unavailable, Studio needs Tone's compatibility layer. Returning before latency selection left that layer to create an interactive context on first use. The [bootstrap](../artifacts/studio/src/lib/audio/toneContext.ts) now creates the wrapped context through Tone's own factory and installs it before any singleton reads the clock. A separate marker prevents a second context during module reload. Native clip sources still resolve the browser context underneath the wrapper.

[Production and development cases](../artifacts/studio/tests/pcm-production.spec.ts) count browser constructions before application imports. The three cases are Balanced, Dense Mix and rejection of the Dense Mix render size. Chrome with native hold removed in an isolated profile and Firefox both requested interactive latency in all three cases before the fix. All six development cases then passed. Dense Mix requests 80 ms and 768 frames. A rejected block size retains the requested latency. Each case ended with one running clock.

### Capacity limit

The combined stress project has 128 tracks, 128 compressors and eight live synths. Before activating the clip paths the wrapped Chrome run usually detected only eight frequencies. After activation all 128 were present, yet an interactive buffer could not keep up. Measuring the master alone reproduced the problem without monitoring hundreds of silent helper connections. In 60 seconds at 48 kHz, Chrome delivered 128-frame blocks and advanced 42 seconds. Firefox advanced 50 seconds and reported no hardware underrun counter. Both missed synth starts.

In a diagnostic browser session that explicitly requested the Dense Mix options, Chrome accepted 768 frames, started 320 oscillators in 40 seconds and reported zero underruns. Firefox still ran slowly. This trial established that forwarding the preference helps where the browser can honor it. It does not establish support for that load on Firefox. Always check actual timing, starts and spectrum together.

## Firefox clip playback · rc.25

A local production preview exposed a silent imported clip in Firefox 150 on Windows. The same two-second regression was reproduced in development on the first rc.25 merge. A separate four-second listening project reproduced the silence on local rc.24 and rc.25 builds. This is a local reproduction using the source of the deployed release. The public editor, gallery and export probes check other workflows.

### Isolating the failure

The test imported a generated 48 kHz WAV with a 500 Hz tone. A single buffer started on the running Studio clock. The track filter output contained the tone, but no destination feed contained it and the master meter stayed at its −60 dB floor. Keeping the same source playing and attaching the master's existing zero signal to that filter produced a destination peak near 504 Hz and a meter reading of −31 dB. The 4,096-point analyser resolves about 11.7 Hz per bin. It ran on a side connection to the browser destination feed. No output recording was saved.

On a browser using the compatibility context, a native source connects directly to the browser filter. The wrapper can leave the rest of that track inactive because it never observed an incoming connection. [MasterChain](../artifacts/studio/src/lib/audio/master.ts) now attaches its existing silent signal to each realized track filter on that path. [The voice](../artifacts/studio/src/lib/audio/engine.ts) releases just that destination before disposing the filter. The native context path has no activation signal. The repair adds no clocks, per-track sources, saved fields or permission requests. More downstream processing can remain active on a wrapped context. Measure dense wrapped sessions separately from native Chrome.

### Reproduction

Run the [clip playback case](../artifacts/studio/tests/pcm-production.spec.ts) in development and on the static build. It imports an independent project, enables audio, starts playback, checks the master, mutes for a full loop, unmutes and stops. The track must raise the master above −50 dB both times and mute and Stop must reach the meter floor. Chromium exercises the compatibility context by removing the native hold method in that disposable profile. Firefox used its unmodified path. Both failed at the first signal check before the fix and passed after it in development.

The [lifecycle case](../artifacts/studio/tests/audio-continuity.spec.ts) repeatedly realizes a second track, keeps the first connected and forces an output attachment error. Both browsers observed exactly 14 attachments, 14 matching releases and zero remaining test links. The four-second Firefox development probe found the expected frequency on the master after both compressor sequences and across the loop, with one source start. Listening through a device and accepting real recordings remain separate.

For [rc.25 interrupted fades](MIXER_ROUTE_REVERSAL.md#interrupted-fades--rc25), preserve a shortened linear ramp before anchoring its replacement on browsers without native hold support. With zero reported base latency, allow 24 ms for graph connections before counting a new delay. Hot compressor replacements measure readiness after connection. The 12 ms fade and cleanup clock stay unchanged.

For live changes, [rc.24](MIXER_ROUTE_REVERSAL.md#dense-mix-route-timing--rc24) caps the lead at the reported base latency and the larger of 12 ms or two render blocks when the block size exceeds 128. Other contexts keep the 12 ms cap. The fade duration, compressor lookahead, compensation fill margin, initial connection and export schedule stay unchanged.

Showing a [large mixer](STUDIO_STRESS.md#rapid-mixer-trial) changes which headers are drawn. Meter activity still follows proximity to the viewport. Offscreen channels continue through the same live graph and clock. Include synthesized retriggers and all 128 reference frequencies during mixer interaction.

[rc.23](MIXER_ROUTE_REVERSAL.md#render-block-boundaries) starts both sides of the 12 ms crossfade at the later of the edit time and the new compensation delay plus one render block. A connected delay can be reused on undo without the fill margin. Initial playback, compressor lookahead, offline rendering and the shared clock are unchanged.

[rc.22](MIXER_ROUTE_REVERSAL.md) keeps scheduled source automation and active inserts on their original processor when a conflicting route can instead use a new plain destination. The lead, fades, master clock and offline rendering remain unchanged.

[Mixer edits · rc.21](MIXER_ROUTE_REVERSAL.md) use the live context’s reported base latency, capped at 12 ms, to schedule gate fades. Compressor and cabinet warm-up can require longer. No extra buffer enters the signal path. New track attachment and offline processing stay immediate.

[Explicit project opening](PROJECT_OPEN.md) retains the existing stop, store reset, recorder cleanup and editor restart. The navigation entry carries an ID only. Hydration and missing-media checks still run at startup.

[Vault search](INSTRUMENT_DISCOVERY.md) uses the existing verified preview loader and live master path. The public gallery starts an HTML audio element on explicit Play. Its time display uses media events, with no Studio clock or extra rendering loop.

The [Palm Room](PALM_ROOM.md) layer and choke tests use the existing live engine and offline player. The high and low bongos use separate choke groups. Triggering a mute on one leaves the other ringing. The bank uses 16 voices and the shared transport clock.

**[Stereo export ceiling · rc.16](TRUE_PEAK.md)** — Measure reconstructed peaks at 8×, apply common gain and measure again. Leave 0.25 dB of reserve below the selected ceiling. Live playback, stems and float WAV use their previous paths.

**[Winds, installation and pitch editing · rc.15](WIND_INSTRUMENTS.md)** — 134 looped tones and 148 short attacks across five banks. C0 and C♯0 select sustained and short. D0 selects recorded vibrato or mute where available. [Pitch editing](MANUAL_PITCH.md) targets monophonic recordings offline.

**[Cabinet responses and vocal cleanup · rc.14](CABINET.md)** — Load short mono or stereo impulses. The automated wet mix uses the existing insert parameter. De-essing attenuates a selected band dynamically. Noise reduction estimates steady room tone. Both render in [Vocal Lab](VOCAL_CLEANUP.md), outside the live mixer.

**[Bowed strings · rc.13](BOWED_INSTRUMENTS.md)** — MIDI 12–14 switch bow, spiccato and pizzicato. The 68 sustained zones have crossfaded loop boundaries, two recorded layers and 8 or 12 voices per track. The remaining 239 are short strokes or plucks.

**[Glide, rhythm and lossless mixdown · rc.12](BASS_AND_EXPORT.md)** — Oscillator pitch slides linearly in semitones. New attacks release the previous oscillator over four milliseconds. The shared integer quantizer feeds stereo FLAC in bounded batches. Compare decoded samples before assessing compression size.

**[Recording and reversible editing · rc.11](PCM_RECORDING.md)** — The optional worklet passes reusable PCM blocks to a 24-bit encoder. Punch is gated by the scheduled transport edge. The [freeze command](TRACK_FREEZE.md) reuses the dry stem renderer and retains live routing.

**[Recorded bass and guitar · rc.10](FRETTED_INSTRUMENTS.md)** — Hollow Five supports a short articulation, release samples and three pluck dynamics. Bolt Five uses two pick velocities. Cedar Nylon uses gain over one dynamic. Neon Bridge uses two takes per layer with single dynamics at the top.

**[Ninja Audio Engine 2.0 · rc.9](ENGINE_2.md)** — One voice interface handles live Tone and native notes. Mapped banks share validation and a scheduler. See also [sample-worklet timing](SAMPLE_WORKLET.md) for opt-in kick and snare.

**[Reference sessions · rc.8](REFERENCE_SESSIONS.md)** — Audition uses the same bounded eight-beat render as genre scores. The preview source skips the render’s warm-up using its returned start frame.

**[Recorded mixes · rc.7](INSTRUMENT_MIXES.md)** — A visible filter display samples the connected node at 241 frequencies, combining its complex response with the dry path. Compressor meters read the pre-blend wet detector.

**[Forge Room · rc.6](FORGE_ROOM.md)** — The existing SFZ player alternates positions 1 and 2 in each zone pair. Open and closed hats share a choke group. One-shots keep their natural duration after key-up.

**[Time stretch and local song forms · rc.5](STRETCH_AND_FORM.md)** — WSOLA uses one linked alignment for both channels and preserves dry takes. A worker renders PCM once. Playback and export consume that same file. Real-time warping remains open.

**[Shared dynamics · rc.4](CLIP_AND_SIDECHAIN.md)** — The native sidechain uses post-fader track audio. Processed stems can render the detector without including it in the mix. Region gain and fades are applied before track processing.

**[Local versions and scores · rc.3](LOCAL_VERSIONS.md)** — Genre previews render the actual two-bar chorus with the existing offline engine. Project BPM is applied to editable event times. Audio playback rate is unchanged. Vault cancellation, project replacement and Panic retain ownership.

**[Shogun Grand · rc.2](SHOGUN_GRAND.md)** — SHA-verified FLAC becomes project-owned PCM16 WAV through the existing SFZ subset. The shared player has 16 or 32 voices. The lab FluidSynth trial is outside the runtime.

For the shared scheduler, controller and resource limits that govern new instrument profiles, see the [backend audit](PROFESSIONAL_PROGRAM.md#instrument-path).

## Dense mixes and windowed output

Dense Mix requests an 80 ms context and 768-frame render quantum. A browser can ignore either option. If construction fails, retry with just latency, then legacy defaults. Other modes keep their normal request. Check the actual base latency, quantum, oscillator starts, clock and browser playback statistics separately. Bypassing a compressor removes it from the chain. Mixer strips share visibility tracking.

WAV and FLAC files above 180 seconds render in 90-second sections with six seconds of graph warm-up where available. Earlier sustained notes can extend history. Mix on the original sample timeline, compensate delay once per section and blend a 25 ms overlap at unity sum. Keep a single dither sequence and one metadata header. Normalization measures the full peak then repeats rendering. This trades rendering time for memory. Very long decays and non-repeatable sources can differ, so audition joins. A section requiring more than 512 MiB of master PCM fails explicitly. The WAV RIFF limit, decoded media, encoded file storage and browser memory still apply. Long FLAC output needs separate qualification. MP3 and direct PCM consumers keep their existing single-buffer limits.

## Production audio clock · December 17

Track contexts from before the bundle loads. Studio's own context marker misses earlier clocks. The native bootstrap precedes Tone's singleton exports in the production bundle. Compatibility fallback remains available.

## Stereo meter ownership and resume

Stereo meter readers are reference counted by track ID. A hidden or unmounted final strip releases both channels of its observation graph, including the splitter. A later visible read recreates them. The clip history path remains independent. The release method tolerates a second cleanup and follows voice replacement.

A suspended or interrupted context during active playback or recording makes Enable Audio available again. Automatic page lifecycle callbacks never invoke unlock, restart the transport, clear a recording or lift Panic. The retry uses the same clock. A rejected gesture leaves a visible error and the ability to try again.

## First-visit offline recovery

The first-visit recovery change leaves the audio context, graph and scheduler unchanged. The failing tab retains Panic and recovery export. Stop audio and export unsaved edits before resuming a saved version in a fresh tab.

## Dense Mix option

For large playback-only sessions select Dense Mix in Settings, save and reload. The app requests a numeric 80 ms latency hint. Select Low and reopen before live monitoring or playing a controller. Default Balanced is unchanged.

## Region playback

A decoded recording feeds the existing filter through a native buffer source in the single Tone context. When the loop period equals the available region length within one sample, the source loops with a finite scheduled stop. Each transport callback extends that stop one cycle. BPM or loop changes stop renewal, and Stop, seek, pause and disposal disconnect the sources. The shared transport start hook observes offsets inside regions on resume. The user can choose Playback in Settings for dense mixes and Low for live keys. Save and reload before measuring browser-dependent latency.

## December 15 · Playback and offline work

Dry tracks avoid unused sends and feedback paths. A fixed single biquad and pan/volume stage handle the track filter and placement. The Studio mixer still owns mute and solo. Distant strips mount controls on visibility or focus. Scrolling does not tear down open editors or create a second transport.

Long modeled WAV jobs enqueue future notes in 12-second groups on one offline context with a one-second lead. Ongoing notes and tails stay on the same graph. Browsers without suspend and resume retain eager scheduling. [Reproduction and limitations](STUDIO_STRESS.md) include the full PCM allocation.

[Whole-song Producer](NINJA_PRODUCER.md) uses separate bounded analysis windows with pre-roll. Its summary ends at the song boundary. [Shape](SHAPE_SYNTHS.md) interpolates sound parameters and commits an explicit edit. Vault loop scores insert ordinary notes alongside the existing audio option.

## Producer measurement and preview

[Producer](NINJA_PRODUCER.md) uses the native offline export path for at most 12 seconds from a chosen bar. It renders the master and each audible, non-reference channel separately. Muted and solo-excluded tracks are skipped. An isolated contribution through the master chain can differ from that channel's contribution under full-bus dynamics. The dialog lists render limitations.

The worker receives transferable copies of channel data. It measures peaks, loudness, balance, correlation, energy by band, activity and overlap. Pitch and rhythm detail run on the master and chosen channel. A single-voice periodicity estimate and transient heuristics create editable MIDI suggestions. A sustained tone or broad-band consonant can trigger a false positive. Treat phase, masking, sibilance, decay and dynamics as listening prompts.

A and B share a protective monitor trim, calculated from the larger sample peak with at least 3 dB attenuation. Shorter sides are padded. The existing master audition uses the one live context. Cancellation, transport changes, Panic and closing retire pending playback. Comparison does not alter project levels.

Native offline track automation follows linear volume and pan lanes, including range offsets and send routing. `linearAutomation` skips a track with more than 32 lanes and bounds accepted points to 1,024 per lane and 16,384 per render. Custom bus automation has its own scheduler. Check warnings for unsupported curves, targets and modulation. Drum noise is seeded per event to reduce spurious A/B differences. Other sources of variation and real-time synthesis can still differ from a bounce.

## Repeated fallback metronome ticks

A Tone clock callback owns its schedule ID. A cleared callback cannot trigger a click after re-enabling the metronome. The fallback voice owner's last start persists across projects. Overdue callbacks that collapse onto the same frame advance the beat count without retriggering the oscillator.

## Sound Vault recording playback

The first preview gesture unlocks the existing Tone context. Verified WAVs decode serially and one player feeds the shared master. Only recorded loops repeat. Network cancellation, a silence generation and a project load revision protect asynchronous work. Dispose the voice on selection change, preview stop, Panic, replacement, close or natural end. Preview checks a 96 MiB decoded PCM budget at the current context rate. At 192 kHz the two longest stereo recordings may exceed it. The original files remain downloadable.

Add uses the WAV frame duration at source speed by default and rounds the playhead to a quarter beat. The five catalog loops support [Fit preview and insert](STRETCH_AND_FORM.md) within 50–200% duration. The worker renders an independent take with the source muted underneath. A matching whole-beat loop can join the running arrangement at its current position. Check for “Playing on the project grid.” Other previews start independently. See [loop sync](INSTRUMENT_MIXES.md#preview-against-a-running-arrangement). Downloads keep the original bytes.

## December 12, 2026 · Scoped teardown

Replacing a project cancels both playing and loading preset previews before fallback synthesis. Microphone startup uses a unique request identity, including after a track ID is reused. Track removal retires automation setters and their closures. When a Tone 15 effect is disposed, detach only its internal crossfade panner from the context constant. The guarded lookup is version-sensitive. Recheck the traced connections on a Tone upgrade.

For SFZ input, a complete odd-length final WAV data chunk may end at both RIFF and file boundaries without an alignment byte. Truncated samples and partial frames still fail inspection. This was observed in 47 mono percussion recordings. The offline staging flag `--held-notes` emits a 250 ms release for sustained guitar notes and leaves the default one-shot mapping untouched.

Audited on December 8, 2026. The implementation lives under [`artifacts/studio`](../artifacts/studio).

Sound Vault auditions are generated only when requested and play through a disposable player on the existing master bus. Preview start uses the engine's audio clock. Changing the selected sound or preview settings, closing the catalog, and Panic release the player. Browser tests verify a preview produces measurable signal and stops without changing the project. Shared project updates stay outside the active graph until a user loads a saved local copy.

## Live signal path

`toneContext.ts` installs one browser-owned `AudioContext` into Tone before building instrument graphs. The native context requests the browser’s interactive latency profile. `audio.unlock()` resumes it from a user gesture, and Play and Record recheck the actual context after suspension. `toneConnection.ts` handles connections between native and Tone nodes. UI state tracks transport controls, while Tone Transport and the AudioContext own event time.

The `AudioEngine` singleton owns tracks, voices, transport IDs, the metronome, preview playback, the master chain and capture monitoring. Drum scheduling uses the lean native voice for standard playback. Melodic tracks use modeled or sample-backed voices. Available factory samples load asynchronously, and the engine can promote a modeled voice while playback is stopped. User sample instruments and pad assignments have their own decoded-media and voice lifecycles. The arranger reads the current voice from the engine in its callbacks so a replaced preset can take effect against previously scheduled events.

Track output passes through its filter and enabled inserts to a channel, with post-fader sends into the shared effects buses. `master.ts` owns the shared compressor, soft-clip, width, safety compressor, limiter, makeup gain and output metering. The checkout includes an opt-in `VITE_STUDIO_ENABLE_AUDIO_WORKLETS=1` profile for worklet DSP and scheduling experiments. The standard build uses the production fallback path. Measure the chosen profile independently before making any public latency or CPU claims.

## Transport and recording ownership

`useTransport.ts` creates one mounted transport provider for the desktop and mobile workspace, keyboard shortcuts and MIDI control. It stages project notes and players by schedule revision, yields between tracks, and tracks preparation and intent generations. The engine tracks transport IDs and disposable player resources. A playback-effective edit makes the prior preparation stale. The next eligible Play or Record prepares the current revision.

The live arrangement resolves note, clip, loop and seek positions against Tone’s tick clock and reads the playhead from that same clock. It keeps fractional ticks, including offsets smaller than one pulse at Tone’s 192 PPQ. `musicalTime.ts` provides an independent timing model with configurable PPQ, piecewise quarter-note tempo conversion, and bar, beat and tick lookup across bar-aligned meter changes. The current project format and controls still use quarter-note coordinates, a single BPM and 4/4. Tempo and meter editing, persistence and time-varying offline rendering need their own integration.

Mapped arrangement hits and releases share an audio-time queue. Tone's existing context tick drains it after the transport publishes note anchors. The queue retains 50 ms of the lookahead window for later anchors that can move a hit earlier. Projects with mapped instruments use a callback interval of at most 25 ms to reserve time for submitting audio. Live playback and offline rendering use the same retrigger durations, velocity floors, and timestamp ordering. At a shared timestamp releases precede attacks, followed by authored clip order and note order.

Pending hits retain their original voice ownership and absolute audio times across loop wraps. Schedule removal, instrument replacement, Stop, Panic, and seek retire stale work. Pause preserves hits strictly before the transport's effective pause time and lets those notes release.

`recorder.ts` captures note attacks and releases against transport position and records microphone data through native `getUserMedia` and `MediaRecorder`. Stop captures note timing before resetting the playhead, clears the count-in timers and restores the saved metronome setting. The recorder measures take length when Stop is requested. A vocal take finalizes asynchronously while the transport is available for the next user action. The Stop coordinator commits the finalized clip and preview once, with the original track and project revision. Panic and project replacement invalidate in-flight capture and use the recorder cancellation path to release microphone resources.

Panic cancels owned schedules and pending events, stops preview and drums, closes microphone monitoring, and attenuates effect tails. Normal Stop releases live notes and preserves natural tails and reusable arrangement schedules. Full disposal also releases track graphs, master resources and worklets.

When the Studio route unmounts, its transport provider revokes pending Play and Record actions, cancels count-in and clip preparation, releases recorder resources and hard-stops the engine. The transport flags return to idle without resetting the project or disposing the shared graph. Previously committed takes remain in the project. An unfinished take is cancelled, as it was before this change. Reopening Studio reapplies the project metronome setting and prepares fresh arrangements on Play.

Settings saves a manual recording input offset of 0–500 ms on the browser. Vocal placement uses the position and tempo sampled on the native context when capture starts after permission. Compensation advances new clips and clamps placement at beat zero while retaining the original media bytes and duration. The separate output latency reading is a browser estimate. Physical loopback is still required to measure the correct input offset.

The shared audio context also owns the count-in completion callback. The visual beat indicator updates independently. Suspension pauses the completion handoff until the audio clock advances. Stop, Panic, project replacement, and route exit cancel the pending callback and the display interval.

## Offline rendering

`export.ts` plans the audible range and decodes required media, then uses a bounded native offline render path. Both mix encoders use stereo 44.1 kHz rendering. WAV writes PCM and MP3 uses the encoder after rendering. Stem and DAW package handlers reuse the export pipeline. An in-flight guard prevents concurrent mix render requests, and size/duration preflight rejects unsafe workloads with a user-facing message. Export can report known renderer approximations, enabled settings without offline equivalents, and unavailable media. Render fidelity and memory on large projects remain separate acceptance gates.

Range exports with reachable bus inserts render up to six seconds of preceding audio so filters and compressors reach the range with their running state. Held notes and long assigned samples can extend that history up to 30 seconds where the existing render budget permits. Export reports when the required onset lies outside the available history. Encoders, clipping checks, and stems use only the requested frames after trimming hidden history and compensated delay. Ordinary range exports without reachable inserts skip the warm-up.

Reference lanes are excluded from the native export plan before resolving solo. Audio stems include production audio tracks with clips. The arrangement's audio split writes two windows of one original media source. Live preparation and a native render each share decode work for those windows. Reversed clips use playback-order offsets across playback, waveform display and WAV rendering.

## Custom mixer routing

Custom group and auxiliary meters observe the native stereo output after each bus's insert chain, fader, mute, and pan. Visible strips share a lazily allocated analyser tap per bus. The last reader releases the tap. Removing a bus also detaches it. These taps observe the live graph and leave routing and export processing independent.

Track dry output goes to master or a group. Groups and auxiliaries can feed master or a parent group. Tracks and buses can also send post-fader, post-pan signal to auxiliary returns, with independent level per send. Bus inserts process the summed inputs before the fader and pan. Both mixers use `createMixerBusProcessing` for the ordered native chain, with individual bypass and wet/dry controls. Bus sends carry the processed signal.

Track mute and solo affect its sends. Bus mute gates that bus's output and sends, so a source can still be heard through a separate route. Bus solo opens the selected buses' feeder and downstream paths through the mixer. It closes unrelated paths and the fixed reverb and delay returns that bypass the selected buses. Multiple bus solos open the union of their paths. Shared downstream buses process the resulting summed signals. Library auditions remain available during bus solo.

Bus volume, pan, send gain and automatable insert parameters accept linear ramps, steps and smooth interpolation at quarter-note beats. The nearest endpoint holds before the first point and after the last. Lane values take over their parameter until its points are cleared. Insert lanes follow slot identity when reordered, remain saved during bypass, and are removed with the slot. A send lane can establish a route at zero base gain. Feedback validation includes these routes before playback. Live playback, WAV, FLAC and MP3 schedule the same native bus automation at the audio clock and project position.

At a loop wrap, the new schedule replaces future automation events at the actual transport timestamp and preserves the preceding ramp. Browsers without native cancellation and hold reconstruct the end of that ramp from the previous scheduled points. Custom bus compressor delay is compensated at each summed bus input and the master, including the fixed wet returns. Automation follows the signal arrival at its parameter. Offline export removes the common delay from the delivered range. Library audition leaves the mixer path available for immediate preview. [Web Audio automation events](https://www.w3.org/TR/webaudio/#dom-audioparam-cancelandholdattime)

Mixdown follows the active solo selection. A track stem isolates one source and uses the active bus solo paths. An explicitly requested bus stem captures its feeders and the downstream dry group path with bus solo cleared. Batch stems follow the active mix scope. Track and bus stems can contain the same performance and are alternative renders. Processed stems include master processing. Dry source stems bypass mixer and master processing. The optional final true-peak ceiling excludes both stem modes.

Custom routing and bus controls persist and participate in undo and redo. Removing a group sends its dry children to master. Removing an aux deletes its incoming track and bus sends and send automation. Import rejects feedback across all dry and send edges before decoding media, and both graphs normalize invalid local data. During playback, changed routes and insert chains fade between graphs. When the old and new routes would form a temporary cycle, the old edge fades out and disconnects before the new edge fades in.

## Mixing and production processors

Track trim and polarity apply after existing inserts and before the channel fader. A custom track send can tap that point before pan and volume, or the post-fader output. Track mute and solo gate both taps. Live routing fades changes between taps and retains compensation at downstream summing points. The offline graph uses the same tap settings. Fixed effects returns remain post-fader. Track meters measure recent windows of the two output channels. RMS draws the bars, sample peak drives the hold and clip latch, and brief transients between observations can be missed.

`lib/plugins/mixerInserts.ts` lists eleven native bus types across five implementation paths. `mixerBusInsertChain.ts` selects a biquad for high-pass, low-pass, band-pass, notch, peaking, low shelf or high shelf. The other paths are a native dynamics compressor, the signal-driven key compressor, the amplifier and a convolution cabinet. The eight track-rack module IDs have separate live and offline implementations with partial parity. Presets and master controls do not increase the bus count.

The [key compressor](CLIP_AND_SIDECHAIN.md) rectifies each post-fader key channel before mono averaging and applies 18 ms one-pole smoothing. Its linked gain follows a fixed 4:1 curve with adjustable threshold and wet mix. The [cabinet](CABINET.md) accepts a local mono or stereo WAV up to 96 KiB, 8,192 frames and 100 ms. A missing impulse leaves the slot inactive.

Native bus slots store a stable processor kind, slot ID and parameter schema version. The registry supplies parameter ranges and initial values. The serial live and offline graph schedules wet/dry, EQ, dynamics and amp parameters against the same beat-to-seconds mapping. Compressor dry paths are delayed by the same native lookahead used in the bus compensation plan. Smooth curves use bounded AudioParam ramp segments. The guitar and bass panels can route their track through an amp group while retaining its previous downstream output. The amp uses a native waveshaper, bass and presence filters, a DC blocker and speaker tone filtering. [Web Audio filter specification](https://www.w3.org/TR/webaudio/#BiquadFilterNode)

Vocal processing decodes the selected clip locally and uses a worker for voiced-pitch detection and offline pitch-synchronous overlap-add. [Manual pitch](MANUAL_PITCH.md) edits individual monophonic regions. [Sibilance reduction and steady noise reduction](VOCAL_CLEANUP.md) are separate offline take renders. Correction preserves duration. Fixed-interval harmony uses the same shifter, and doubling adds a configurable delay and detune. Each saved layer uses a separate audio blob and starts muted for comparison or comping beside the original clip. The tuner uses a separate, unmonitored input analyser and releases the capture stream on Stop or panel teardown.

Mastering runs on the shared offline PCM renderer. The worker computes K-weighted gated integrated loudness, complete three-second short-term windows, loudness range, stereo correlation and relative spectrum. A two-stage eight-times interpolator estimates true peak with fixed filter history and zero padding at the render boundaries. The acceptance tests synthesize the true-peak cases described in EBU Tech 3341 across the four WAV rates and check additional high-frequency transients. A target export applies a constant gain capped by the measured peak headroom and reports when that cap prevents the selected loudness from being reached. [ITU-R BS.1770](https://www.itu.int/rec/R-REC-BS.1770-5-202311-I/en) · [EBU Tech 3341](https://tech.ebu.ch/docs/tech/tech3341.pdf#page=9) · [EBU Tech 3342](https://tech.ebu.ch/docs/tech/tech3342.pdf)

WAV output supports stereo 16-bit PCM, 24-bit PCM and 32-bit float at four native render rates. FLAC shares the stereo integer quantizer at those rates. Optional dither applies to integer quantization. The [true-peak ceiling](TRUE_PEAK.md) is an optional worker stage for final stereo 16/24-bit WAV or FLAC mixes up to 180 seconds including tail. It accepts −12 to 0 dBTP with sample normalization off. It leaves live playback unchanged. MP3 retains its existing encoder. Dry source stems preserve arrangement timing, sample orientation and authored instrument behavior, including muted production sources with material. They bypass channel controls, sends, group and master processing. Processed stems follow the mixer and retain their relative levels. User cancellation discards output if a browser-native offline render has already started.

## Verification boundaries

- `tests/audio-continuity.spec.ts` covers transport invalidation, Panic, drum/preset changes, and live output continuity in browser fixtures.
- `scripts/musical-time.test.ts` covers configurable PPQ, tempo changes and mixed meter coordinates. `tests/musical-transport.spec.ts` covers fractional live timing, mapped releases across a loop wrap, cancellation on Stop, old retrigger hits on seek, and the effective pause boundary.
- `tests/mapped-retrigger-order.spec.ts` compares measured live and exported PCM for switches and chokes between retrigger hits.
- `tests/mapped-range-history.spec.ts` compares custom and loop WAV samples with a full render and checks order and cancellation across dense, unsorted history. `tests/multisample-playback.spec.ts` also checks that overlapping retriggers from an earlier note advance the sequence without starting audio sources in the range.
- `tests/recorder-lifecycle.spec.ts` includes UI transport checks with the browser graph and deterministic microphone and MediaRecorder fixtures. Physical-device permission prompts, recording formats and capture timing need separate validation.
- `tests/transport-route-exit.spec.ts` exercises Back to home, browser Back, pending unlock and count-in, and replay after returning to the same project.
- `tests/offline-export-context.spec.ts`, `tests/sample-envelope.spec.ts` and `scripts/native-export-mix.test.ts` cover offline isolation, sample envelopes and selected mix controls.
- Measure output and round-trip latency separately by device and browser. Use repeated playback, Stop/Panic, sampler changes, route transitions and project loads to verify event and node counts return to a stable idle baseline. See [performance benchmarks](PERFORMANCE_BENCHMARKS.md) for acceptance evidence.

## Imported multisample instruments

The track instrument selector accepts a local SF2 preset or a local SFZ map with its WAV files. The project stores a versioned instrument definition with a stable ID, source format, polyphony, zones, and an asset manifest linked to IndexedDB sample blobs. Portable project exports remap every referenced asset on import. Missing, unsupported, and unreadable sources have explicit status messages. A mapped instrument with unavailable media stays silent until it is repaired.

The mapped player uses native AudioBufferSourceNodes and AudioParam scheduling in the existing live context and in the offline renderer. Note and velocity ranges are inclusive. A note can trigger multiple layers. Each instrument has its own round-robin histories, articulation selection, choke groups, input controls, and polyphony budget. The allocator steals the oldest sustaining voice with a short fade and bounds live release tails and future sources. MIDI sustain holds released keys until pedal-up. Pitch wheel uses a smoothed two-semitone range in either direction, and CC1 controls vibrato depth. Routing, effects and persistence reuse the existing track and mixer paths. MIDI controller gestures are live input and are not recorded as automation by this milestone.

Assets are decoded when a track is realized or included in an export. Shared in-flight decodes are bounded. WAV headers are inspected before live decoding and PCM has a 96 MiB per-instrument ceiling. Parsed maps accept up to 512 zones and 128 referenced assets. Disposing a voice drops its decoded buffer ownership. This is whole-sample on-demand loading, with no disk streaming or persistent decoded cache. The diagnostic PCM figure sums track buffers and can include a shared buffer once per track.

Custom and loop exports replay the state changes from earlier eligible attacks, keyswitches, and sequenced releases in the same order as a full export. This uses the same deterministic probability, groove, velocity and region matching, including subhits from earlier retriggers that land inside the range. These historical events update state without allocating sample sources or triggering chokes. The mix uses the existing range selection for audible notes and tails. Live playback can vary probability and humanization choices.

The offline planner sorts bounded batches of parent notes and merges their next events on the project timeline. Each parent produces its attacks and releases as the merge reaches them. It retains the sampler's paired release state only while that release is pending. Silent history updates eligible sequences without building voice or layer lists. Export also skips deterministic random draws whose probabilities or modulation depths make the outcome fixed.

Collection and replay check cancellation on a time budget. Supported browsers resume planning through a background-priority task so user input can run between slices. Other browsers use a timer task. The browser regression exercises ordering and cancellation on both paths. [Renderer and mobile measurements](PERFORMANCE_BENCHMARKS.md#renderer-memory-and-mobile-emulation) · [Browser task priorities](https://developer.mozilla.org/en-US/docs/Web/API/Prioritized_Task_Scheduling_API)

### SFZ subset

The importer recognizes `<control>`, `<global>`, `<master>`, `<group>` and `<region>`. It supports `default_path`, `sample`, `key`, `lokey`, `hikey`, `pitch_keycenter`, `lovel`, `hivel`, `tune`, `transpose`, `volume`, `seq_length`, `seq_position`, `group`, `off_by`, `off_mode=fast`, and the four `ampeg_*` ADSR opcodes. WAV sources can be mono or stereo. The player accepts `trigger=attack`, `trigger=release`, `loop_mode=no_loop`, `loop_mode=one_shot` and `loop_mode=loop_continuous` with explicit WAV-frame `loop_start` and inclusive `loop_end`. Release regions use the paired note's MIDI velocity. Attack zones can rotate samples. One disjoint key-switch range uses `sw_lokey`, `sw_hikey`, `sw_default` and `sw_last`. SFZ uses the standard squared MIDI velocity gain curve. Studio applies a 5 ms click-safety minimum to voice releases. [SFZ opcode reference](https://sfzformat.com/opcodes/) · [Velocity curve](https://sfzformat.com/opcodes/amp_veltrack/) · [Default release](https://sfzformat.com/opcodes/ampeg_release/)

Unknown opcodes and directives identify the unsupported field. Samples must resolve inside the user-selected folder. The importer rejects loop-sustain, loop crossfades, unsupported trigger and off modes, release-region sequences, unqualified embedded loops, and compressed mapped media. The existing single-sample workflow continues to use the browser decoders it previously supported.

### SoundFont subset

The SF2 importer reads RIFF SoundFont 2 presets and both preset and instrument zones. It preserves finite mono PCM16, key and velocity ranges, overlapping layers, authored transposition and tuning, attenuation, and root-note overrides. The selected preset uses Studio's native voice envelope and controller response. Patches that require unsupported filters, custom envelopes or modulators, looping playback, stereo/linked or ROM samples, or compressed/24-bit data report an error. Import uses a worker where available. Small files can use the bounded local fallback. [SoundFont 2.04 specification](https://www.synthfont.com/sfspec24.pdf)

### Platform and DSP choices

Tone remains the live clock and realizes existing synths. Studio uses Tone's standardized context when the browser lacks its required listener AudioParams or native `cancelAndHoldAtTime`. Native sample and mixer paths still resolve the underlying browser context. A zero-valued source connected through the compatibility layer keeps the master path active for native inputs. Native Web Audio also covers offline export. The existing AudioWorklet profile remains opt-in. IndexedDB remains the project and sample store. OPFS and shared memory are capability checks only. The new paths need no cross-origin isolation and use the existing HTTPS deployment. Signalsmith Stretch offers an MIT-licensed WebAssembly/AudioWorklet build, and is a candidate once time-stretch, algorithmic latency, and live/offline compensation are qualified. [Tone listener issue](https://github.com/Tonejs/Tone.js/issues/1457) · [Signalsmith Stretch](https://github.com/Signalsmith-Audio/signalsmith-stretch)

The Preset Browser can save, apply, import and export edited parameters for modeled factory synths. The portable v1 JSON contains the factory model ID and validated controls. The user preset library is local to the browser. A preset file carries no graph code, project clips, samples, or SF2/SFZ mappings.
