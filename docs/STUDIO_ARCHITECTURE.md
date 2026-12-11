# Studio architecture

Audit baseline `5487706` on 2026-12-08. The public product is Shotgun Ninjas Virtual Studio, a free, local-first browser DAW. Its studio build requires a static web host and browser storage. The workspace also holds separate development artifacts and an API scaffold.

## Workspace and runtime

| Boundary | Source | Responsibility |
| --- | --- | --- |
| Package management | `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml` | pnpm workspace with TypeScript 5.9, installed with the frozen lockfile. The root rejects npm and Yarn installs. GitHub CI declares Node 24 and pnpm 10.34.5. |
| Public app | `artifacts/studio/src/main.tsx`, `router.tsx`, `pages/` | React 19 and wouter. The public entry, changelog, credits, press page and Studio are lazy routes. The default Studio uses graphite and cyan with red recording and clip indicators, selectable themes, and a locally served Inter font. |
| Editing shell | `artifacts/studio/src/App.tsx`, `store.ts`, `types.ts`, `components/` | Basic and Advanced clients edit the same in-memory project. The store owns project graph edits and publishes snapshots to subscribers. The project model carries track, clip, sound, automation, mixer and sample-reference data. |
| Live audio | `artifacts/studio/src/lib/audio/`, `hooks/useTransport.ts`, `lib/performance/` | Tone.js and native Web Audio implement transport, lookahead scheduling, instrument voices, buses, live inputs, real microphone capture, metering and teardown. The audio engine owns the live graph. Performance inputs converge on the input router. |
| Rendering and interchange | `artifacts/studio/src/lib/audio/export.ts`, `lib/export/`, `lib/import/` | A separate native `OfflineAudioContext` renders audio. WAV, MP3, stems, MIDI, MusicXML, project JSON and DAW Pack outputs use independent serializers or encoders. Live/native parity varies by processor and voice. |
| Local storage | `artifacts/studio/src/lib/storage/`, `App.tsx`, `lib/settings.ts` | IndexedDB holds project metadata and binary media. localStorage holds preferences, MIDI mapping banks and bounded jam recovery. User-initiated JSON export is the portable backup path. |
| Offline distribution | `artifacts/studio/public/sw.js`, `src/lib/pwa.ts` | Production registers a versioned service worker. Shell assets are precached and lazy chunks and factory zones are cached on demand. Project blobs remain in IndexedDB. A vended sample still requires a successful first fetch before it can play offline. |
| Separate applications | `artifacts/shotgun-ninjas-video`, `artifacts/mockup-sandbox` | Promotional video and preview workspaces built by the monorepo. The Replit Studio deploy selects only the Studio artifact. |
| Server scaffolding | `artifacts/api-server`, `lib/api-spec`, `lib/api-zod`, `lib/api-client-react`, `lib/db` | Express exposes `GET /api/healthz`. OpenAPI, Zod and a generated React client describe that endpoint. The Drizzle/PostgreSQL package has an empty schema. The static Studio has no authenticated runtime service or dependency on this database. |

## Mixer routing and compatibility

The project owns custom group and auxiliary buses, source outputs, insert chains, solo, automation and sends. The live graph and export renderer share topology validation, solo path selection, native bus processing and compressor delay compensation. Mixer state saves through the existing IndexedDB and portable project flows. The writer selects v9 for basic routing, v10 for advanced buses, and v11 for automation targeting individual inserts or sends. [Audio engine](AUDIO_ENGINE.md#custom-mixer-routing) · [Rollback](IMPLEMENTATION_ROADMAP.md#reversible-rollout)

## Workflow and device boundaries

- Advanced Studio uses the same project store and transport in arrangement, bottom editor, Mix Chamber, and touch task views. The desktop console replaces the inline console while open. Several desktop insert editors can share one console. Each editor reads and updates the same track or bus as its inline control and closes with its owning console or insert. Touch views keep modal editors.
- Panel dimensions, inspector docking, control size, and the selected bottom editor are local preferences stored under `studio.workspace.layout.v1`. Existing panel visibility keys still apply. Preferences can be removed independently of project and media storage.
- The studio selects a phone layout below 600 px, tablet drawers from 600 to 1023 px and the desktop workspace from 1024 px. The local device still determines microphone, touch, keyboard, MIDI and audio-policy behavior. Chromium viewport tests provide UI coverage. Physical phone, tablet, assistive technology, MIDI and microphone acceptance requires device runs.
- The browser audio context requires activation from a user gesture. Standard Web MIDI uses `sysex: false` and reports unavailable or denied access. Microphone capture uses `getUserMedia` and `MediaRecorder` and requires the browser permission and a secure context.
- The default audio path uses Tone.js and native Web Audio. `VITE_STUDIO_ENABLE_AUDIO_WORKLETS=1` enables a profiling path. Remote WAM loading fails closed. See [Audio engine](AUDIO_ENGINE.md) and [Security](SECURITY.md).

## Persistence and rollback

Dojo Sessions stores reviews in a separate `shotgun-ninjas-dojo` IndexedDB database. A `.sndojo` file carries a versioned UTF-8 review header and the existing portable project document. A `.sndojo-feedback` file carries the header and comments only. SHA-256 pins the project copy and read-write transactions merge immutable comment IDs. BroadcastChannel signals same-origin tabs to reread IndexedDB. Saving a review as a project creates a separate portable import. Previous Studio builds can read the existing project format and ignore the review database.

Imported multisample maps extend the existing custom instrument field. A version 8 write carries the map, asset links, and authored zones. Direct import, Save As, local saves, and portable import use project-owned sample keys. Sample-inclusive JSON checks the existing 150 MiB import boundary before encoding oversized media. Projects without mapped instruments still write version 7, and the current reader accepts earlier versions. A rollback to a pre-v8 Studio cannot open a v8 project. Preserve its portable backup and the last compatible app build if rollback is needed.

A project-only export preserves the map and sample references. The relink picker accepts an extracted WAV for each SF2-derived asset.

The IndexedDB name is `shotgun-ninjas-studio`, version 2, with `projects`, `blobs` and `meta` stores. Project payload migration has a separate version, currently 12. Writers use the oldest version that preserves each project's behavior. The client normalizes older snapshots when loading and hydrates referenced media from blobs. Write calls are serialized per page, with metadata and media coordinated in IndexedDB transactions. Autosave and recovery draft are separate paths governed by the same user setting. Simultaneous edits from separate tabs can win in write order because the local project has no cross-tab revision conflict protocol.

Keep the same origin and storage keys when updating the Studio. A different origin opens a different browser store. Use portable `.snproj.json` with embedded media to move between origins, and verify the import on a disposable browser profile before assuming it is a complete backup. Re-link any media reported missing. Retain the last compatible Studio build and a copy of the project from before editing with v12 controls. A v11 reader cannot preserve v12 mixer settings, so reopening an edited project requires a v12-capable build. The IndexedDB store layout stays at version 2.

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
