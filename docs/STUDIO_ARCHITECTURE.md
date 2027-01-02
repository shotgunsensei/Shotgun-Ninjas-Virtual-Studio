# Studio architecture

[Direct instrument workers · rc.27](DIRECT_SYNTHESIS.md) consume ordered events from MultisamplePlayback. A bounded worklet sink uses the existing context. The same DSP supplies stereo buffers to the existing offline mixer. Direct projects retain source media and normalized data only.

The [Sound Library channel](AUDIO_ENGINE.md#sound-library-previews--rc26) now uses the same compatibility activation and cleanup as native track inputs. It shares the running context, master output and Panic handling.

[rc.26 instrument preparation](INSTRUMENT_MODULES.md) runs one disposable module worker per optional import. A successful import hands the existing store an ordinary project-owned WAV bank. The compiled workers use ES modules so the shared encoder can retain its lazy FLAC branch. No project migration or audio graph change.

## Recorded keyboards and engine adapters

[The architecture audit](KEYBOARD_FIDELITY.md#architectural-audit) maps shared event validation, per-instance selection, common mixer ownership, offline scheduling, codec choice and bounded preparation. Project media stays in the sample library. Optional verification receipts live in a separate database. The native player remains the production backend for mapped instruments.

[Audio bootstrap · rc.25](AUDIO_ENGINE.md#buffer-requests-on-the-compatibility-path--rc25). Both factories read the latency choice before importing the Tone singleton. The wrapped context has a separate reload marker. Only the raw browser context can be the native PCM owner.

A [wrapped track input](AUDIO_ENGINE.md#firefox-clip-playback--rc25) borrows the master's existing zero signal while its voice exists. The master owns the source and each voice owns one connection.

The [rc.25 fade helper](MIXER_ROUTE_REVERSAL.md#interrupted-fades--rc25) stores one optional endpoint on a live gain transition. Routing, insert replacement and mastering comparison share it. It expires with the gain and is absent from saved songs.

The [shared edit start](../artifacts/studio/src/lib/audio/mixerTransitions.ts) covers live routing and insert changes. Delay replacement can still require a later start to fill a compensation line. Cleanup uses the end of the scheduled fade on the same audio clock.

**Large mixers (rc.24)** use one UI mode subscription per strip bar. For more than 16 tracks, the first four channels render immediately. A shared observer loads others within one channel width of the viewport. Unvisited channels retain a fixed-width, named focus target pinned vertically until first use. This lets horizontal scrolling trigger observation even below the header row. Focus also loads the controls. Previously loaded strips keep their local state and open effects. Browsers without the observer still render every strip.

For a new [compensation path](MIXER_ROUTE_REVERSAL.md#render-block-boundaries) the live router reads the context's render block size, defaulting to 128 frames when unavailable. It adds the margin to the transition time only. The delay plan and master latency stay unchanged.

The [rc.23 live router](MIXER_ROUTE_REVERSAL.md) pairs changes in compensation only within the same output or send, source tap and destination node. It checks for feedback before connecting a replacement. Topology changes keep the existing reconciliation path.

The [rc.22 live mixer](MIXER_ROUTE_REVERSAL.md) plans reversals against a complete view of connected buses. A plain destination can own the transition for a source that must preserve its processor. The existing cycle guard remains authoritative.

The [rc.21 live mixer](MIXER_ROUTE_REVERSAL.md) can briefly own two native processors for the same plain bus ID. Only the active one receives new routes and meter reads. The retiring processor holds the previous audio path until its gates finish fading.

**[Opening a project · rc.20](PROJECT_OPEN.md)** uses a one-use project ID on the current history entry. Startup restores the earlier entry state before reading IndexedDB. Ordinary launches consult the shared last-project pointer only when enabled.

The active service worker checks the navigation fallback, injected entry files and observed editor assets before confirming Offline readiness. It verifies newly cached responses on readback. This runs outside the audio graph and does not touch project data.

[Instrument discovery](INSTRUMENT_DISCOVERY.md) indexes bank metadata once in the lazy Sound Vault. Results select the existing pack UI. An independent lazy module on the public page reuses the preview manifests, precomputed peaks and mix metadata. No additional editor, renderer or transport is created.

[Palm Room](PALM_ROOM.md) uses the existing deferred instrument catalog, ordered transfer, SFZ mapping, mapped keyboard, one-shot voice and group bus paths. The editor selects the drum face from the bank name and verified key layout. Project audio remains independent of the offline pack cache.

**[Stereo export ceiling · rc.16](TRUE_PEAK.md)** — The native mix renderer finishes first. The shared detector runs in a worker with linked gain and a second measurement. Final PCM uses the common quantizer. It requires no extra live audio context or project format.

**[Winds, installation and pitch editing · rc.15](WIND_INSTRUMENTS.md)** — The selected instrument uses [bounded concurrent reads](PACK_TRANSFER.md) with one ordered consumer. The existing pitch worker renders per-note targets to an independent float WAV. No new project fields are required.

**[Cabinet responses and vocal cleanup · rc.14](CABINET.md)** — A bus insert stores a bounded impulse and uses one convolution graph for transport and bounce. Project-only exports omit the response audio and retain a relinking slot. The vocal worker produces an additional muted take.

**[Bowed strings · rc.13](BOWED_INSTRUMENTS.md)** — Bowed strings reuse the existing recorded instrument component, shared downloader, imported SFZ subset, project commands and native voice with an articulation panel. Each study remains an ordinary MIDI clip.

**[Glide, rhythm and lossless mixdown · rc.12](BASS_AND_EXPORT.md)** — The transport and offline renderer call the same native oscillator strip. The drum lane writer emits ordinary notes. WAV and FLAC accept the same integer frames. Only FLAC starts the new encoding worker.

**[Recording and reversible editing · rc.11](PCM_RECORDING.md)** — The capture processor receives absolute frame bounds on Studio’s existing clock. Normal audio lanes retain takes. Only [frozen scores](TRACK_FREEZE.md) require the additive v14 project reader.

**[Recorded bass and guitar · rc.10](FRETTED_INSTRUMENTS.md)** — The four banks use the existing cache, verified FLAC downloads, SFZ native region scheduler and project-owned media. The fretboard loads on demand.

**[Ninja Audio Engine 2.0 · rc.9](ENGINE_2.md)** — Native mapped instruments retain the project definition and use isolated note state. Only immutable Blob identity in the owning context shares decoded audio. Export owns its buffers at the chosen render rate.

**[Reference sessions · rc.8](REFERENCE_SESSIONS.md)** — The existing catalog uses one checked compact import per explicit preview, save or download. The active song stays open.

**[Recorded mixes · rc.7](INSTRUMENT_MIXES.md)** — Both banks reuse the ordinary group and undo transaction. The master transport starts matching loops at the decoded audition’s current project phase.

**[Forge Room · rc.6](FORGE_ROOM.md)** — Sound Vault uses the same verified file loader for Forge Room and Shogun Grand. The existing mapped keyboard editor loads drum pads for the new kit.

**[Time stretch and local song forms · rc.5](STRETCH_AND_FORM.md)** — The clip menu loads a separate stretch editor. Sound Vault shares the render job. The local Producer adapts Studio Originals to the existing restricted command interpreter.

**[Shared dynamics · rc.4](CLIP_AND_SIDECHAIN.md)** — Share the clip gain stage and bus detector between the live player and offline graph. Preserve media when splitting.

**[Local versions and scores · rc.3](LOCAL_VERSIONS.md)** — Version checks, media, project saves and recovery drafts share IndexedDB transactions. Snapshots use independent keys. Creating a library project leaves the active project pointer alone.

**[Shogun Grand · rc.2](SHOGUN_GRAND.md)** — The lazy Sound Vault panel shares the existing importer, undo, project storage and export. The waveform reader now uses the Studio audio context.

The web build stamps its revision and UTC build time into the lazy Diagnostics chunk and studio-build.json. Old tabs use their own compiled identity, even offline. A source archive without Git needs STUDIO_SOURCE_SHA at build time. Unknown revisions fail release verification.

## Long mixes and optional banks

Dense Mix makes a buffer request on the one native clock. Visible mixer strips share an observer. Long WAV renders reuse decoded media across offline graphs, then write one RIFF file. See [audio engine](AUDIO_ENGINE.md) for bounds. Afterglow uses the existing pack importer and Synth Lab worker. Rendered zones travel with the project. The optional recipe only controls re-editing. No storage upgrade or cloud configuration is involved.

## Production audio clock · December 17

The audio vendor module includes toneContext.ts and latency.ts to preserve bootstrap order before Tone reads its legacy singleton exports. Keep these modules independent of the UI and store.

## Interrupted sessions and offline file tools

The transport controller listens to the existing live context and page lifecycle. A return to the foreground can expose Enable Audio again. Only a user action requests a resume. The controller removes the listeners on unmount. No project schema, service worker installation or cloud policy changed.

The optional local transcription program consumes overlapping ONNX predictions in order, retaining open notes across boundaries. The browser never handles the model.

## First-visit offline recovery

The page sends the active service worker a list of startup files observed on the current origin. Validate the entire list before fetching any entries. Batches of up to three include cache writes. A missing module offers a same-origin Studio tab with a fresh module map. The prior document remains available for exporting unsaved work.

## Synth Lab compatibility and rollback

The editor renders eight finite PCM roots in a disposable worker. Existing SFZ mappings, sample storage, history and offline export carry them. An optional validated synthesis recipe on the sample instrument reopens the controls. No DB, backup or project version change. A previous build can play the samples but can drop the new recipe on save. Keep a compact backup before downgrade. Revert the source changes to remove the editors and keep the project WAVs.

## December 15 · Loading, scanning and recovery

The HTML shell and route error boundary can display recovery instructions before Studio initializes. A loaded Studio asks its controlling worker to verify already requested release assets. The offline indicator follows the acknowledgement. Open optional panels while connected to cache their code. The timeline, left browser and melodic inspector load on demand. These boundaries share the existing store and audio clock.

Ninja Producer renders consecutive, bar-aligned windows, transfers analysis buffers to its worker serially and retains summaries. Cancellation and project replacement invalidate pending results. [Portable v3](PORTABLE_BACKUP.md) is a download format only. No IndexedDB schema, account, migration, service or remote revision protocol changed. The browser renders [Studio Originals](VAULT_ORIGINALS.md) and selects the existing synthesis engines for [Shape presets](SHAPE_SYNTHS.md).

## Ninja Producer

Read the [workflow and rollback guide](NINJA_PRODUCER.md). The Advanced workspace, Learn menu and phone menu share the Header's lazy dialog. The Dojo remains separate. The producer uses the existing local store and project. Accepted content stays editable from the regular Studio tools.

1. `src/lib/producer/composition.ts` translates a supported instruction into finite operations. Music theory and rhythm modules build the parts. Optional providers return only a recognized intent, key and BPM.
2. `commands.ts` validates shapes, project and track scope, compatible instruments, timeline and operation bounds. A proposal contains a copy of the changed fields and a summary. No preview writes to the active project.
3. `render.ts` serializes native excerpt rendering and sends copied channel buffers to a disposable worker. `suggestions.ts` maps measurements to editable parameters and deduplicates controls across findings.
4. The dialog requires an explicit grant, a matching source snapshot and a stopped transport. A single history item covers the track list and any changed tempo, bars, loop end, sections and master level. Later conflicts can block replay. Acceptance keeps the user's instrument selection.
5. Presets use `studio.ninja-producer.v1.<project-id>` in local storage. They contain operations, track references and names. Reopening validates them against the current song. Accepted content uses the existing project schema. No data migration or server is required.

The optional [loopback companion](../scripts/producer/README.md) serves a separate local copy from the built static assets. Its API is absent from the hosted app. The production browser makes no local discovery request or automatic model download.

## Sound Vault delivery

The existing lazy Sound Vault dialog loads `vault/catalog-v1.json` on first open, separately from the compact drag list. Its compiled SHA-256 pin identifies the reviewed build. Existing originals render locally even if the index fails. Search, collections and favorites refer to stable IDs. The index holds no remote URLs. Waveforms use stored peaks.

Preview, Download and Add request an immutable, same-origin `vault/audio/<sha256>.wav`. A bounded recent-file map can reuse a verified Blob. Insertion creates a regular audio clip with a project-owned blob key. IndexedDB, draft recovery, portable backups and offline rendering use that media without the index, cache or network. No account, external object store, new database column or service worker precache is required.

## Project lifetime and local content

Header, phone, Basic and keyboard Save use the Studio event handler and the same revision markers as autosave. The project load revision protects a reopened project that reuses an ID. A new revision stays eligible for recovery while an older write finishes. No IndexedDB schema or project format changes are required. Vault recipes render locally. Verified factory packs and catalog recordings load on demand. User imports and microphone recordings stay in the local project unless the user explicitly shares a copy.

Audit baseline `5487706` on 2026-12-08. The public product is Shotgun Ninjas Virtual Studio, a free, local-first browser DAW. Its studio build requires a static web host and browser storage. The workspace also holds separate development artifacts and an API scaffold.

## Workspace and runtime

| Boundary | Source | Responsibility |
| --- | --- | --- |
| Package management | `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml` | pnpm workspace with TypeScript 5.9, installed with the frozen lockfile. The root rejects npm and Yarn installs. GitHub CI declares Node 24 and pnpm 10.34.5. |
| Public app | `artifacts/studio/src/main.tsx`, `router.tsx`, `pages/` | React 19 and wouter. The public entry, changelog, credits, press page and Studio are lazy routes. The default Studio uses graphite and cyan with red recording and clip indicators, selectable themes, and a locally served Inter font. |
| Editing shell | `artifacts/studio/src/App.tsx`, `store.ts`, `types.ts`, `components/` | Basic and Advanced clients edit the same in-memory project. The store owns project graph edits and publishes snapshots to subscribers. The project model carries track, clip, sound, automation, mixer and sample-reference data. |
| Live audio | `artifacts/studio/src/lib/audio/`, `hooks/useTransport.ts`, `lib/performance/` | Tone.js and native Web Audio implement transport, lookahead scheduling, instrument voices, buses, live inputs, real microphone capture, metering and teardown. The audio engine owns the live graph. Performance inputs converge on the input router. |
| Rendering and interchange | `artifacts/studio/src/lib/audio/export.ts`, `lib/export/`, `lib/import/` | A separate native `OfflineAudioContext` renders audio. Stereo WAV and FLAC share integer quantization. MP3, WAV stems, MIDI, MusicXML, project JSON and DAW Pack use their respective export paths. Live/native parity varies by processor and voice. |
| Local storage | `artifacts/studio/src/lib/storage/`, `App.tsx`, `lib/settings.ts` | IndexedDB holds project metadata and binary media. localStorage holds preferences, MIDI mapping banks and bounded jam recovery. User-initiated JSON export is the portable backup path. |
| Offline distribution | `artifacts/studio/public/sw.js`, `src/lib/pwa.ts` | Production registers a versioned service worker. Shell assets are precached and lazy chunks and factory zones are cached on demand. Project blobs remain in IndexedDB. A vended sample still requires a successful first fetch before it can play offline. |
| Separate applications | `artifacts/shotgun-ninjas-video`, `artifacts/mockup-sandbox` | Promotional video and preview workspaces built by the monorepo. The Replit Studio deploy selects only the Studio artifact. |
| Optional cloud workspace | `artifacts/api-server/src/routes/cloud.ts`, `lib/db/migrations`, `lib/storage/cloudProjects.ts` | Express retains its health endpoint and can mount the authenticated `/api/cloud/v1` protocol. The static Studio needs no account or database. Supabase can supply email authentication to a separately deployed API. |

## Mixer routing and compatibility

The project owns custom group and auxiliary buses, source outputs, insert chains, solo, automation and sends. The live graph and export renderer share topology validation, solo path selection, native bus processing and compressor delay compensation. Mixer state saves through the existing IndexedDB and portable project flows. `projectWriteSchemaVersion` chooses the highest required feature level. Basic routing starts at v9, advanced bus settings at v10 and populated target-specific lanes at v11. Versioned insert parameters, track trim, inverted polarity, pre-fader sends and advanced bus curves can require v12. Clip envelopes or sidechain slots require v13, frozen MIDI v14 and any cabinet slot v15. [Audio engine](AUDIO_ENGINE.md#custom-mixer-routing) · [Rollback](IMPLEMENTATION_ROADMAP.md#reversible-rollout)

## Workflow and device boundaries

- Advanced Studio uses the same project store and transport in arrangement, bottom editor, Mix Chamber, and touch task views. The desktop console replaces the inline console while open. Several desktop insert editors can share one console. Each editor reads and updates the same track or bus as its inline control and closes with its owning console or insert. Touch views keep modal editors.
- Panel dimensions, inspector docking, control size, and the selected bottom editor are local preferences stored under `studio.workspace.layout.v1`. Existing panel visibility keys still apply. Preferences can be removed independently of project and media storage.
- The studio selects a phone layout below 600 px, tablet drawers from 600 to 1023 px and the desktop workspace from 1024 px. The local device still determines microphone, touch, keyboard, MIDI and audio-policy behavior. Chromium viewport tests provide UI coverage. Physical phone, tablet, assistive technology, MIDI and microphone acceptance requires device runs.
- The browser audio context requires activation from a user gesture. Standard Web MIDI uses `sysex: false` and reports unavailable or denied access. Microphone capture uses `getUserMedia` with `MediaRecorder` or optional [worklet PCM](PCM_RECORDING.md). Both paths require permission and a secure context.
- The default audio path uses Tone.js and native Web Audio. `VITE_STUDIO_ENABLE_AUDIO_WORKLETS=1` enables a profiling path. Remote WAM loading fails closed. See [Audio engine](AUDIO_ENGINE.md) and [Security](SECURITY.md).

## Persistence and rollback

Dojo Sessions stores reviews in a separate `shotgun-ninjas-dojo` IndexedDB database. A `.sndojo` file carries a versioned UTF-8 review header and the existing portable project document. A `.sndojo-feedback` file carries the header and comments only. SHA-256 pins the project copy and read-write transactions merge immutable comment IDs. BroadcastChannel signals same-origin tabs to reread IndexedDB. Saving a review as a project creates a separate portable import. Earlier builds ignore the review database. Opening an extracted project requires support for both its archive version and embedded project schema.

Imported multisample maps extend the existing custom instrument field. A map with asset links and authored zones needs at least project schema 8. Direct import, Save As, local saves, and portable import use project-owned sample keys. Sample-inclusive JSON checks the existing 150 MiB import boundary before encoding oversized media. The writer uses schema 7 only when a project has no multisample definition and no feature requiring a newer schema. The current reader accepts earlier versions. A rollback to a pre-v8 Studio cannot open a v8 project. Preserve its portable backup and the last compatible app build if rollback is needed.

A project-only export preserves the map and sample references. The relink picker accepts an extracted WAV for each SF2-derived asset.

The `shotgun-ninjas-studio` database remains at IndexedDB version 2 with `projects`, `blobs` and `meta` stores. The project reader supports schema versions 1–15. Each page serializes writes. A durable save checks the observed revision and advances the counter in the same transaction as the metadata and media. A recovery draft uses the media and metadata stores. A stale writer receives `RevisionConflict`. Keep its tab open and use Save as or a sample-inclusive backup to preserve the second edit. [Local snapshots](LOCAL_VERSIONS.md) own independent media. Older builds can bypass revision checks, so avoid simultaneous writers across versions.

Preserve the origin and storage keys when updating Studio. A different origin opens a different browser store. [Portable backups](PORTABLE_BACKUP.md) use a separate document version. Standard export with media writes v2 and compact export writes v3. A project-only export omits media. Verify a media-inclusive copy in a disposable profile with the intended reader and relink anything missing. Follow the [schema downgrade steps](IMPLEMENTATION_ROADMAP.md#reversible-rollout) before changing versions.

## Sound Vault and optional cloud workspace

The catalog builds its original one-shots and preview waveforms from deterministic recipes. MIDI exports and editable clips share the same note events. Exported content and previews can be built into a versioned, SHA-256-addressed directory for future object storage and CDN delivery. Catalog preferences belong to the current browser. The existing sample and pack browsers remain available. [Sample licenses](SAMPLE_LICENSES.md)

The cloud protocol v1 splits metadata into one project section and independent track and sample sections, with a separate Chop Lab section. Sections reference immutable media by SHA-256 and clip or sample ID. An initial upload establishes the document. Later requests carry changed sections, a base revision, and an idempotent operation ID. PostgreSQL stores the current document and deltas. Transactions serialize writers per workspace and merge disjoint sections. Overlaps return a conflict, leaving the local project available to fork or reconcile. Undo is scoped to an author's own revision and checks later edits for overlap. Restoration appends a new revision.

An operation log fits the current Studio store and lets the API reject conflicting changes that affect an entire track, sample definition or mixer graph. A CRDT becomes appropriate if clip-and-note co-editing requires concurrent field-level merges. It still needs semantic conflict rules for routing and a playback-safe application layer. Recordings and samples should stay in immutable media storage under either design.

The Dojo panel polls activity while open and visible. Cursor information is a track identifier and beat. Project chat can attach a track, clip and beat. Recording downloads are verified against their hashes before a copy enters the existing migration and IndexedDB save flow. Taking a cloud copy is explicit and leaves playback and the active arrangement in place. Device audio, scheduled events and the live graph stay in the browser. Playback review, comments and shared revisions follow normal internet latency.

## Cloud staging and rollout

Use a separate HTTPS API deployment and a dedicated PostgreSQL database. Keep Replit’s existing static Studio deployment for the client. On a disposable database, apply `lib/db/migrations/0001_studio_cloud.sql` with `psql -v ON_ERROR_STOP=1 -f lib/db/migrations/0001_studio_cloud.sql` as the migration owner. A target that restricts `CREATE ROLE` needs a database administrator to create the `NOLOGIN studio_cloud_api` role first. Grant that role to a dedicated API login. Keep migration ownership and privileged credentials separate from the API login. Provision production only after verified backup and restore rehearsal and owner authorization. The Replit post-merge hook continues to install dependencies only.

| Scope | Environment variable | Meaning |
| --- | --- | --- |
| API | `STUDIO_CLOUD_ENABLED=1` | Mounts the optional workspace routes. Disabled by default. |
| API | `DATABASE_URL` | Dedicated non-owner PostgreSQL login granted `studio_cloud_api`. Server secret. |
| API | `PORT` | API listener port. Supply through the API host. |
| API | `STUDIO_CLOUD_WEB_ORIGIN` | Exact allowed Studio origin, such as the staging client origin. |
| API | `STUDIO_CLOUD_AUTH_ORIGIN`, `STUDIO_CLOUD_AUTH_PUBLIC_KEY` | Supabase HTTPS origin and publishable key. |
| API | `STUDIO_CLOUD_ASSET_MIB`, `STUDIO_CLOUD_PROJECT_ASSET_MIB`, `STUDIO_CLOUD_PROJECT_HISTORY_MIB` | Defaults 16 per recording, 128 for project recordings, and 24 for project history. Maximum supported values 32, 512 and 64 respectively. |
| Studio build | `VITE_STUDIO_CLOUD_API_ORIGIN`, `VITE_STUDIO_CLOUD_AUTH_ORIGIN`, `VITE_STUDIO_CLOUD_AUTH_PUBLIC_KEY` | HTTPS origins and `sb_publishable_` key. Leave all three unset for the account-free static build. The client build rejects privileged keys and partial configuration. |

Configure Supabase email verification and the confirmation and magic-link email templates to send `{{ .Token }}` as a one-time code. Use two authorized staging test mailboxes to exercise enrollment, returning sign-in and Dojo invitations. With the built-in SMTP service, eligible addresses are project team members and delivery is rate-limited. Check template customization availability for the plan and use authorized SMTP settings for broader testing. Record delivery and successful verification without saving the codes. Test session expiry, logout and access revocation against staging. The API validates each access token with the configured provider. Ingress needs per-client rate limiting. This version keeps bounded recording bytes in a separate PostgreSQL table, streams normal playback client-side, and reuses existing bytes when file hashes match. Larger media, persistent upload offsets and object storage require a separately tested storage adapter. [Hosted email testing](https://supabase.com/docs/guides/auth/testing-auth-flows) · [SMTP configuration](https://supabase.com/docs/guides/auth/auth-smtp)

Disable `STUDIO_CLOUD_ENABLED` and rebuild the Studio with the three cloud variables unset to roll back exposure. Keep the database backed up so a subsequent release can restore access. Shared cloud data deletion is explicit and removes Studio-owned records. Supabase identity cancellation is still a separate provider operation. [Supabase email templates](https://supabase.com/docs/guides/auth/auth-email-templates) · [PostgreSQL row security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html)

## Build and hosting

Replit serves `artifacts/studio/dist/public`. The Studio artifact runs `build:deploy`, which builds the client and SSR entry, prerenders the landing shell, then stages the preceding release's verified assets. The SSR output in `dist/server` is a build input. The checked-in Replit rewrites cover `/studio`, `/changelog`, `/credits` and `/press` with their trailing-slash variants. Missing asset and API routes retain their HTTP errors. The checked-in post-merge hook installs frozen dependencies and has a test against accidental database actions. [Post-merge database safety](POST_MERGE_DATABASE_SAFETY.md)

| Setting | Scope and current meaning |
| --- | --- |
| `PORT` | Studio Vite defaults to 5173 and the Replit development workflow selects 18425. The separate API entry requires a port. |
| `BASE_PATH` | Static output base, `/` for the current Replit deployment. Keep the selected host’s path and service-worker scope in agreement. |
| `STUDIO_BUILD_SOURCEMAP` | Optional build diagnostics. Value `1` emits hidden maps as files. Keep those files private. Ordinary builds omit them. |
| `VITE_STUDIO_ENABLE_AUDIO_WORKLETS` | Optional compile-time profiling flag. Default builds leave worklets off. |
| `REPL_ID`, `NODE_ENV` | Replit dev tooling selection and build/runtime mode. `REPL_ID` is supplied by the environment where applicable. |
| `DATABASE_URL`, `LOG_LEVEL` | `DATABASE_URL` is a secret required by the separate database package if loaded. `LOG_LEVEL` is optional for the API logger. The static Studio requires neither setting. |

CI validates the checked-out source with `pnpm verify:release`, which builds the workspace, runs unit and API checks, verifies bundle budgets, and exercises dev-browser and built-static browser paths. The checked-in development/deployment and CI Node versions differ. Release compatibility needs validation against the actual publishing runtime. [Release checklist](RELEASE_CHECKLIST.md)

## Repository and tracker history

The baseline is `5487706` on `main`. Relevant integration points include `7198cea` for live audio and native rendering, `11a8438` for instrument fidelity and spatial DSP, `80d0bf0` for static routes and offline shell behavior, and merged PRs #4, #5 and #6 for readiness, public/browser checks and the explicit static artifact build. The connected repository issue and PR searches returned zero visible open records on 2026-12-08. [Issues](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/issues) · [Pull requests](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/pulls)

Engineering work tracked in the repository audit includes qualifying larger projects on real devices, isolating long imports and export work, preserving project edits across tabs, expanding built-in content with verified rights and improving live/export fidelity. Deployment status and provider settings require separate verification. [Feature matrix](FEATURE_MATRIX.md) · [Implementation roadmap](IMPLEMENTATION_ROADMAP.md)
