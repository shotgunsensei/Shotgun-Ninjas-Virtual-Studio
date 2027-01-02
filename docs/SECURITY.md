# Studio security and privacy audit

[Direct modules · rc.27](DIRECT_SYNTHESIS.md) recheck pinned bytes locally for every engine start. Reopening a song cannot choose a URL or download code. Explicit import or engine restoration may download the pinned files. Treat SoundFonts as untrusted data and share only banks whose redistribution is permitted.

The [preview routing fix](AUDIO_ENGINE.md#sound-library-previews--rc26) changes only local graph connections. It adds no network requests, microphone access or stored data.

[rc.26 trust boundary](INSTRUMENT_MODULES.md#engine-supply). Optional engine requests use four fixed credential-free GET locations with size caps, no redirects, no referrer and SHA-256 checks including cache hits. No file or project can specify a module. A dedicated worker is a lifecycle boundary and has origin privileges. Review upstream scripts, executable bytes and licenses before updating any pin. No arbitrary loader, user script, second service or new token.

## Keyboard release follow-up · API tooling

The workspace audit flagged [GHSA-2xrw-5p2q-h55j](https://github.com/advisories/GHSA-2xrw-5p2q-h55j) on Orval's development-only YAML parser. The generator reads the repository's `lib/api-spec/openapi.yaml`. The Studio client has no runtime dependency on this parser. Keep the scoped override on `js-yaml` 4.3.3 or a reviewed patched successor. The one-day minimum release age remains in effect.

The previous pin was 4.3.2 at `146bc4a`. A frozen install resolved 4.3.3, both pnpm audits reported no advisories, the health route parsed unchanged with LF and CRLF, and an invalid YAML control was rejected. The React client and Zod source trees produced by Orval 8.52.0 were byte-identical across the change. The checks compare the local checkout and do not imply a deployment.

| Git content, SHA-256 | Before | After |
|---|---|---|
| `pnpm-lock.yaml` | `7dff9305aa5a47583c8dc5095a9b2684e31bab9434b5892697f5592e14c2d671` | `3dac6ed19bbadf5710a78599712f20bbd508dec2ee2809ddc4b27a3b96038d52` |
| `pnpm-workspace.yaml` | `6f55f0fdb6664ea603782204b0cfe01b8758c1c22fdaa66c021d7c4cfab90d44` | `9955691dc54d2f973677aadcc133b460a1fbe0e34f1d66db5b6f3e59ed03b267` |

## Factory keyboard data boundaries

[Installation](KEYBOARD_FIDELITY.md) rechecks SHA-256 on cache readback and before use. A separate optional IndexedDB receipt cannot authorize or substitute for media. Preview variants use fixed same-origin filenames. The offline installer never removes user audio. The external trials use pinned files outside the production tree. No service-worker scope or remote trust change is required.

[Buffer selection · rc.25](AUDIO_ENGINE.md#buffer-requests-on-the-compatibility-path--rc25) reads the existing local latency setting using the same fixed mapping. There are no additional permissions, remote requests, recording paths or storage fields.

[Wrapped clip tests](AUDIO_ENGINE.md#firefox-clip-playback--rc25) use generated PCM and a disposable browser profile. The test-only API change in Chromium stays outside the distribution. No microphone or output recording is required.

The [rc.24 public checks](STUDIO_QUALIFICATION.md#december-30--rc24-on-replit) used separate disposable profiles and test songs. The rc.25 fallback holds one numeric gain in memory and changes no permissions, storage or network access.

The opt-in Dense Mix test selects a local browser profile before Studio starts. It requires no user media, microphone permission or remote storage. The [test evidence](evidence/rc24/route-windows.json) records numerical signal and timing summaries.

The [live editor probe](../artifacts/studio/scripts/check-live-editor.mjs) isolates each browser profile and opens the public editor and gallery in two tabs of that profile. Offline verification uses the same context as installation. The published [FLAC measurement](evidence/rc23/measured-jetty.json) contains the demo hash and signal measurements. No browser profile, local recording or project database is included.

The [sample sequence comparison](MIXER_ROUTE_REVERSAL.md#render-block-boundaries) uses a second input on the test worklet. It reads only a generated counter buffer. Only frame numbers and summary measurements enter the test attachment.

The [rc.23 mixer probe](MIXER_ROUTE_REVERSAL.md) reads synthetic test signals on the existing context. Its attachment contains measurements and timing only. It requests no microphone, recording, network or storage access.

The [Safari test fixture](SAFARI_TOUCH.md) compares a random local marker and test-only project identifiers. It checks the database list before opening an existing database and reads no project body or blobs. The fixture is outside the client build.

The simulator test link keeps an opener only between two runner-owned documents on the same loopback origin. Its fixed path contains no project identifiers or settings. Neither document reads or writes the other window. The key counters store no individual keystrokes.

The [rc.21 mixer probe](MIXER_ROUTE_REVERSAL.md) uses synthetic input inside the browser. No microphone permission, user recording, hosted service, new package or project migration is involved.

[Project opening · rc.20](PROJECT_OPEN.md) keeps an ID on the current browser history entry through one reload. It adds no project data to the URL, server requests or account state. Existing local media and revision checks still apply.

The rc.19 [publication check](QUALIFICATION.md) takes paths from the Git tree, restricts them to public sample, demo and session folders, and compares exact byte lengths and SHA-256 digests over HTTPS. It rejects redirects. The local Git blob identifier checks checkout consistency. Only the deployment verifier reads Git. No recordings from browser storage enter the probe.

[Playable instrument favorites](INSTRUMENT_DISCOVERY.md) use prefixed bank IDs in the existing local preference object. Collection names remain local text. Search uses catalog data without sending a query. The public page fetches same-origin listening files on explicit playback. No project or user recording is involved.

[Palm Room](PALM_ROOM.md) reuses bounded, same-origin, SHA-256 checked transfers. The hand pack cache is independent of project media. Native Safari checks use fresh synthetic names and an isolated server. No personal project or recording is needed.

**[Stereo export ceiling · rc.16](TRUE_PEAK.md)** — The limiter uses a local worker. Export readings stay out of shared artwork. Post-publication checks use public factory studies and fresh browser contexts with local saving only.

**[Winds, installation and pitch editing · rc.15](WIND_INSTRUMENTS.md)** — Only selected assets are fetched. HTTP failures and mismatched hashes remain failures. A network error before a response can retry once. Pitch edits and master recovery remain local. The pitch worker receives the selected source only.

**[Cabinet responses and vocal cleanup · rc.14](CABINET.md)** — Cabinet PCM travels in full and compact project backups. Project-only files omit the response audio. The optional cloud serializer separates audio by digest and hosted services remain disabled. Process vocals locally.

**[Bowed strings · rc.13](BOWED_INSTRUMENTS.md)** — The installer verifies content hashes before adding the instrument. Removing the offline pack leaves the project’s media and user files intact. No account or recording upload.

**[Glide, rhythm and lossless mixdown · rc.12](BASS_AND_EXPORT.md)** — The title and creator travel in FLAC metadata. Review them before sharing. Encoding runs locally in a module worker. The Safari harness uses a fresh test origin with generated titles.

**[Recording and reversible editing · rc.11](PCM_RECORDING.md)** — Recording still requires local permission. Capture does not send media to a server. The project validator checks frozen notes alongside active notes. Older readers must thaw before downgrade using a current reader.

**[Recorded bass and guitar · rc.10](FRETTED_INSTRUMENTS.md)** — Only the requested recording set or excerpt downloads from the static site. Verify the manifest and all on-disk notices before publication. No accounts, uploads or new hosted service.

**[Ninja Audio Engine 2.0 · rc.9](ENGINE_2.md)** — No new endpoint or storage schema. The diagnostic purge operates only on idle in-memory buffers. The WASM laboratory accepts a separately supplied hash-checked package and generated input.

**[Reference sessions · rc.8](REFERENCE_SESSIONS.md)** — Same-origin session requests omit credentials and reject redirects. Check the exact size and hash before parsing and rekey all imported audio.

**[Recorded mixes · rc.7](INSTRUMENT_MIXES.md)** — Preview bytes are bounded and SHA-256 checked before decoding. Playback and effect selection involve no upload or remote identity.

**[Forge Room · rc.6](FORGE_ROOM.md)** — The tool checks the pinned upstream archive hash before extraction. At runtime only bundled file digests contribute to same-origin sample requests. Removing offline files is scoped to the instrument cache.

**[Time stretch and local song forms · rc.5](STRETCH_AND_FORM.md)** — The local worker receives copied PCM only. Plan review uses the existing command allowlist and per-plan permissions. The verification script reads the public origin without credentials.

**[Shared dynamics · rc.4](CLIP_AND_SIDECHAIN.md)** — Validate bounded clip gains and envelope times before compact restore. Key IDs remain local track references. No new network paths.

**[Local versions and scores · rc.3](LOCAL_VERSIONS.md)** — Per-tab revision counters protect against stale cooperative local writers. They are neither access controls nor a substitute for backup. The existing same-origin and account-free model is unchanged.

**[Shogun Grand · rc.2](SHOGUN_GRAND.md)** — Verified, same-origin hashed piano files use an isolated removable cache. The downloader omits credentials, rejects redirects and validates size and digest before decoding. No additional server, identity, cloud access or storage migration.

The release identifier contains only application version, full Git revision and UTC build time. Verify the served assets independently. This metadata is diagnostic, not a signature.

## Local audio and optional media

Afterglow requests only individually selected same-origin files, refuses redirects and checks each declared length and SHA-256 before committing the track. The recipe is a bounded numeric preset and parameter list. External patch code is never evaluated. The optional Python repair action runs on a local file and writes a separate result. No API keys, private recordings or model weights are in the build.

## Early retry scope

The outer startup screen shares the existing recovery allowlist. A user gesture reads same-origin hashed scripts and styles listed on the page. Redirects, credentials embedded in URLs, queries, fragments and unexpected response types are rejected. The timeout is 15 seconds. No project data is sent or cleared.

## December 17 · development dependency and offline media

Babel's transitive semver 6 dependency is pinned to 6.3.2 for [GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6). The initial full audit reported one moderate finding, while the production audit was clean. After the lock update both reported zero.

Audio evaluations use existing licensed files, temporary outputs and an optional owner-provided model checked against the pinned size and digest. No uploads, provider changes or model distribution. Dojo Cloud remains disabled.

## First-visit offline recovery

Check startup files reads only same-origin fingerprinted script and style links requested by this document. It reads through the worker even on a storage hit, refuses redirects, checks response types and times out network repair after 15 seconds. It does not send project contents.

Recovery opens the Studio route only after a user action with no opener reference. It carries no song, key or account data in the URL. The public host appended Replit analytics. Two observed event attempts contained website, screen, language, page title, hostname, URL and referrer fields. Neither included project data. The cloud endpoint remained unavailable.

## Optional audio models

The model checker reads exactly 230,444 bytes from a user-selected file and compares the SHA-256 locally. It never executes or persists the file. The downloadable desktop tool independently verifies bytes before CPU inference. It has no model fetcher, network listener, project writer or connection to the optional text interpreter. Use an isolated Python environment with reviewed packages, authorized media and a private output folder. Output copies can contain sensitive recordings.

## December 15 · Local trust boundaries

Startup recovery never asks listeners to erase site data. The service worker checks same-origin release resources. The [compact reader](PORTABLE_BACKUP.md) validates source references, lengths, checksums and expansion budgets before committing media. A checksum detects corruption. It cannot prove authorship. Existing saved songs keep their own IDs and media.

Song analysis uses local renders. No audio goes to the optional text interpreter. The [offline model probe](NINJA_PRODUCER_AUDIO_REVIEW.md) is a developer tool with pinned file hashes, separate from the client. Its binaries, models and Python environment must stay outside public assets. No hosted configuration or credential is required for the new workflows. Keep Dojo Cloud disabled.

## Ninja Producer permissions and privacy

Local rules and signal analysis require no credentials. The project is the local editor's copy. Plans have no remote write capability and cannot authorize a cloud operation. The allowlist excludes executable expressions, URLs, file access, track removal and reference edits. Schema checks bound plans to 64 operations, 12 new tracks, 512 notes per clip and 2,048 notes total. The UI checks the reviewed snapshot, required permission and transport state at commit. A changed project invalidates the draft. A saved plan is untrusted input and re-enters validation.

Only the [optional companion](../scripts/producer/README.md) accepts model requests on a dedicated loopback origin. It requires a one-use pairing link, a session cookie and matching request metadata. External credentials remain in its process environment. The server accepts a bounded text instruction after one-time consent, enforces fixed destinations and reduces output to a supported intent. Model output cannot issue DAW operations directly. No route accepts recording bytes, project payloads or secrets from the browser. Users should keep sensitive information out of the text itself.

The local model check requires a local installation and cloud-disabled status. The optional network interpreter requires an owner-defined allowance and reserves estimated spending before dispatch. Incomplete requests can consume reservations. The external provider's invoice is authoritative. The local ledger holds counters and estimates. The browser stores local project presets, which may include user-supplied names. No storage migration, service role, hosted secret or deployment setting is introduced. Stop the companion to revoke the session. Review the [rollback steps](NINJA_PRODUCER.md) before distributing a build.

## Public Sound Vault media

The catalog and recordings are public static files. Loads use same-origin requests with credentials omitted and redirects rejected. The 512 KiB index cap and the WAV byte limit apply to the received body even with compression or no Content-Length. The compiled index digest and content-derived WAV digests bind the metadata and bytes to this build. Invalid lengths, formats, durations and hashes fail before insertion. Project recording blobs stay local and no public catalog URL grants access to private project media.

Verification requires a secure context such as HTTPS or localhost. The service worker does not retain Vault WAVs. A browser may reuse its own HTTP cache. Private cloud routes and production configuration are unchanged. Dojo Cloud stays off.

## December 12, 2026 · Recovery boundary

A disposable local PostgreSQL 17.12 cluster was stopped, archived, restored into another directory and restarted. All 1,647 file paths and hashes matched before restart. Digests matched for all eight application tables, including a 37,088-byte recording. With RLS enabled, the owner and editor could read their project, document and recording. The unrelated user saw none. This used synthetic identities. Hosted backup restoration, expiry, account erasure, request limits and hosted security settings remain separate gates. Keep the production deployment static and Dojo Cloud disabled.

Source review for baseline `5487706` on 2026-12-08. Production scope is the static Studio artifact. The separate Express/Drizzle workspace is included in the dependency and interface review. Provider headers, account configuration, hosted infrastructure and production traffic require separate verification.

## Trust boundaries and safeguards

| Boundary | Existing behavior | Evidence |
| --- | --- | --- |
| App origin | Project metadata, recorded audio and imported samples are scoped to browser storage on the serving origin. Same-origin code runs with the page’s access to this data. | `src/lib/storage/db.ts`, `src/lib/settings.ts` |
| Imported JSON and audio | External project JSON receives size, shape, nesting, finite-number, identifier and base64 checks before migration or persistence. Mixer settings validate insert types, supported automation targets and value ranges, and feedback across dry and send edges, including sends established only by automation. Missing legacy optional values retain migration defaults. File checks, decode failure handling and missing-source recovery protect project state. Current checks cover selected fields and resource budgets. | `src/lib/storage/importValidation.ts`, `src/lib/storage/performanceGuards.ts`, storage import/replacement tests |
| Media permissions | The browser owns microphone permission. The recorder obtains a stream on recording demand and stops owned tracks during teardown. Guitar and bass tuning start on user request, with an analyser-only graph and owned stream cleanup after Stop and panel teardown. Standard MIDI omits sysex. | `src/lib/audio/recorder.ts`, `src/components/instruments/InputTuner.tsx`, `src/lib/midi/midi.ts`, recorder and tuner lifecycle tests |
| Modules | The plugin host invokes bundled factories. Remote WAM loading fails closed and displays an explanation. AudioWorklet profiling is opt-in at build time. | `src/lib/plugins/host.ts`, `src/lib/plugins/wam-loader.ts` |
| Sharing and caching | The app creates downloads locally. A deliberate Share action may hand a file to the system share sheet. The service worker bypasses API paths, cross-origin requests and private media paths. Factory WAVs are the intended audio-cache exception. | `src/lib/share.ts`, `src/components/Header.tsx`, `public/sw.js` |
| Dojo review files | Bounded review headers carry beat-linked plain text and self-entered author names. SHA-256 checks enclosed portable project bytes. Review import validates the project envelope before saving a local copy, and conflicting comment IDs fail before write. Review packets include attached project audio. Feedback packets carry text and snapshot identifiers. | `src/lib/storage/dojoReviews.ts`, `dojo-sessions.spec.ts` |
| Optional cloud identity and storage | Anonymous local use continues. Configured cloud requests use verified Supabase email sessions, exact-origin CORS, project membership and PostgreSQL RLS. Recording and document access requires the workspace copy permission. | `.replit`, `artifacts/api-server/src/routes/cloud.ts`, `lib/db/migrations/0001_studio_cloud.sql`, [Free Product Policy](../FREE_PRODUCT_POLICY.md) |
| Dependencies | pnpm lockfile, minimum release age and explicit dependency build controls apply to workspace installation. Workspace overrides cover the reviewed `body-parser`, `path-to-regexp`, `qs` and `proxy-addr` versions. The API test verifies configured dependency behavior and health over loopback. | `pnpm-workspace.yaml`, `.github/workflows/release-verification.yml`, `artifacts/api-server/scripts/dependency-security.test.ts` |
| Operational data | API request logging retains route path, method and request ID while eliding the query string, and redacts authorization/cookie headers if present. Browser diagnostics and recovery downloads can contain local project details and should be shared deliberately. | `artifacts/api-server/src/app.ts`, `artifacts/api-server/src/lib/logger.ts`, Studio error recovery UI |

## Dependency audit

Both scans on the mixing and production candidate returned zero known advisories. The full workspace scan covered 588 dependencies and the production-only scan covered 139. No package dependencies changed during this milestone.

At baseline `fabc7ba`, pnpm 10.34.5 reported 80 workspace advisories and three in the production-only scan. The production dependency patches reduced those counts to 77 and zero. The critical and high follow-up left four moderate and two low findings. The latest frozen candidate `f7a0c82` cleared all six. Both audits exited 0 with zero advisories. The workspace audit includes build tools and dependencies that Vite can bundle from development packages.

| Production dependency path | Severity | Patched release |
| --- | --- | --- |
| `lib/api-zod > zod` and the Zod dependency in `lib/db` | High | Zod `4.6.6` in both production packages. Drizzle's schema generator accepts Zod v4. Orval reads the API schema package manifest for its Zod output. [Advisory](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) |
| `artifacts/api-server > express > body-parser` | High | `body-parser` `2.4.0` for the installed 2.x line. [Advisory](https://github.com/advisories/GHSA-27r3-jxmh-p828) |
| `artifacts/api-server > express > qs` | Moderate | `qs` `6.16.1`. [Advisory](https://github.com/advisories/GHSA-6pq8-jhm2-2vcw) |

The Express dependencies use the existing workspace overrides. The frozen install, OpenAPI regeneration and a local Drizzle schema probe passed. Both generated API directories matched the checked-in contracts. The API suite verifies normal gzip JSON and form decoding and the health schema response contract.

The workspace follow-up updated Orval to `8.22.0` and resolved both 7.x `cross-spawn` paths to `7.1.2`. Vite `7.3.8` covers the 7.x advisory floor, including the additional maintainer-published critical advisory. The shared Zod catalog now uses `4.6.6`. Compatible updates also cover PostCSS, Nano ID, both Picomatch majors, Browserslist, Lodash, source-map-js, fast-uri and js-yaml. Regenerated API output preserves the OpenAPI health route and schema. [Orval release](https://github.com/orval-labs/orval/releases/tag/v8.22.0) · [cross-spawn release](https://github.com/moxystudio/node-cross-spawn/releases/tag/v7.1.2) · [Vite advisory](https://github.com/vitejs/vite/security/advisories/GHSA-p4f5-76q4-ffq7)

| Remediated workspace path | Severity | Resolution |
| --- | --- | --- |
| API development logging through `pino-pretty > fast-copy` | Moderate | `fast-copy` `4.1.0`. [GHSA-jggr-w7fw-pc2j](https://github.com/advisories/GHSA-jggr-w7fw-pc2j) |
| API code generation through `orval > typedoc > minimatch` | Moderate, two findings | Orval `8.52.0` makes TypeDoc optional. The frozen graph has neither TypeDoc nor minimatch. [Orval 8.52.0](https://github.com/orval-labs/orval/releases/tag/v8.52.0) · [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249) · [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4) |
| Studio CSS tooling through `@tailwindcss/typography > postcss-selector-parser` | Moderate, plus a later high advisory | Scoped override to `6.1.6` covers both published advisories. [GHSA-rj75-hqrm-r3gf](https://github.com/advisories/GHSA-rj75-hqrm-r3gf) · [GHSA-73q4-x9m2-5h2r](https://github.com/advisories/GHSA-73q4-x9m2-5h2r) |
| Mockup React tooling through `@vitejs/plugin-react > @babel/core` | Low | `@babel/core` `7.29.6`. [GHSA-4x5r-pxfx-6jf8](https://github.com/advisories/GHSA-4x5r-pxfx-6jf8) |
| API and shared build tooling through `esbuild` | Low | `esbuild` `0.28.1` with `tsx` `4.23.15`, which declares support for esbuild 0.28.x. [GHSA-g7r4-m6w7-qqqr](https://github.com/advisories/GHSA-g7r4-m6w7-qqqr) |

TypeDoc failed a normal glob expansion with minimatch 11. The workspace generates React Query and Zod contracts, so Orval's optional documentation dependencies can stay out of the install. The updated configuration explicitly generates React Query v5 hooks for the workspace's catalog dependency.

The existing esbuild override exceeds the declared ranges in Drizzle Kit 0.31.9 and esbuild-plugin-pino 2.3.3. The patched graph passed native builds on Windows and Linux, offline Drizzle configuration loading, and production and development logging with the emitted API bundle.

## Imported instrument safeguards

SF2 and SFZ import reads only user-selected local files and bounded WAV regions. SFZ directives, remote paths, and directory traversal are rejected. The SF2 worker parses bytes and returns data and audio blobs. It cannot enable extra script or plugins. The factory sample stager separately requires exact asset and license evidence hashes. Its opt-in fetch only stages directly reviewed HTTPS assets. It does not publish data. [Sample licenses](SAMPLE_LICENSES.md)

Vocal pitch and mastering analysis send PCM to bundled workers in the same browser. The mastering reference is a user-selected local WAV. Optional WAV title and creator tags are written into the chosen download and may be visible to recipients of the file.

## Open hardening items

| Priority | Finding and scope | Acceptance evidence |
| --- | --- | --- |
| High before adding cloud or external plugins | Same-origin script access would expose local projects. The checked-in static host configuration has no verified Content Security Policy, frame-embedding policy, Permissions Policy or transport security configuration. Provider defaults were outside this source audit. | Record actual headers on the deployed origin, apply compatible policies at the host as needed, and run static routes, downloads, service-worker updates, microphone, MIDI and worklet checks against a staging deployment. |
| High before exposing dev infrastructure | Studio Vite dev and preview bind broadly when run through the package scripts and allow any host. This is separate from the configured static product deploy. | Bind local verification to loopback. Qualify the exact dev proxy/host requirements before adding an allowlist or exposing preview outside trusted environments. |
| High for project availability | Separate tabs can modify the same local project. Site-data clearing, profile isolation, storage pressure and service-worker/browser behavior can affect availability. | Exercise conflicting sessions and browser storage failure on disposable profiles. Preserve both revisions via explicit conflict handling and verify portable backups including media. |
| Medium for imported content | Parsed import structure is bounded, but JSON parse and large base64/media processing can still consume memory. Selected structure checks are narrower than a full cross-reference, field-range and decoded-audio budget check. | Verify invalid imports preserve current project and existing saves. Add representative largest-valid and invalid media fixtures while measuring long tasks and memory under supported device budgets. |
| Medium before adding protected API data | Separate Express middleware currently enables general CORS and parses bodies globally. The only route is public health. Authentication, tenant scoping, authorization, CSRF decision, upload constraints and audit requirements need a new design when protected endpoints exist. | Introduce origin and route-specific controls with authorization and tenant isolation tests before exposing project data. Establish backup/restore and migration rollback for any database target. |
| Medium for release accuracy | The Trust & Privacy dialog makes absolute local/offline statements. Current behavior includes ordinary application fetches, lazy assets and explicit system sharing of user-selected files. | Document same-origin requests, first-use connectivity requirements and explicit outbound sharing accurately. Verify these states under online and offline conditions. |

The cloud API sets the verified identity inside a transaction under `studio_cloud_api`. PostgreSQL policies scope documents, recording bytes, history and conversations independently. A workspace owner can issue a 24-hour, single-use invitation bound to a verified recipient email and remove access. The service returns private data with `Cache-Control: no-store` and validates recording containers and SHA-256 before writing. Studio revisions accept bounded JSON and no archive uploads. Cloud roles govern server copies. A previously authorized collaborator can retain a local copy. The local Studio continues to permit account-free editing and export.

The storage boundary uses authenticated asset downloads. Short-lived object-storage links, chunked uploads, ingress abuse controls, physical database backup/restore, identity deletion at the provider, and production retention drills remain rollout checks. An isolated third-party plugin design needs a reviewed execution boundary, explicit user trust, pinned artifacts and audio-node lifecycle tests before activation. [Studio architecture](STUDIO_ARCHITECTURE.md) · [Release checklist](RELEASE_CHECKLIST.md)
