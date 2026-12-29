# Shotgun Ninjas Virtual Studio

**[Project opening · rc.20](docs/PROJECT_OPEN.md)** keeps the project you explicitly select through the editor restart. The automatic restore preference still governs ordinary launches.

**4.6.0-rc.19** · [Release qualification](docs/QUALIFICATION.md) covers the ten recording inventories, public file checks, release receipts and native device limitations. The candidate keeps the same project format and Studio audio graph as rc.18.

[Hear the instruments](https://shotgunninjas.studio/#instrument-gallery) and find the matching editable studies in [Sound Vault](docs/INSTRUMENT_DISCOVERY.md). Search by instrument, performance title or mix. Browsing the index downloads no recordings.

**[Palm Room · rc.17](docs/PALM_ROOM.md)** adds an eight-pad conga and bongo bank to Sound Vault. Play Harbor Steps dry or through the editable High Tide group. [Release evidence](docs/STUDIO_QUALIFICATION.md) separates browser results from device testing.

**[Stereo export ceiling · rc.16](docs/TRUE_PEAK.md)** — For 16- or 24-bit WAV and FLAC mixes up to three minutes with the tail, Export song offers an optional intersample ceiling with a post-processing check. Compare the original Night Signal files in the guide.

[Release evidence and remaining device checks](docs/STUDIO_QUALIFICATION.md) · [Manual vocal pitch editing](docs/MANUAL_PITCH.md) · [Playback and layout gallery](docs/evidence/layout14/README.md)

**[Winds, installation and pitch editing · rc.15](docs/WIND_INSTRUMENTS.md)** — Play five recorded brass and woodwind banks and edit measured notes in [Vocal Lab](docs/MANUAL_PITCH.md). Compare the [original audio fingerprints](docs/evidence/wind/PCM_FINGERPRINTS.md) before counting content.

**[Cabinet responses and vocal cleanup · rc.14](docs/CABINET.md)** — Load a local impulse in Amp Arsenal or on a bus. [Vocal Lab](docs/VOCAL_CLEANUP.md) can render a de-essed or noise-reduced take while retaining the source. Short arrangements now fill the timeline.

**[Bowed strings · rc.13](docs/BOWED_INSTRUMENTS.md)** — Sound Vault includes solo violin and double bass, plus viola and cello sections. Play the three articulations and edit original MIDI studies. Each bank downloads separately.

**[Glide, rhythm and lossless mixdown · rc.12](docs/BASS_AND_EXPORT.md)** — Slide between connected notes on the two 808s, generate an accented rhythm in an existing drum lane and export stereo FLAC at 16 or 24 bits.

**[Recording and reversible editing · rc.11](docs/PCM_RECORDING.md)** — Try 24-bit WAV recording, punch and comp in Vocal Lab. In the track menu, [freeze an instrument](docs/TRACK_FREEZE.md) or restore its MIDI.

**[Recorded bass and guitar · rc.10](docs/FRETTED_INSTRUMENTS.md)** — Sound Vault now offers two basses, nylon guitar and clean electric guitar. Each has a playable fretboard, original MIDI study and a choice of dry or processed sound.

**[Ninja Audio Engine 2.0 · rc.9](docs/ENGINE_2.md)** — Mapped instruments share decoded samples on one clock. Use MIDI CC11 for live expression and inspect unique memory usage in Audio Diagnostics.

**[Reference sessions · rc.8](docs/REFERENCE_SESSIONS.md)** — Try seven editable production sessions in Sound Vault, including guitar, keyboard, orchestration and vocal recording templates.

**[Recorded mixes · rc.7](docs/INSTRUMENT_MIXES.md)** — Audition the dry and processed piano or drums, add an editable group and check the running song against a fitted loop.

**[Forge Room · rc.6](docs/FORGE_ROOM.md)** — Recorded acoustic percussion with three dynamic layers and alternating strikes is available from Sound Vault.

**[Time stretch and local song forms · rc.5](docs/STRETCH_AND_FORM.md)** — Try an adjustable eight-section form in Ninja Producer or fit a WAV to target beats. Both keep the existing project editable.

[Clip editing and audio-driven sidechain compression](docs/CLIP_AND_SIDECHAIN.md) includes two comparison WAVs and an editable house project.

[Local versions and genre projects](docs/LOCAL_VERSIONS.md) covers snapshot recovery, two-tab edit conflicts and the 25 editable Sound Vault scores.

[Shogun Grand](docs/SHOGUN_GRAND.md) adds an optional recorded piano, an editable listening study and downloadable comparison exports. See [release scope](docs/PROFESSIONAL_PROGRAM.md).

A free browser recording studio for composing, recording, arranging, mixing and exporting music locally. See the [verified scope and next milestones](docs/PROFESSIONAL_PROGRAM.md).

> **Free forever.** No accounts, no paywalls, no locked features, no
> credit systems. See [`FREE_PRODUCT_POLICY.md`](./FREE_PRODUCT_POLICY.md)
> for the binding product policy that every contributor must honor.

## What this is

Shotgun Ninjas Virtual Studio is a single-page web DAW that runs entirely
in your browser. Tone.js and native Web Audio share one transport, mixer and audio clock. The [feature matrix](docs/FEATURE_MATRIX.md) distinguishes supported controls from imported metadata. Projects (including recorded
vocal blobs) auto-save to IndexedDB, so your work survives a reload.

The repo is a pnpm monorepo. The studio app itself lives in
[`artifacts/studio`](./artifacts/studio).

## Features

- **Basic or Advanced, with an optional tutor** — make a first beat with simple
  grids and guided steps, or use the full studio controls. Both versions edit
  the same project. [Read the workflow guide](./artifacts/studio/BASIC_ADVANCED_GUIDE.md).

- **45 melodic preset entries and 19 ready-to-play sound packs** spanning modeled
  keys, guitar, bass, orchestral/world colors, multi-kit drums, and real
  microphone vocals. Twelve factory instruments use 62 same-origin
  CC0 sample zones: Kawai grand, TX81Z piano, folk harp, vibraphone, Tanzanian kalimba,
  ocarina, tenor sax stabs, Steinway grand, French harpsichord, pipe organ,
  marimba, and glockenspiel.
- **Create your own instrument** — upload and trim a sound, name it, set the
  source note, and play it across the keyboard and octaves. The recording stays
  with your project and portable exports. Pitch changes playback speed and
  duration; source notes are set manually and recordings end naturally.
- **The Dojo and learning built into the studio** — arrangement-aware
  next moves, editable motif/chord/pulse/groove seeds, scoped variations and
  undo, sampled-instrument listening guides, and practical lessons. Sound-pack
  previews can become editable two-bar clips without replacing existing work.
- **Sound Vault** — search, preview and insert original WAV one-shots, MIDI phrases, and presets. Save browser-local favorites and collections. The catalog builder emits content-addressed assets and attribution metadata.
- **Dojo Sessions** — share portable reviews and feedback without sign-in. An optional cloud deployment adds email-bound invitations, revision history, private recording copies and shared conversation. [Cloud staging](./docs/STUDIO_ARCHITECTURE.md#cloud-staging-and-rollout)
- **Transport** — Play / Pause / Stop / Record, BPM 40–240, metronome,
  configurable count-in, loop region, master volume, master meter with
  latching clip indicator, master oscilloscope, and a Panic button that
  is always visible and kills every voice and tail.
- **Multitrack timeline** with note and audio clips, drag-to-move,
  resize, rename, color-tag, duplicate, copy/paste, and per-track
  channel strips with EQ, sends, FX rack, mute/solo/arm.
- **Recording** — MIDI/QWERTY/on-screen for note tracks; real
  `getUserMedia` capture for vocals, stored as a Blob with waveform
  preview.
- **Web MIDI** — device picker, live monitor, MIDI Learn for transport,
  metronome, per-track volume, and individual drum pads.
- **Local persistence** — configurable 15/30/60-second IndexedDB project
  autosave (30 seconds by default), a separate 8-second recovery-draft
  debounce, vocal Blobs, and project import/export as JSON. One Auto-save
  switch controls both storage paths.
- **Mix and export** with nine shared native bus insert types, track and bus automation, reversible audio splits and reverse playback. Render WAV at 44.1–96 kHz in 16/24-bit PCM or 32-bit float, or export dry and processed stems separately. Check export warnings for track processor and modulation differences.
- **Advanced workspaces** share a project, transport and mixer. Local review files work offline. Hosted collaboration requires separate configuration.
- **Cyber-ninja branding** — dark graphite + red primary + neon-blue
  accent, with multiple themes.
- **Adaptive, accessible workspace** — Basic for new users, compact
  tablet-safe command groups, the same Create/Learn tools on phones, keyboard
  browser tabs, live status announcements, and reduced-motion support.
- **Global error boundary** with copy-trace, panic, and recovery-data
  download.
- **Diagnostics panel** showing app version, AudioContext state, sample
  rate, MIDI support, saved-projects count, storage estimate, and decoded
  sample-cache activity.

## How to run

The studio is a Vite app inside a pnpm monorepo. From the repo root:

```sh
pnpm install
pnpm --filter @workspace/studio dev
```

Open the URL printed by Vite. On Replit, the studio is served by the
`artifacts/studio: web` workflow and the preview pane points at it
automatically.

## How to build

```sh
pnpm run typecheck            # whole repo
pnpm --filter @workspace/studio build
```

The build output lands in `artifacts/studio/dist/public` and can be
served by any static host.

## Release verification

Use the same gate locally and in GitHub Actions:

```sh
pnpm install --frozen-lockfile
pnpm --filter @workspace/studio exec playwright install chromium
pnpm verify:release
```

The command stops on any failed check: workspace typecheck, studio unit tests,
browserless reporter retry/failure regressions, all workspace builds (including
studio client/SSR/prerender),
select-value guard, bundle budgets, the full development browser suite, and
built static release tests. Each browser run starts its own loopback server on
an available port with server reuse disabled. The static run serves
`artifacts/studio/dist/public` through Vite preview and checks direct `/` and
`/studio` loads, reloads, built asset requests, the select/startup guard, and
the existing real save/JSON/WAV/export/restore workflow. Source-importing
development tests remain in the development run.

CI uses two retries and records the exact checked-out PR head. A recovered
retry follows Playwright's flaky-test policy; exhausted retries, global
failures, and interruptions fail the gate. The Windows exit workaround is an
unreferenced five-second fallback armed in `onExit`, after teardown and report
generation. It cannot finish a run from the number of test attempts.

HTML reports and failure traces are uploaded as `studio-release-evidence`.
For the existing optional ten-minute production playback check, set
`STUDIO_LEARNING_SOAK=1` before running the gate. Hardware microphone/MIDI,
listening quality, and other browsers still need device acceptance. Passing
this command verifies the implementation; verify the deployed static routes
separately after publication.

The checked-in CC0 factory subset is reproducible from its pinned upstream
commit. The fetcher verifies every Git blob before replacing a local file:

```sh
node scripts/fetch-vcsl-factory-samples.mjs
```

## How to deploy

The repo is set up for Replit Deployments. Each artifact ships as its
own preview path. For the studio, deploy the `artifacts/studio` artifact;
the `dist/public` build can also be uploaded to any static host (Cloudflare
Pages, Netlify, Vercel, GitHub Pages, etc.) since the app is 100% client
side and persists to the user's own browser storage.

## Browser compatibility

| Browser              | Audio | Vocals (mic) | Web MIDI |
| -------------------- | :---: | :----------: | :------: |
| Chrome / Edge / Brave |  ✅   |     ✅       |    ✅    |
| Firefox              |  ✅   |     ✅       |    ⚠️    |
| Safari (desktop)     |  ✅   |     ✅       |    ⚠️    |
| Safari (iOS)         |  ✅   |     ✅*      |    ❌    |

- Audio requires a user gesture to start. The transport bar shows
  **Tap to Enable Audio** until you click anywhere or press Space.
- Microphone capture requires HTTPS and an explicit permission grant.
- Web MIDI is best on Chromium browsers; Firefox and Safari show
  "MIDI unsupported" in the MIDI panel and skip the controller hookup.
- *iOS Safari: vocal capture works but can be flaky depending on the OS
  version; the rest of the app is fully usable.

## Known limitations

- The audio engine is monolithic and single-instance per page; opening
  the studio in multiple tabs will give each tab its own engine but they
  share IndexedDB, so the most recent autosave wins.
- WAV export uses a bounded native `OfflineAudioContext` path; factory-sampled
  presets use their decoded zones. Modeled voices preserve their harmonic family
  and envelope, and shared spatial effects use the same live/export recipes.
  Advanced Tone-only FX and synthesis still use approximations. MP3 encodes
  the same native PCM render; very long exports can still hit a browser memory cap.
- Factory zones are downloaded only when first previewed, loaded, or exported.
  They are cached for later offline use, so the first use of an instrument can
  reflect network speed while startup avoids fetching the full 101.38 MiB factory sample library. See [Sample licenses](docs/SAMPLE_LICENSES.md) for the inventory and provenance.
- There is no cloud sync — projects live in your browser's IndexedDB. If
  you clear site data, projects are gone. Use **Export → Project JSON** to
  back up.
- Web MIDI sysex is not requested; controllers that require sysex for
  bidirectional comms will only send/receive standard MIDI.

## Stack

React + Vite, TypeScript, TailwindCSS, shadcn/ui, [Tone.js](https://tonejs.github.io/)
for audio synthesis & scheduling, [idb](https://github.com/jakearchibald/idb)
for IndexedDB, [wavesurfer.js](https://wavesurfer.xyz/) for waveform
previews, [lamejs](https://github.com/zhuker/lamejs) for MP3 encoding.

## Docs

- [`FREE_PRODUCT_POLICY.md`](./FREE_PRODUCT_POLICY.md) — the binding
  product policy.
- [`USER_GUIDE.md`](./USER_GUIDE.md) — step-by-step user guide.
- [`PHASE_3_NOTES.md`](./PHASE_3_NOTES.md) — historical Phase 3 baseline,
  testing checklist, and roadmap.
- [`artifacts/studio/PERF_BASELINE.md`](./artifacts/studio/PERF_BASELINE.md)
  — measured bundle, runtime, audio, storage, and export baselines.
- [`artifacts/studio/PERFORMANCE_AUDIT.md`](./artifacts/studio/PERFORMANCE_AUDIT.md)
  and [`artifacts/studio/PERFORMANCE_FIXES.md`](./artifacts/studio/PERFORMANCE_FIXES.md)
  — confirmed root causes, implemented controls, and acceptance evidence.
- [`artifacts/studio/UPGRADE_NOTES.md`](./artifacts/studio/UPGRADE_NOTES.md)
  — v2 upgrade baseline audit.
