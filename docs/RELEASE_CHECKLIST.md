# Studio Release Checklist

For [direct synthesis · rc.27](DIRECT_SYNTHESIS.md#acceptance), run the external fixture matrix, 44.1 kHz, Dense Mix, the production worker checks and native desktop Safari with modules enabled. Verify both offline imports and the digital signal against the publication receipt.

For [pack previews](AUDIO_ENGINE.md#sound-library-previews--rc26), play Demon Truck through the master with the normal and forced compatibility contexts. Check Stop, replay, Panic and sibling isolation in Chrome and Firefox. Keep the 750 ms dense demo limit.

[Optional instruments · rc.26](INSTRUMENT_MODULES.md#acceptance-and-rollback). Check default-off behavior, cold and offline engine imports in Chrome, Edge and Firefox, the explicit native Safari module run, invalid bytes, cancellation, the 37-frame shift, full portable packs and 96 kHz export after removal. Recheck the live build with its publication receipt.

## Recorded keyboard gate

Follow [keyboard qualification](KEYBOARD_QUALIFICATION.md) in isolation. Compare eleven inventories with the release tree. Confirm that the Reference installation includes its hammer releases, then restore the portable songs after removal. Keep the earlier build and hashed assets available. Check native desktop Safari and listening results before sign-off. Keep independent iOS results visible. See [rollback](KEYBOARD_FIDELITY.md#recovery).

[Compatibility buffers · rc.25](AUDIO_ENGINE.md#buffer-requests-on-the-compatibility-path--rc25). Check one running clock from before imports, the requested hint and the fallback after block rejection. Compare the browser's reported latency, render size, elapsed audio time and starts. Keep real Firefox measurements separate from Chrome's simulated compatibility path.

[Firefox clip playback](AUDIO_ENGINE.md#firefox-clip-playback--rc25) requires signal at the master, recovery from mute across a loop, silence on Stop and release after setup failure. Include the built Firefox project-import case in the release checks.

For [rc.25](MIXER_ROUTE_REVERSAL.md#interrupted-fades--rc25), run mixer-fades.spec.ts in Chrome and Firefox, the mastering comparison and both live mixer block sizes. Check the edit at the exact endpoint, repeated edits and delayed resume. For the next deployment use the [rc.24 active digest](evidence/rc24/publication.json) as the expected retained digest.

Use the [archived selection procedure](PROJECT_OPEN.md#upgrading-from-an-archived-client) for rc.23 to rc.24. Check two named songs with automatic restore on, then repeat with an uncommitted B edit and restore off. Retain the rc.17 to rc.23 rehearsal as the historical shared-pointer control.

For live mixer changes, repeat the [standard and Dense Mix windows](MIXER_ROUTE_REVERSAL.md#dense-mix-route-timing--rc24) separately. Inspect both cabinet directions, edit times, threshold failures and any repeated timestamps. A Dense Mix run on a browser that falls back to smaller blocks cannot qualify the 768-frame path.

For rc.24, compare [rapid mixer trials](STUDIO_STRESS.md#rapid-mixer-trial) with the [verified public rc.23 files](evidence/rc23/verified.json). Test both consoles including horizontal scrolling below the header row. Run the waveform probe separately and require desktop Safari. After any new publication generate a new receipt, verify the retained rc.23 digest, and run the public editor and gallery together in a new directory. Keep the rc.23 receipt as historical evidence.

Repeat [the render block controls](MIXER_ROUTE_REVERSAL.md#render-block-boundaries) after probe changes. Require rejection of an omitted block, one corrupt sample number and consecutive clock mismatches. Preserve all earlier incomplete trials in the record.

For [rc.23](MIXER_ROUTE_REVERSAL.md), verify the full level range during parallel compressor edits, undo during a fade, delayed cleanup and a cabinet tail in both directions. Keep any missing frames in the report. Run desktop Safari independently. The owner deferred iOS support for this cycle, so a failed iOS diagnostic stays failed without blocking desktop integration.

For [rc.22](MIXER_ROUTE_REVERSAL.md), run the routing unit and live waveform checks in isolation. Verify that the original processor survives reversal, that the scheduled ramp reaches 0.50 and that the delayed-cleanup constant signal reaches 0.60. Check both protected endpoints and both routing directions. Compare the ringing filter against the untouched channel after the source falls silent.

For [Safari recovery](SAFARI_TOUCH.md), inspect the saved and reopened revision, then verify the title or the entire first drum bar. Run project-open.spec.ts with the independent empty profile. A successful recovery comparison cannot clear a failed native input check.

For [rc.21](MIXER_ROUTE_REVERSAL.md), run the live mixer unit suite and waveform test separately from builds and exports. Check the 0.60 left return, the reverse direction, rapid edits, feedback prevention and disposal. An incomplete capture fails the trial. Verify listening and physical devices independently.

For [rc.20](PROJECT_OPEN.md), open a saved session with restore on and off, change tempo, save, reload and reopen offline. Check sidebar, import, Save as, New, concurrent saves and preservation failures. Repeat on the published build using a fresh profile after an authorized deployment.

Check two distinct projects across individual update consent with restore disabled. Rehearse any archived predecessor separately because the older client prepares the initial reload. Verify wide touch and non-touch [transfer limits](PACK_TRANSFER.md) independently.

Check a fresh startup with and without readable cached HTML. Delete both shell documents only in a disposable profile, trigger the online check, then reload online and disconnect. A successful cache write without a readable response must never light the Offline badge. Review [device limits and the archived upgrade](PROJECT_OPEN.md).

Use the [complete media check](QUALIFICATION.md) with publication-media.test.ts before publishing. Verify ten inventories and the previous retained digest, then run the public browser probe. A touch-only diagnostic must leave the original iOS rename failure visible.

For [instrument discovery](INSTRUMENT_DISCOVERY.md) verify first browsing without audio transfers, sample requests after activation, an independent star after reopening, and the smallest phone width. Run the production browser probe with a fresh output folder. rc.18 also checks a gallery performance at the official origin, zero early media requests and search in the live catalog.

For [Palm Room](PALM_ROOM.md), check the manifest, source license, original fingerprints, cross-channel matches, both excerpts, 48 FLACs and independent cache deletion. Verify live dry preview on all five profiles. Confirm simulator failures keep a nonzero exit and distinguish the independent control from Studio interaction.

After verifying the manifest on rc.15 or newer, run `node artifacts/studio/scripts/check-live-editor.mjs <publication.json> <empty-folder>` in a checkout with the same catalog. Use installed Chrome, Edge and Playwright Firefox. It checks the build identity before and after, creates fresh browser profiles, opens the three new audition groups, verifies a downloaded bank while offline, freezes and thaws Jetty, and saves an actual 24-bit FLAC to the evidence folder. rc.16 also selects a −6 dBTP ceiling and records the post-export meter. Never use a personal profile for this check.

**[Stereo export ceiling · rc.16](TRUE_PEAK.md)** — Compare the Night Signal files. Run the independent true-peak decoder and check unsupported modes and the disabled default. The output receipt includes peak reduction. Downgrade to rc.15 without a schema migration.

See the [release ledger and device matrix](STUDIO_QUALIFICATION.md) for deployment receipts, iPhone infrastructure evidence, recovery and the remaining gates.

**[Winds, installation and pitch editing · rc.15](WIND_INSTRUMENTS.md)** — Run the [transfer cases](PACK_TRANSFER.md), five bank verifiers, independently check the PCM audit and verify each live audio file. Restore a project with partial master controls and a vocal take with two edited notes. Keep the original recording before rollback.

[Seven-size comparison and playback tour](evidence/layout14/README.md) · [rc.10 production files](evidence/rc10/publication.json) · [rc.11 production files](evidence/rc11/publication.json)

**[Cabinet responses and vocal cleanup · rc.14](CABINET.md)** — Verify the earliest impulse and the tail, automation, bypass, floating editor, orphaned slot, repaired project and independent vocal takes. To roll back save an archive with media. Remove cabinets in a copy, then test that copy in rc.13. Keep the original and impulse.

**[Bowed strings · rc.13](BOWED_INSTRUMENTS.md)** — Run the Bow verifier and all instrument browser cases. Verify 307 deliveries, three notices and eight studio previews against the active deployment. Compare the SHA-256 digest of the retained release index with the previous publication.

**[Glide, rhythm and lossless mixdown · rc.12](BASS_AND_EXPORT.md)** — Check the 19 generated hats, glide midpoint, full release and independent decode matrix. Test the actual FLAC download and worker cancellation. Verify a real trusted tap and typed title on each Safari target.

**[Recording and reversible editing · rc.11](PCM_RECORDING.md)** — Check free PCM, early stop, punch boundaries, blocked worklet, comp, frozen score restore and portable media. Before rollback to rc.10, thaw schema 14 scores in this release and verify a backup. See [the rollback procedure](TRACK_FREEZE.md).

**[Recorded bass and guitar · rc.10](FRETTED_INSTRUMENTS.md)** — Verify all four banks, notices and eight previews, independent project copies, offline restore and WAV. Roll back to rc.9 without clearing site data. Separate driver readiness, independent tap delivery and application results on iOS.

**[Ninja Audio Engine 2.0 · rc.9](ENGINE_2.md)** — Confirm the default and opt-in drum paths independently. Test pool release and failure, Shogun, Forge Room and the offline render. Roll back to rc.8 with the previous assets and local project stores intact.

**[Reference sessions · rc.8](REFERENCE_SESSIONS.md)** — Check the seven extra session files at the public origin. Verify preview, download, repeat save during playback, damaged data and rollback to rc.7.

**[Recorded mixes · rc.7](INSTRUMENT_MIXES.md)** — Compare direct and bypassed WAVs, verify the four excerpts at the deployed origin and check filtered, bypassed and hidden display behavior. Preserve all existing storage during rollback.

**[Forge Room · rc.6](FORGE_ROOM.md)** — Verify new FLAC bytes and notices in addition to the current and retained bundles. Check project-owned hits after cache removal. The saved instrument uses the current project schema.

**[Time stretch and local song forms · rc.5](STRETCH_AND_FORM.md)** — Run the new grid verifier, worker and form tests and confirm active and retained public asset bytes. Preserve a sample-inclusive backup. Rollback requires no new storage migration.

## Clip envelope rollback

Write schema 13 only for songs using clip envelopes or sidechain inserts. Keep a version in Load and a portable project with samples before changing builds. To open the arrangement in rc.3, restore a separate copy in rc.4, remove sidechain inserts and their lanes, use Reset this clip on every edited region, save a v2 portable backup, and verify it in a second browser profile. Retain the original processed project and a WAV mix. Older clients cannot reproduce these gain curves. Do not downgrade the active profile or clear IndexedDB.

## Local revision and version rollback

Before testing a downgrade, save a sample-inclusive portable copy of each open branch and restore it in a second profile. Close editing tabs before switching versions. This change uses additive metadata in the existing v2 IndexedDB stores. A snapshot is a separate project with copied media. Restore it as a working copy before downgrading. Older clients ignore revision counters, treat snapshots as ordinary projects, and only display the most recent recovery slot. Preserve the database, secondary drafts and same-origin assets. Avoid running old writers beside the upgraded editor.

**[Shogun Grand · rc.2](SHOGUN_GRAND.md)** — Run the manifest verifier with both WAVs. Check invalid file recovery, removal and offline reopening, the seven gallery sizes and MOD. Compare live build time, commit tree, active and retained hashes. Keep physical devices and independent Safari controls separate.

For 4.6 candidates verify studio-build.json, version, merged tree, retained assets and two-tab updates. Follow the [program checks and rollback](PROFESSIONAL_PROGRAM.md). A failed independent simulator control remains a failed check. Require the iPhone checks before claiming iOS support.

## Long mix release and rollback

Use the isolated runs in [Studio stress](STUDIO_STRESS.md). Compare actual clock advance, live oscillator count and browser underruns. Run the iPhone plain-button control alongside real onboarding and test cold recovery in mobile WebKit. Record device limitations explicitly. Verify 40 individual Afterglow WAVs plus the five notices and manifests against the original download. Browse without fetching recordings, edit a recipe and restore with the network blocked. Review the Producer helper with and without authorized local weights.

Retain the previous 45916c1 assets and test both open tabs during publication. Roll back by serving that release with its retained assets and Dojo Cloud off. No migration, account or local data reset is needed. Back up edited Afterglow patches before resaving on an older build.

## Production audio clock · December 17

Run basic-production.spec.ts on the compiled site. Require one running context during audible playback and repeat on mobile WebKit around suspension. Retain 9868526 assets for existing tabs. Roll back to the 9868526 static build and its retained assets with Dojo Cloud off if startup regresses. No project migration is involved.

## Native Safari input control

Check [simulator startup](SAFARI_TOUCH.md#establish-simulator-readiness) before diagnosing an app timeout. Test stale startup acknowledgements, an obscured starter and trusted keys that do not edit a field. Keep each launch, click, input, playback and recovery result separate.

On the selected iOS simulator, compare the plain setup button's trusted event sequence with the Blank Project sequence. The setup document has no Studio imports. Record incomplete gestures and any driver reset errors separately. A passing control alone cannot satisfy onboarding or physical device acceptance.

## Recovery before worker readiness

Hold the first Studio cache request, save a named song and cut connectivity. When the outer application bundle is missing, reconnect and tap Retry Studio. Verify the saved name, wait for the Offline check mark and reopen offline again. Test an unavailable editor chunk separately with the original failed tab still open.

## Optional pack

Run `python scripts/afterglow/verify.py` and confirm the [Afterglow archive](AFTERGLOW.md) served by the host has the same SHA-256. A fresh Studio startup must issue no request for the ZIP.

## December 17 · release and rollback

1. Run clean, insert, synth and WAV probes sequentially following [Studio stress](STUDIO_STRESS.md). Require empty error logs, full spectral coverage and zero underruns for a clean run. Preserve failed trials.
2. Validate touch onboarding, suspended playback, a rejected restart, successful retry and project restoration. Repeat on physical Safari with a call interruption, permission denial, a real microphone recording and a cold offline restart before signing off a device.
3. Check the opt-in audio file tool with and without a verified model. Keep model files and test renders outside the client.
4. Retain the active `45957b2` assets for returning tabs. Roll back by serving that build with its retained assets and Dojo Cloud off. No data migration or local storage clearing is needed.

## First-visit offline recovery

For the cache repair follow-up, verify the named project reopens with the failed tab still open, including when a background cache write beats the retry. Retain the prior release at 79ebff6 for rollback. Do not delete user storage.

On a cold Basic launch, save a named song. Cut connectivity before the Offline indicator and verify that a missing editor module offers recovery without clearing data. Reconnect, open a fresh Studio tab, verify the saved name and wait for the check mark before a second offline reload. Roll back to the static 61c8b6c build and its retained assets if necessary. No storage change. Dojo Cloud stays off.

## Studio voices · base 76aa7b2f

Run the frozen install, both dependency audits, workspace release gate and file-tool checks. Recheck every CC0 WAV, license and mapping, the local-only recipe and offline save. On the phone tap through onboarding, enable audio and check a nonzero peak before saving a named project. Reload while the host is unavailable. Track native Safari results separately. Re-run the stress benchmark in Playback and Balanced and preserve failures. Keep Dojo Cloud off. Roll back by restoring the previous static deployment with its retained hashed assets and leave browser storage intact.

## December 15, 2026 · Studio resilience

Branch `codex/studio-resilience` started from `e3e73f7`. Run the pinned frozen workspace installation, both audits and `pnpm verify:release` as described below. Use a stable checkout for the complete run. Changing scanned Markdown during Vite tests can trigger navigation. A mid-run failure in drum ownership passed all nine checks on three repetitions. The workspace has no separate lint command. Keep the simulated provider suite credential-free.

| Candidate checks | Evidence and release procedure |
|---|---|
| Load and recovery | The built shell passed missing entry and route retry and first-visit Basic offline reload. Recheck recovery for HTML served as a script, redirected scripts and unavailable analysis workers. Preserve local data. |
| Transport and editing | Development checks passed demo playback, Enable Audio, Stop, Panic, mixer routing, instrument changes and single scheduler ownership through project replacement. Run the separate ten-minute production playback check, Space pause and resume, visualizer visibility, Performance Mode and instrument memory checks on the release. |
| Saving and exports | Manual-save automation skipped redundant writes. [Backup checks](PORTABLE_BACKUP.md) include WAV import, local save and load, JSON, v3 restore and previous v2 reader. [Stress checks](STUDIO_STRESS.md) include a ten-minute WAV and a 128-track trial with a remaining underrun. Compare production and development startup on the same device. |
| Producer | Passed offline accept with unopened editor, undo and redo, split persistence, passage navigation and a 112-bar synthetic scan. Recheck failure, cancellation and retry, including a blocked worker request. See [model limits](NINJA_PRODUCER_AUDIO_REVIEW.md). |
| Sound Vault and Shape | [Twenty-four new previews and 21 editable loop scores](VAULT_ORIGINALS.md) passed with no recording download. [Six presets](SHAPE_SYNTHS.md) passed live and offline signal checks. Two tracks using the same preset kept independent blend controls. Verify the 498-file inventory, source notices and network behavior again on the public origin. |

Compare the active asset manifest on OperatorOS and Replit. Retain predecessor assets. Update two existing browser tabs individually and verify a saved project survives. Verify the production cloud route stays unavailable and the editor sends no provider or account requests. Test real hardware latency, physical Safari and musical quality separately.

For rollback, keep both releases available, reopen compact downloads with the current reader, then verify a standard v2 copy using the [rollback procedure](PORTABLE_BACKUP.md). Export new timbres as WAV for older players. No database changes or hosted migration are involved.

## December 14, 2026 · Ninja Producer

The backup follow-up passed 295 Studio unit and storage cases, including the four split-media regressions and two portable size checks. Keep the v2 format and verify both v1 and v2 imports. The iOS simulator initially timed out launching MobileSafari before it navigated to Studio. The runner now allows up to 180 seconds for that launch. The application checks and their timeouts are unchanged. The following table describes the initial candidate.

Started on `codex/ninja-producer` from `c8c32e6`. Review the [guide and rollback](NINJA_PRODUCER.md), [measurement results](PERFORMANCE_BENCHMARKS.md), [model assessment](NINJA_PRODUCER_AUDIO_REVIEW.md) and [companion instructions](../scripts/producer/README.md). No external model, hosted storage, deployment changes or credentials are needed to reproduce the core workflows.

1. Use the pinned pnpm installation and staged instrument paths below. Run `pnpm install --frozen-lockfile`, `pnpm audit`, `pnpm audit --prod` and `pnpm verify:release`. The workspace has no separate lint script. The gate includes the select guard, production builds, unit and browser tests, budgets and simulated companion tests.
2. Check the two Producer production tests with the opt-in Firefox and WebKit runners. Verify no initial panel request, no provider traffic, a short A/B, an offline preset accept without opening another editor, undo, redo and 320-pixel phone layout. Run the separate ten-minute playback check.
3. Try each of the six instructions on suitable tracks and inspect the resulting clips, FX, sections, automation and tempo. Confirm reference protection, denied and stale edits, stopping and reverting, and portable project restoration. Check a real isolated recording, melody and drum estimates, splitting, shared local media and encoded backup size. Check one and multiple mix recommendations and a listening-only finding.
4. Keep the external adapters optional. Run `node --test scripts/producer/companion.test.mjs` without keys or real providers. Verify an unpaired client, repeated pairing link, revoked local availability, wrong response shape, unavailable provider and exhausted budget cannot dispatch unapproved edits or expose keys. Do not send private audio or start automatic downloads.

**Test coverage for the candidate**

| Area | Result |
| --- | --- |
| Installation, compilation and budgets | Frozen installation and production build passed. Both dependency audits reported zero advisories. Type checks, the Select guard and bundle limits passed. |
| Automated tests | 289 Studio unit and storage tests including 24 Producer cases, eight companion tests, nine API and loopback tests and 16 reporter tests passed. PostgreSQL isolation required a disposable cloud database. The Windows runner skipped its SIGINT-only reporter test. |
| Browser coverage | The complete release gate passed with 208 development Chromium cases and 19 production cases covering 12 in Chromium and seven in Firefox. Both standalone Linux WebKit Producer checks passed, including a narrow phone layout and offline acceptance. |
| Audio and transport | Studio loaded and enabled audio. Spacebar pause and resume, Stop, Panic and demo playback passed. The built ten-minute playback run completed 20 checks in 601 seconds, including mixer responsiveness and mode switches. A separate opt-in AudioWorklet metronome check passed on the isolated source copy. |
| Visuals and performance | Mixer and visualizer worked during playback. Hiding panels stopped measured draws. Performance Mode reduced scope and particle work. The built application reached the mixer, first audio and save sooner than development in this sample. |
| Persistence and export | Sample import, local save, reload, JSON with samples, portable import, WAV and MIDI passed. The unchanged autosave check recorded no extra project or media writes. |
| Lifecycle | Repeated pack changes, playback interruption, route exit, transport replacement, worker cancellation and recovery passed. This does not certify long-term device memory use. |

The initial development runs included timeouts on Dojo Sessions and track management while files were changing. The stable copy passed both. The WebKit regression reproduced the offline crash before the fix and passed afterward. The tests used temporary local servers. A physical iPhone, human audio assessment, actual provider inference and the optional hosted cloud suite were outside this run. Keep Dojo Cloud off. Follow the deployment and rollback instructions below.

## December 13, 2026 · On-demand recording release

The native iPhone runner centers each control in its scroll container and checks the hit target before the WebDriver click. It records which control received the initial tap and waits for the quick-start screen. In touch WebKit at 390 × 844 and 375 × 667 the blank starter had a layout rectangle but its center was outside the tappable region on first render. Both tap checks reached the quick-start, Basic playback, recording preview and insertion after scrolling. Keep this emulator evidence separate from native Safari and physical-device results.

1. Run the frozen pnpm install, both audits and `pnpm verify:release`. Include the opt-in local SFZ sets and run the ten-minute built playback check separately. Use a clean checkout for CI. The iOS check retries a single explicit simulator connection rejection before a session exists. A browser assertion, an ambiguous client timeout or a second rejection still fails.
2. Validate [the inventory](SAMPLE_LICENSES.md), compare every source and deployed WAV to its SHA-256, and check all 498 recorded previews and the 19 original recipes separately. Check the network on startup, opening the panel, browsing, download, repeat access and project insertion. Keep cloud controls and APIs off. Retain the old JS/CSS assets for existing tabs.
3. The OperatorOS replay covered startup, Enable Audio, Space, Stop, Panic, demo loading, live mixer collapse and reopening, scope visibility, import of a 997 Hz WAV, save and reload, autosave skipping three unchanged intervals, JSON export and WAV mixdown. Five recordings from five sources survived local and portable restore with matching hashes. The 13-second stereo 44.1 kHz PCM16 mix was non-silent on both channels. The 320px recording layout and production save, update and Vault workflows passed in Firefox and Linux WebKit. See [measurements and limits](PERFORMANCE_BENCHMARKS.md).
4. Keep the same origin. Roll back to Replit deployment `760a5d21-f150-4e5c-865a-f351064dd6b7` or rebuild `958f246` with prior assets retained. The previous editor can read the inserted clips as ordinary project audio. No storage clearing, migration or cloud change is needed. Future index changes should preserve access to older catalog versions for open tabs.

## December 12, 2026 · Reliability and audio content

- Run the frozen installation and `pnpm verify:release`. Use the optional paths in [Sample licenses](SAMPLE_LICENSES.md) for acoustic imports. Run both dependency audits and enable the ten-minute built playback check separately.
- Reproduce manual save through the header, shortcut, Basic and mobile. Include a failed save, a concurrent edit and reopening the same project ID. Verify a single committed write across three real timer intervals. Exercise stale preview cancellation, pending microphone replacement, undo and repeated track teardown.
- Confirm the desktop MOD control at 1480 × 940 with a tall piano inspector. On iOS the simulator harness waits for an enabled, visible onboarding control before a native click. A desktop or simulated pass cannot qualify physical iPhone audio.
- Preserve the account-free static deployment. Confirm the reviewed Git tree, compare production asset hashes, check the prior bundle is still served, download a new Vault loop and verify the cloud API remains absent. Roll back to the prior Replit release `cd957866-53fc-4cff-9929-4c12896eaabf` or rebuild `99f6636` at the same origin with retained assets. No data migration or browser storage clearing is needed.

Use this checklist for the static Studio artifact. Its project and sample data belong to the browser origin. Keep the origin and project compatibility intact across deploys.

## Sound Vault and cloud candidate

### Content and reconnect follow-up

Sound Vault edition 1.1 reproduced 19 emitted files in two builds. All nine previous payloads and previews kept their SHA-256 values. Five Chromium browser checks covered the Vault and confirmed that a 132 BPM source WAV downloads at its original tempo and inserts at the project tempo. The optional cloud browser check confirmed that disconnecting preserves the saved recording and that shared chat refreshes after reconnect.

Two online rebuilds of the pinned acoustic review matched all 41 staged files. The pack builder verified 24 clarinet regions and 12 contrabass regions. Run `pnpm --filter @workspace/studio test staged-acoustic.spec.ts` with `STUDIO_TEST_ACOUSTIC_STAGE` set to the staged directory. A Chromium run imported each SFZ via the existing dialog and measured both recorded velocity layers through Studio’s track meter. Independent listening and hosted distribution remain open. [Content intake](SAMPLE_LICENSES.md) · [Acoustic browser results](C:/Dev/_codex-verification/studio-cloud-vault-staging/acoustic-tests.log) · [Reconnect results](C:/Dev/_codex-verification/studio-cloud-vault-staging/cloud-reconnect.log)

On Windows, `pnpm verify:release` with Firefox enabled passed type checks, production builds, 250 Studio unit and storage tests, 10 API and post-merge tests, 16 reporter tests, the Select guard and bundle budgets. It passed 176 development Chromium cases and 11 built Chromium and Firefox cases. The browser suite skipped 10 scoped development cases and two built playback soaks. Both dependency audits reported zero advisories. All five focused browser cases passed, including the separately configured two-profile cloud workflow with disposable PostgreSQL. [Release log](C:/Dev/_codex-verification/studio-cloud-vault/release-final.log) · [Focused evidence](C:/Dev/_codex-verification/studio-cloud-vault/focused-final.log)

Build the catalog twice into separate directories with `pnpm --filter @workspace/studio run build:vault <directory>` and compare SHA-256 for the emitted files. The local build produced nine distinct catalog entries and 15 physical files including previews and the manifest. Verify the catalog at a phone and desktop width and exercise preview, insertion, download and saved preferences.

Apply the cloud migration to disposable PostgreSQL and run `pnpm --filter @workspace/api-server exec tsx --test scripts/cloud-isolation.test.ts` with `STUDIO_CLOUD_TEST_DATABASE_URL` set to a login granted `studio_cloud_api`. The release workflow defines a separate PostgreSQL job. The test proves project isolation, private media permissions, origin checks, integrity, concurrent disjoint edits, overlapping edit rejection, per-user undo and revocation.

For the two-profile browser test, run `pnpm --filter @workspace/api-server exec tsx scripts/cloud-browser-fixture.ts` with the same disposable DSN and loopback values for `STUDIO_CLOUD_FIXTURE_PORT` and `STUDIO_CLOUD_WEB_ORIGIN`. `STUDIO_CLOUD_WEB_ORIGIN` must match `http://127.0.0.1:<STUDIO_TEST_PORT>`. Point both `VITE_STUDIO_CLOUD_*_ORIGIN` settings at the fixture, use `sb_publishable_fixture_only` as the client public key and run `pnpm --filter @workspace/studio test cloud-workspace.spec.ts sound-vault.spec.ts` with `STUDIO_CLOUD_BROWSER_TEST=1`. The fixture checks the real API and database with reserved test identities. Keep it on loopback.

Before enabling cloud in production, complete email verification and account lifecycle checks with the configured provider. Test isolation and export permission against an authorized staging deployment. Rehearse database restoration, test ingress rate limits and confirm account-free Studio routes and local recovery. Physical iPhone Safari and independent listening remain open. [Staging configuration](STUDIO_ARCHITECTURE.md#cloud-staging-and-rollout)

## Dojo Sessions and Mix Chamber candidate

`pnpm verify:release` passed on Windows with Node 24.23.0 and pnpm 10.34.5. It covered production builds, type checks, 246 unit and storage cases, eight API and post-merge cases, 16 reporter cases, the Select guard, and bundle budgets. Chromium passed 172 source browser cases. Chromium and Firefox passed 11 built browser cases, including two-tab upgrades. Both dependency audits reported zero advisories. The separate opt-in AudioWorklet check passed. [Release gate](C:/Dev/_codex-verification/studio-dojo-sessions/release-final.log) · [AudioWorklet check](C:/Dev/_codex-verification/studio-dojo-sessions/worklet.log)

Focused tests round-tripped a Dojo project review with audio between isolated Chromium profiles, merged concurrent same-origin comments, and rejected modified snapshot bytes. The built Chromium package also opened in Firefox. Both browsers verified desktop modeless windows and measured group and auxiliary levels. [Focused run](C:/Dev/_codex-verification/studio-dojo-sessions/focused-final.log) · [Firefox mixer](C:/Dev/_codex-verification/studio-dojo-sessions/mixer-firefox.log) · [Built check](C:/Dev/_codex-verification/studio-dojo-sessions/static-ui.log)

Built playback passed 20 checks over 601 seconds before the final Dojo dialog sizing adjustment. The corrected dialog reached zero horizontal overflow at 320 px, and the release gate was rerun for the final candidate. [Playback soak](C:/Dev/_codex-verification/studio-dojo-sessions/playback-soak.log) · [320 px review](C:/Dev/_codex-verification/studio-dojo-sessions/phone-built-final.log)

Hosted invites, remote comments, co-editing, physical iPhone Safari, assistive technology, and physical audio interfaces remain open for acceptance.

## Studio workspace candidate

`pnpm verify:release` passed with Node 24.23.0 and pnpm 10.34.5 on Windows. The result includes workspace type checks and builds, 246 Studio unit and storage cases, eight API and post-merge cases, the Select guard, and bundle budgets. The reporter passed 16 cases with its Windows signal skip. Chromium passed 170 source browser cases, and Chromium and Firefox passed 11 built browser cases, including local two-tab upgrades. Both dependency audits reported zero advisories. [Release gate](C:/Dev/_codex-verification/studio-workspaces/release-final.log)

Seven additional built Chromium cases checked the workspaces, palette and focus handling. The built phone transport kept the full volume range reachable at both 320 px and 390 px. The separate AudioWorklet metronome check measured audible master output. [Workspace checks](C:/Dev/_codex-verification/studio-workspaces/static-workspaces-final.log) · [Phone checks](C:/Dev/_codex-verification/studio-workspaces/static-phone-final.log) · [AudioWorklet](C:/Dev/_codex-verification/studio-workspaces/worklet.log)

The built playback soak passed 20 responsiveness checks over 601 seconds. Playback advanced while switching Basic and Advanced and operating the mixer. A separate rebuild matched all 87 fingerprinted asset files by SHA-256. [Playback soak](C:/Dev/_codex-verification/studio-workspaces/playback-soak-final.log)

The candidate is local. Physical iPhone Safari, assistive technology, and microphone interface acceptance remain open. The collaboration milestone still requires authenticated shared project infrastructure.

## Candidate verification

- Check pre/post-fader routing, bus wet/dry timing and meter values with known signals. Reopen a v12 portable project with its recordings and new mixer controls. Decode representative WAV rate and depth combinations, and audition the original and processed vocal takes before making a sound-quality claim.

- Record the candidate SHA, base revision, Node/pnpm versions and browser. Run the workflow in `.github/workflows/release-verification.yml` against the reviewed candidate.
- Run `pnpm install --frozen-lockfile` and `pnpm verify:release`. The latter runs workspace type checks and builds, Studio unit tests, API security regressions and loopback health tests, reporter tests, the Select values guard, bundle budgets, source-browser workflows, and built static browser workflows. The workspace currently has no lint script.
- Run `pnpm test:post-merge` and `pnpm audit --json`. Review the affected package paths as well as browser bundle exposure. Check `pnpm audit --prod --json` for separately deployed runtime packages. Record advisory ownership and release disposition in [Security](SECURITY.md).
- Enable `STUDIO_PRODUCTION_TEST=1` and `STUDIO_LEARNING_SOAK=1` and run `pnpm --filter @workspace/studio run test:release` against a built artifact for the opt-in ten-minute production playback check. Run the scenario and hardware checks in [Performance benchmarks](PERFORMANCE_BENCHMARKS.md).
- Verify supported prior JSON and IndexedDB projects open with their media, playback, routing and editing intact. Save and re-open a disposable copy, then export project JSON and WAV and examine the files. Verify drafts after a reload. Use synthetic projects and fresh test profiles for destructive lifecycle checks.
- Verify `/`, `/studio`, `/changelog`, `/credits`, and `/press` directly and after reload. Missing assets and `/api/*` must return 404 from the static host. Test service-worker upgrade from the previous build and mixed-version tabs. Verify no console errors and no missing assets.
- The built gate runs `pwa-upgrade.spec.ts` with two worker generations on one disposable origin. Set `STUDIO_PREVIOUS_PUBLIC_DIR` to the archived public directory to test an actual preceding build. For archives whose parallel precache stalls in Chromium, `STUDIO_ALLOW_LEGACY_PRECACHE_BURST=1` lets the test browser install the unmodified archive. Leave that option off for the normal gate.
- Install the pinned Firefox test browser with `pnpm --filter @workspace/studio exec playwright install firefox` and set `STUDIO_TEST_FIREFOX=1` when running `pnpm verify:release` to include the built Firefox production workflow and two-tab upgrade. The production workflow verifies real-time master signal, WAV export, and project recovery.
- Install the pinned WebKit test browser and set `STUDIO_TEST_WEBKIT=1` for the built WebKit workflow and two-tab upgrade. Use an audio-capable Linux or macOS WebKit build. The Native Safari verification workflow separately runs Apple's SafariDriver on a hosted Mac and iPhone Simulator. Review each native job's capabilities and result file. [Playwright browser coverage](https://playwright.dev/docs/browsers#webkit) · [Apple WebDriver](https://developer.apple.com/documentation/safari-developer-tools/macos-enabling-webdriver)
- Verify the free workflow end to end with a fresh profile. Review new bundled assets for redistribution permission, provenance, hashes, and credits. Check [Sample licenses](SAMPLE_LICENSES.md).
- Run the supported browser/device matrix with an actual output and microphone path. Record OS, browser version, sample rate, output/input devices, and pass/fail evidence.

## Mixing and production candidate

The local Chromium 158 static test opened the Expert studio, analyzed Trap Starter and decoded a tagged 96 kHz stereo float WAV. The selected bar delivered 164,572 frames. The entry, application, exporter and analysis worker matched the release asset manifest. The exact entry is `/assets/index-C2udRsek.js`. The mastering target, mono sends, dry and processed stems, amp, tuner, and vocal takes also have local PCM and project-restore coverage. Musicians, real microphones and interfaces, iPhone Safari, and the production origin still need acceptance of this milestone. [Built smoke](C:/Dev/_codex-verification/studio-mixing-built-smoke/built-mix-smoke-final-41990.json) · [Firefox mixer and stems](C:/Dev/_codex-verification/studio-integrated-firefox/mixer-amp-final-results.json) · [Firefox mastering and vocal tools](C:/Dev/_codex-verification/studio-integrated-firefox/results.json)

Node 24.23.0 and frozen pnpm 10.34.5 passed workspace type checking and production builds, 242 Studio unit and storage tests, API and post-merge checks, reporter checks, the Select guard, bundle budgets, and 159 source-browser tests with nine configuration skips. The built gate initially found an outdated test selector after Basic export gained a second collapsed settings group. The corrected built test suite passed 11 Chromium and Firefox tests on the same artifact, including both static routes, project recovery and two-tab upgrades. Both opt-in soaks were skipped in that suite. A separate Chromium soak of the candidate ran for 601 seconds and passed 20 responsiveness checks with zero page errors. Both dependency audits returned zero known advisories. [Workspace and source gate](C:/Dev/_codex-verification/studio-mixing-verified-release.log) · [Built gate rerun](C:/Dev/_codex-verification/studio-mixing-built-verified.log) · [Playback soak](C:/Dev/_codex-verification/studio-mixing-playback-final.json)

## Trap Starter headroom and true-peak candidate

The full local `pnpm verify:release` gate passed on Node 24.23.0 with frozen pnpm 10.34.5. It passed 246 Studio unit and storage tests, API and post-merge checks, reporter and Select checks, bundle budgets, 160 source-browser tests and 11 built Chromium and Firefox tests. The built checks cover both static routes and two-tab upgrades. The source suite skipped nine configuration-dependent cases and the built suite skipped both opt-in soaks. A separate Chromium soak completed 20 responsiveness checks in 601 seconds with zero page errors. Both dependency audits reported zero advisories. [Full gate](C:/Dev/_codex-verification/studio-trap-headroom/release-gate.log) · [Playback soak](C:/Dev/_codex-verification/studio-trap-headroom/playback-soak.json)

The tested static entry `/assets/index-68RAMk0D.js` has SHA-256 `dc3eb7adfe8dee4e5c1f2b13a89d729c696cba71ca7cc822d5afd1f523a80062`. Chromium and Firefox decoded unnormalized Trap Starter WAVs below full scale at each supported export rate. The revised estimator passed 36 original EBU-style cases. Independent 64× reconstruction of the exact built 44.1 kHz export measured −2.0075 dBTP around the detected peaks, within 0.015 dB of Studio's estimate. Formal meter conformance, listening tests, physical iPhone Safari, hosted CI and publication remain open. [Measurement details](PERFORMANCE_BENCHMARKS.md#trap-starter-and-true-peak-validation)

## Deployment and rollback

1. Push only with authorization. Open a draft PR and attach evidence for the exact candidate. A verified change reaches production only through the reviewed integration and release process.
2. Publish `artifacts/studio/dist/public` using the Studio artifact's `build:deploy` command in `artifacts/studio/.replit-artifact/artifact.toml`. The `.replit` prebuild reports the package-manager version. The final Studio build emits `studio-release-assets.json` and verifies and copies the preceding release's fingerprinted scripts and styles. `studio-retained-release-assets.json` keeps that preceding release available during a same-build republication. Confirm both asset generations, their manifests, and the Studio routes on the deployed host.
3. Preserve the prior verified artifact and its commit. If rollout fails, restore the prior artifact at the same origin, then verify routes, service-worker update and project recovery using a disposable profile. Never clear users' site data to roll back a deployment.
4. Mixer project writes use v12 when the project contains new mixer controls. Retain a compatible build for these projects and keep a media-inclusive backup from before v12 changes. Rollback validation must cover a prior project, a v12 project, and backup restoration before any promotion that changes the compatible reader. Use [Post-merge database safety](POST_MERGE_DATABASE_SAFETY.md) for any separately authorized server database migration.

## Release compatibility follow-ups

The first PR #11 publication showed that Replit runs the root prebuild and then the artifact production build. Vite's second build cleared the 63 files already retained by the root prebuild. The final artifact command now packs the predecessor after Vite, and the recovery path rebuilds the exact pinned PR #10 source with the frozen lockfile. It verifies every generated JS and CSS file against the captured release manifest before making old assets available alongside PR #11. A same-build republication uses the retained manifest and serves the same prior generation.

The deploy build now retains one preceding generation of fingerprinted JavaScript and CSS. It verifies the serving entry and manifest, checks each byte count and SHA-256, and confirms the origin held the same release while staging the files. The first rollout uses the verified PR #10 manifest if the live manifest is absent. The deployment rehearsal matched all 71 production assets and copied the 63 missing from the successor. The same packing step passed on Node 20.20.2, and the browser rehearsal opened a previously uncached Settings panel after the worker changed. Live acceptance must repeat the cold-panel check after publication. [Deployment rehearsal](C:/Dev/_codex-verification/studio-release-followups/deployment-rehearsal.log) · [Node 20 retention check](C:/Dev/_codex-verification/studio-release-followups/node20-retention-result.json) · [Cold-panel browser result](C:/Dev/_codex-verification/studio-release-followups/cold-panel-browser-result.json)

WebKit can report the new controller before activation completes. Studio waits for the replacement worker's `activated` state before saving and reloading the accepting tab. Linux WebKit 26.4 passed the production audio and project workflow and the two-tab update against the staged deploy artifact, including with an exact PR #10 predecessor. The legacy first tab could still report `activating` after loading the candidate document. Both tabs updated independently, and the second tab saw the worker reach `activated`. Native Safari on macOS and iOS remains an acceptance item. [WebKit candidate results](C:/Dev/_codex-verification/studio-webkit-acceptance/linux-webkit-deploy-candidate.json) · [Exact predecessor run](C:/Dev/_codex-verification/studio-webkit-acceptance/linux-webkit-deploy-exact.json)

The release workflow pins checkout, pnpm setup, Node setup, and artifact upload to Node 24 commits. Local actionlint and verification of the upstream runtime declarations passed. Confirm the hosted runner annotations on the next authorized CI run.

The final Windows gate passed on Node 24.23.0 and frozen pnpm 10.34.5 with 218 Studio unit tests, 147 source-browser tests, and nine built Chromium and Firefox tests. The separate Linux WebKit checks used the staged deployment artifact with the same current asset manifest. The optional ten-minute soaks were skipped and both dependency audits returned zero advisories. [Full release gate](C:/Dev/_codex-verification/studio-release-followups/release-gate-final.log)

## PR #8 production release

PR #8 merged on December 10, 2026 as `30da7bc9cb571a4ce0bd1ab99756f61073e51442`. Its tree `8f895893d6facfedfbe49fd9c798e62edeebfd7c` matches the reviewed candidate `8c2811d4291d3be78965935febc11d7dfce97b3c`. The `main` release gate passed 147 source-browser cases and six built cases. The separate Windows run on the reviewed tree includes the ten-minute soak. [PR #8](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/pull/8) · [Post-merge release gate](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/actions/runs/48611588917)

The first Replit activation served the old workspace tree at `/` and returned a 404 at `/studio`. The workspace was synchronized with GitHub while preserving its local publication checkpoint. Replit republished the existing static deployment `378ee724-66da-4424-96ca-981f2cf52b47` as build `a5341863-ca45-47d3-87c1-75db5aab3c05`. Its publication commit `c97af342ebeb3056a074c06af7e0d9737e210dbe` contains `30da7bc` and has the same tested tree. The primary domain is `shotgunninjas.studio`. [Production Studio](https://shotgunninjas.studio/studio)

Independent HTTPS and Chrome 158 smoke checks passed on `/` and `/studio`, including direct navigation, reload, Launch Studio, editable Basic workspace, and 390 px viewport layout. The entry, Studio, landing, mixer and CSS bytes matched the tested artifact. The HTML comparison normalized line endings and the single analytics tag injected by Replit. Missing assets, unknown paths and `/api/healthz` returned HTTP 404. A separate fresh-profile test enabled service workers on both production routes, verified control by the active root-scope worker and the exact cached entry hash, and reloaded both paths through that worker. The worker file comparison normalized its generated cache version. The browser checks intercepted provider telemetry. [Public route report](C:/Dev/_codex-verification/studio-public-pr8/public-release-result.json) · [Service-worker report](C:/Dev/_codex-verification/studio-public-pr8/public-service-worker.json)

The original two-tab run stopped at the predecessor's shell installation. The follow-up reproduced the stall and isolated the subsequent second-tab reload defect. [Original two-tab result](C:/Dev/_codex-verification/studio-public-pr8/two-tab-upgrade.json)

## Service worker upgrade production release

PR #9 passed hosted release verification at `e524483`. GitHub merge `052041cb5e2f960eb4d2ec11fccc6c2787c2f90a` has the same tree, `6c2cc7759fce69536550bb93796dc629afcdaed4`, and passed the post-merge gate. Replit published that tree on December 10, 2026 as static build `71480d48-c2de-4467-bc4c-f774123b1882` on the existing deployment `378ee724-66da-4424-96ca-981f2cf52b47`. Replit's tagged publication commit `e03c44716be2d118f3cddb2cfbc5a054ff32de27` has the same tree and is a direct descendant of the GitHub merge. [PR #9](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/pull/9) · [Hosted PR gate](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/actions/runs/48637976960) · [Hosted main gate](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/actions/runs/48639536102)

Two production `/studio` tabs opened before publication were controlled by worker `vmxhvdn2r`. Both updated to `vmxi0cmvg` after their individual clicks and reopened the saved test project. The second tab retained its document until its own click. Fresh `/` and `/studio` loads, worker-controlled reloads, and desktop and phone-viewport checks passed in Chrome 158. The served JavaScript and CSS matched the tested artifact. The opt-in playback soak also passed on the local built candidate. [Live upgrade report](C:/Dev/_codex-verification/studio-sw-upgrade/production/production-result.json) · [Production smoke report](C:/Dev/_codex-verification/studio-sw-upgrade/production/public-release-smoke.json) · [Playback soak](C:/Dev/_codex-verification/studio-sw-upgrade/production/optional-soak.log)

Firefox 150.0.2 returned HTTP 200 on both routes and installed the worker. Studio itself stopped at `param must be an AudioParam` before and after release, so the Firefox two-tab check remains blocked. Safari upgrade verification is open. [Firefox baseline](C:/Dev/_codex-verification/studio-sw-upgrade/production/firefox/baseline-fresh-firefox.json) · [Firefox release probe](C:/Dev/_codex-verification/studio-sw-upgrade/production/firefox/candidate-fresh-firefox.json)

## Service worker upgrade candidate

The older worker started every shell fetch and waited for all response headers before writing any response body to Cache Storage. Chromium's installing-worker request throttle could stall that sequence. The candidate drains each response before starting its next fetch. When a sibling tab activates the candidate, the update stays available in each open Studio tab. An explicit legacy reload click reaches only its sender, and an updated Studio tab waits for its local project save before navigation. [Chromium throttle source](https://chromium.googlesource.com/chromium/src.git/+/4b03216ef54dc9fd3a10ab79604636db08df9ffa/third_party/blink/common/features.cc)

Chrome 158 reproduced PR #8's second-tab failure with zero navigation requests after Tab B accepted. The follow-up candidate passed from both archived builds (`6b51fc5` and `8c2811d`). Each Studio tab switched to the candidate's exact entry bytes after its own confirmation and reopened the saved project. A landing tab opened the preceding Studio during the mixed-version session and loaded its cached App chunk before accepting the update. The archive runs used the test-only Chromium throttle override to install unmodified historical worker files. The normal built gate keeps the default browser settings and tests saving a last-minute edit with autosave disabled. [Negative control](C:/Dev/_codex-verification/studio-sw-upgrade/negative-control.json) · [6b51fc5 run](C:/Dev/_codex-verification/studio-sw-upgrade/historical-6b51fc5.json) · [8c2811d run](C:/Dev/_codex-verification/studio-sw-upgrade/historical-8c2811d.json)

The Windows release gate passed on Node 24.23.0, a frozen pnpm 10.34.5 install and sandboxed Chrome 158. It passed 213 Studio unit tests, 147 source-browser tests and seven built-browser tests, with eight source skips and the opt-in playback soak skipped. API and post-merge tests, reporter checks, and bundle budgets also passed. Both dependency audits found zero advisories. The tested entry `/assets/index-efwLKgw7.js` has SHA-256 `2b499fe2e9070e34fe42ed230aa9948307aec57adb953c60a6c4203ba2916b09`. [Release gate log](C:/Dev/_codex-verification/studio-sw-upgrade/release-gate.log)

The worker retains already-cached fingerprinted scripts and styles from one preceding build. A panel that the preceding worker never cached still needs the host to serve that old chunk. The historical app's update button relies on its original save workflow. Finish recording and use Studio's Save command before accepting the update in those versions.

## Firefox audio startup production release

PR #10 passed hosted release verification at `d8b11b6`. GitHub merge `5a70d04ff9edda9e0c549c9a08439c92e25eedde` passed the post-merge gate. The merge and both Replit publications used tree `d6a566cbf1c4fd90209d640720a582a97608d4db`. Replit build `6b45b49f-a02b-4f65-806b-b6d863c612d5` restored Firefox startup. Build `70724c0e-1126-4405-bd29-75e4d8db6729` republished the tested tree on the same deployment to exercise the update. The final Replit publication commit `df92f81daa4b648c02afed97b13200b016a453fc` contains the GitHub merge. [PR #10](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/pull/10) · [Hosted PR gate](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/actions/runs/48649790909) · [Hosted main gate](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/actions/runs/48651477867)

Stock Firefox 150.0.2 recovered a tab opened on the previous release with an ordinary reload. Fresh `/` and `/studio` loads returned HTTP 200. Live playback reached −19.57 dBFS at the master. Two working Firefox tabs then updated from `vmxi2l0l8` to `vmxi2nyug` after individual confirmation. Tab B retained its original document until its own click and reopened its last-minute project edit. Both releases served the tested entry bytes, and the opt-in local Firefox playback soak ran for ten minutes and passed. [Live Firefox upgrade](C:/Dev/_codex-verification/studio-firefox-audioparam/production/firefox-production-result.json) · [Live artifact comparison](C:/Dev/_codex-verification/studio-firefox-audioparam/production/live-artifact-comparison.json) · [Local Firefox playback soak](C:/Dev/_codex-verification/studio-firefox-audioparam/production/firefox-soak.log)

## Firefox audio startup candidate

Firefox 150.0.2 lacks the native listener AudioParams and cancel/hold support Tone needs. Studio selects Tone's compatibility context and keeps the wrapped master active for native sources. The Firefox production workflow opened Studio, unlocked audio, measured master signal, exported nonzero WAV PCM, and reopened a project backup.

An isolated source-browser probe confirmed Firefox native drum routing through a group and an aux, silence with the group muted, and a real metronome AudioWorklet signal with the opt-in profile enabled. [Routing and AudioWorklet measurements](C:/Dev/_codex-verification/studio-firefox-audioparam/real-audio/isolated-routing-worklet.json)

Two Firefox tabs updated after individual confirmation on a disposable local origin. The built gate verifies this across two worker generations. A separate run switched between two distinct local app builds and also exercised a stale landing tab. The live PR #9 build crashed before showing the update prompt, so the distinct-build test used an unpublished predecessor that could open Studio. [Firefox production workflow](C:/Dev/_codex-verification/studio-firefox-audio/firefox-final-release.json) · [Distinct-build upgrade](C:/Dev/_codex-verification/studio-firefox-audio/firefox-exact-release.json) · [Live drum signal](C:/Dev/_codex-verification/studio-firefox-audio/firefox-live-drum.json)

The Windows release gate passed on Node 24.23.0, a frozen pnpm 10.34.5 install and `STUDIO_TEST_FIREFOX=1`. It passed 213 Studio unit tests, 147 source-browser tests, and nine built Chromium and Firefox tests. Two optional built playback soaks were skipped. Studio startup JavaScript was 372.94 kB compressed, and both dependency audits found zero advisories. The candidate remains local ahead of production validation. [Full release gate](C:/Dev/_codex-verification/studio-firefox-audioparam/release-gate.log)

## Mixer reliability candidate verification

Candidate `8c2811d` passed filter cutoff, compressor threshold and ratio, and zero-base aux send automation in live playback and WAV. The browser fixtures measured continuity during route and insert edits, compensation at nested summing points and the master, and sample-for-sample ranged WAV and stem agreement with full renders, including a held note. The v11 portable format preserved the targeted lanes and original media. The compatibility test wrote a v10 copy after clearing the new lanes. [Signal measurements](PERFORMANCE_BENCHMARKS.md#mixer-transitions-delay-and-range-state) · [Project rollback](IMPLEMENTATION_ROADMAP.md#reversible-rollout)

The Windows `pnpm verify:release` run exited 0 on a frozen pnpm 10.34.5 install with Node 24.23.0 and sandboxed Chrome 158. It passed 207 Studio unit cases, eight API and post-merge cases, the Select values guard, 147 source-browser cases with seven configured skips, and all seven built cases. The reporter passed 16 cases with its Windows POSIX-signal skip. The built playback soak took 602,499 ms. Startup JavaScript was 379.51 kB compressed and shared CSS was 159.72 kB raw. The opt-in AudioWorklet test passed separately and both dependency audits returned zero advisories.

GitHub Actions verified the same commit on draft PR #8. The hosted workflow passed 147 source-browser cases and six built cases. The hosted workflow left the ten-minute soak disabled and the local build ran it. [Draft PR](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/pull/8) · [GitHub Actions](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/actions/runs/48605535871)

A process-isolated WASAPI capture measured the Studio 440 Hz fixture at 0.02303 full-scale magnitude, with tone correlation above 0.99999. A Chrome session was active on the Realtek speakers/headphones endpoint. The probe kept aggregate measurements and captured no microphone input. Acoustic listening, microphone and MIDI hardware acceptance, and physical mobile verification remain open. [Microsoft process loopback sample](https://github.com/microsoft/Windows-classic-samples/tree/main/Samples/ApplicationLoopback)

Warm-up remains bounded by the export budget and a 30-second limit for earlier voice onsets. Compensation covers custom bus compressors. During candidate verification, the public domain still returned Replit's inactive-app response with HTTP 404 at `/` and `/studio`. The production release above records the later recovery. [Studio domain](https://shotgunninjas.studio/)

## Advanced mixer candidate verification

Candidate `abfbd78` passed insert ordering and bypass, bus solo, bus-to-aux chains, volume and pan automation, project recovery and portable v10 roundtrips. Tests measured live, WAV and decoded MP3 levels, verified solo exclusion and isolated stems, and checked automation on loop, pause, resume, seek and ranged export. Six repeated transport runs with a deliberately late endpoint and six deterministic native and fallback cancellation checks passed. [Signal measurements](PERFORMANCE_BENCHMARKS.md#bus-inserts-solo-and-automation) · [Project rollback](IMPLEMENTATION_ROADMAP.md#reversible-rollout)

`pnpm verify:release` exited 0 with Node 24.23.0, frozen pnpm 10.34.5, sandboxed Chrome 158 and `STUDIO_LEARNING_SOAK=1`. Workspace type checks and production builds, 200 Studio unit cases, eight API and post-merge cases, the Select values guard, and bundle budgets passed. The reporter passed 16 cases with its Windows POSIX-signal skip. The source browser phase passed 142 cases with seven configured skips. All seven built cases passed on their first attempts, including the playback soak at 602,547 ms. The separately enabled AudioWorklet metronome check passed. Both dependency audits returned zero advisories.

The first candidate exceeded the 380 kB compressed startup JavaScript budget at 383.43 kB. Deferring the mixer and its advanced settings brought the final build to 376.00 kB, with shared CSS at 159.72 kB. The second candidate intermittently reapplied the previous loop's fader endpoint. The final scheduler replaces future events at the actual transport boundary and preserves the preceding ramp.

At verification, `origin/main` remained at `6b51fc5`. The recorded GitHub workflow passed on that revision, which predates the loop correction. The corrected revision was verified locally. Hosted and physical-device acceptance, click-free edits, compressor delay compensation, pre-range insert state and automation of insert or send parameters remain open. [Earlier GitHub workflow](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/actions/runs/48567519185)

## Mixer group and auxiliary candidate verification

Candidate `51f24b5` passed desktop and phone mixer workflows, routed project save and recovery, and playback and WAV signal tests for nested groups, independent auxiliary sends, mute and solo, and isolated track and bus stems. The browser fixtures cover recorded audio and native drums. The live probe measures the master input and the WAV includes master processing. [Measured signal ratios](PERFORMANCE_BENCHMARKS.md#custom-mixer-signal-checks)

`pnpm verify:release` exited 0 with Node 24.23.0, frozen pnpm 10.34.5, sandboxed Chrome 158 and `STUDIO_LEARNING_SOAK=1`. Workspace type checks and production builds, 189 Studio unit cases, eight API and post-merge cases, the Select values guard, and bundle budgets passed. Shared CSS measured 159.72 kB against the 160 kB budget. The reporter passed 16 cases with its Windows POSIX-signal skip. The source browser phase passed 137 cases with seven configured skips. All seven built cases passed on their first attempts, including the playback soak at 602,434 ms. The separately enabled AudioWorklet metronome check passed.

Workspace and production audits both exited 0 with zero advisories. At this candidate, physical device acceptance, hosted verification, click-free destination changes during playback, bus inserts, bus solo, bus automation and sends from buses remained open. [Routing behavior](AUDIO_ENGINE.md#custom-mixer-routing) · [Project rollback](IMPLEMENTATION_ROADMAP.md#reversible-rollout)

## Multitrack workflow candidate verification

Candidate `3cf2b7f` passed the focused track and reference/stem workflow, zoomed audio split with live and WAV source checks, MediaRecorder capture-stream metering, desktop and phone MIDI editing, 128-step pattern export, and Roman-numeral chord insertion. The new workflow remains account-free and uses the existing IndexedDB schema. [Feature coverage](FEATURE_MATRIX.md#professional-multitrack-workflow-milestone)

`pnpm verify:release` exited 0 with Node 24.23.0, frozen pnpm 10.34.5, sandboxed Chrome 158 and `STUDIO_LEARNING_SOAK=1`. Workspace type checks and production builds, 180 Studio unit cases, eight API and post-merge cases, the Select values guard, and bundle budgets passed. The reporter passed 16 cases with its Windows POSIX-signal skip. The source browser phase passed 133 cases with seven configured skips. All seven built cases passed on their first attempts, including the playback soak at 602,459 ms. The separate AudioWorklet metronome check also passed.

Workspace and production dependency audits both exited 0 with zero advisories. Physical microphone, controller and mobile device acceptance, hosted verification and the unimplemented workflows in the feature matrix remain open.

## Renderer memory and mobile-emulation candidate verification

Candidate `efbce94` measured the Windows working set of the renderer process attributable to the benchmark page. Dense mobile-emulation export fell from 18.806 s to 4.724 s. Median sampled working-set peak was 217.11 MiB on desktop and 220.73 MiB in mobile emulation, within roughly 1 MiB of the respective baselines. Benchmarked WAV bytes matched across revisions and profiles. Focused Chromium tests verified ordering and cancellation with browser tasks and with forced timer fallback. [Measurements](PERFORMANCE_BENCHMARKS.md#renderer-memory-and-mobile-emulation)

`pnpm verify:release` exited 0 with Node 24.23.0, frozen pnpm 10.34.5, sandboxed Chrome 158 and `STUDIO_LEARNING_SOAK=1`. The production builds, type checks, 166 Studio unit cases, eight API and post-merge cases, Select values and bundle budgets passed. The reporter passed 16 cases with its Windows POSIX-signal skip. The source browser phase passed 125 cases with seven configured skips. All seven built cases passed on their first attempts, including the playback soak at 602,396 ms. The separately enabled AudioWorklet metronome check passed.

Both dependency audits returned zero advisories. Native mobile devices, whole-editor working-set peaks, hosted verification and physical listening remain open.

## Dense-history range-export candidate verification

Candidate `2e0ac3a` used Node 24.23.0, a frozen pnpm 10.34.5 install, and sandboxed Chrome 158 on Windows. The dense fixture's median longest sort call fell from 703.6 ms to 0.7 ms and observed peak JS heap fell from 143.35 MiB to 42.54 MiB. Both benchmark workloads produced byte-identical WAVs across revisions. The dense browser regression checked event order and interrupted history replay before offline rendering. [Benchmark and protocol](PERFORMANCE_BENCHMARKS.md#dense-history-range-exports)

`pnpm verify:release` exited 0 with `STUDIO_LEARNING_SOAK=1`. Workspace type checks and production builds, 166 Studio unit cases, eight API and post-merge cases, the Select values guard, and bundle budgets passed. The reporter passed 16 cases with its Windows POSIX-signal skip. The source browser phase passed 124 cases with seven configured skips. All seven built cases passed on their first attempts, including the playback soak at 603,145 ms. The separately enabled AudioWorklet metronome check also passed.

`pnpm audit --json` and `pnpm audit --prod --json` both exited 0 with zero advisories. The later renderer benchmark adds native process measurements and mobile emulation. Physical mobile hardware, hosted verification and physical-device listening remain open.

## Range-export round-robin candidate verification

Candidate `c22c92c` used Node 24.23.0, a frozen pnpm 10.34.5 install, and sandboxed Chrome 158 on Windows. The custom and loop WAVs matched the full render's six tested attack and release layers. Both focused regressions verified that earlier notes advance the sequence without scheduling earlier audio sources. [Measured results](PERFORMANCE_BENCHMARKS.md#range-export-round-robin-state)

`pnpm verify:release` exited 0 with `STUDIO_LEARNING_SOAK=1`. Workspace type checks and production builds, 166 Studio unit cases, eight API and post-merge cases, the Select values guard, and bundle budgets passed. The reporter passed 16 cases with its Windows POSIX-signal skip. The source browser phase passed 123 cases with seven configured skips. All seven built cases passed on their first attempts, including the playback soak at 603,307 ms. The separately enabled AudioWorklet metronome check also passed.

`pnpm audit --json` and `pnpm audit --prod --json` both exited 0 with zero advisories. Peak memory and sort latency for dense mapped history, hosted verification, and physical-device listening remain open.

## Mapped retrigger parity candidate verification

Candidate `0f294cc` used a frozen pnpm 10.34.5 install with Node 24.23.0 and sandboxed Chrome 158 on Windows. Workspace and production audits both exited 0 with zero advisories.

The baseline browser fixture reproduced the wrong articulation and a surviving choked note. On the candidate, five isolated Chromium repeats passed the live and WAV PCM checks. Transport coverage also verifies Pause, seek, Stop, and a mapped release across a loop wrap. [Measured results](PERFORMANCE_BENCHMARKS.md)

`pnpm verify:release` exited 0 with `STUDIO_LEARNING_SOAK=1`. Workspace type checks and production builds, 166 Studio unit cases, eight API and post-merge cases, Select values, and bundle budgets passed. The reporter passed 16 cases with its Windows POSIX-signal skip. The source browser phase passed 121 cases with seven configured skips. All seven built browser cases passed on their first attempts, including the ten-minute playback case at 602,630 ms. The separately enabled AudioWorklet metronome check also passed.

During the superseded run, one native drum automation meter assertion passed on retry. It passed on the first attempt on the final candidate. [Audio engine](AUDIO_ENGINE.md)

## Next-generation audio candidate verification

Candidate `fbb09cb` uses the unchanged frozen pnpm 10.34.5 lockfile. Windows verification uses Node 24.23.0 and sandboxed Chrome 158. Both registry audits exited 0 with zero advisories. The separate opt-in AudioWorklet metronome test passed on the same candidate. All 12 factory WAV staging tests passed on Windows and Linux x64 with Node 24.

Focused browser checks verified sub-tick event ordering, mapped releases across loop boundaries, capture handoff after AudioContext resume, SF2/SFZ output and unsupported-file errors, local user synth presets, WAV export, and IndexedDB ownership through save, duplicate, relink and deletion. The first candidate exposed a browser-only constructor in the isolated storage test. The revised test uses ordinary Blob fixtures and passes both the standard and isolated VM runners.

`pnpm verify:release` exited 0 with `STUDIO_LEARNING_SOAK=1`. Type checks, production builds, 166 Studio unit cases, eight API and post-merge cases, Select values and bundle budgets passed. The reporter passed 16 cases with its Windows POSIX-signal skip. The source browser suite passed 118 cases with seven configured skips. All seven built cases passed on their first attempts, including the ten-minute playback case at 602,739 ms.

A separate built-static Chrome smoke imported an original SF2 fixture through the hashed parser worker and an SFZ fixture through the folder picker. Both reached the ready state with zero page exceptions. Hosted CI, deployed-origin checks, listening evaluation and the physical device matrix remain separate release work.

## Moderate and low workspace dependency verification

Candidate `f7a0c82` used a frozen pnpm 10.34.5 install with Node 24.23.0 and sandboxed Chrome 158 on Windows. Two consecutive OpenAPI generation runs produced identical hashes. React Query v5 hook and Zod schema checks preserved the existing health contract. The emitted API returned HTTP 200 with JSON logging in production and worker-formatted logging in development. Drizzle's TypeScript configuration loaded offline and reached its missing database URL guard.

An isolated Linux x64 Node 24 check on the same commit passed frozen installation, code generation, TypeScript library checks, and the API build. Generated contracts agreed after normalizing line endings. The installed Orval parser loaded the native Oxc binding, and esbuild 0.28.1 ran its Linux binary.

| Audit | Baseline `541994e` | Candidate |
| --- | --- | --- |
| `pnpm audit --json` | 4 moderate and 2 low advisories | 0 advisories, exit 0 |
| `pnpm audit --prod --json` | 0 advisories | 0 advisories, exit 0 |

`pnpm verify:release` exited 0 with `STUDIO_LEARNING_SOAK=1`. All workspace type checks and production builds, 135 Studio unit cases, eight API and post-merge cases, the Select values guard, and bundle budgets passed. The reporter suite passed 16 cases with one Windows skip for POSIX signal handling. The source browser suite passed 104 cases with seven configured skips, six built-only cases and the opt-in AudioWorklet case. All seven built browser cases passed on their first attempt, including the ten-minute playback test at 602,369 ms.

Hosted CI, deployed-origin checks and physical audio-device acceptance remain separate. See [Security](SECURITY.md) for package versions and advisory links.

## Critical and high workspace dependency verification

Candidate `f1ba75a` used a frozen pnpm 10.34.5 install with Node 24.23.0 and sandboxed Chrome on Windows. Both OpenAPI generation runs produced identical output. The generated health schema, client requests and React Query result passed contract probes. Recharts rendered a populated chart with the patched Lodash release, and the resolved cross-spawn module passed normal Windows executable and command-shim launches from both workspace dependency paths.

| Audit | Baseline `32bf031` | Candidate |
| --- | --- | --- |
| `pnpm audit --json` | 77 advisories, including 12 critical and 36 high | 6 advisories, with 4 moderate and 2 low, exit 1 |
| `pnpm audit --prod --json` | 0 advisories | 0 advisories, exit 0 |

`pnpm verify:release` exited 0 with `STUDIO_LEARNING_SOAK=1`. Workspace builds and type checks, unit tests, API parser and health regressions, reporter checks, Select values and bundle budgets passed. The source browser phase passed 104 cases with seven configured skips. All seven built browser cases passed on their first attempts, including the ten-minute playback test.

## Production dependency verification

Candidate `138e6ca` updated the production dependency graph on a fresh pnpm 10.34.5 frozen install. Installed resolution confirmed body-parser 2.4.0, qs 6.16.1 through Express and body-parser, and Zod 4.6.6 through the API schema, database workspace and Drizzle peer. OpenAPI code generation reproduced the checked-in contracts, and an in-memory Drizzle schema check passed.

| Audit | Before | After |
| --- | --- | --- |
| `pnpm audit --prod --json` | 3 advisories | 0 advisories, exit 0 |
| `pnpm audit --json` | 80 advisories | 77 advisories, exit 1 |

`pnpm verify:release` exited 0 on Windows with Node 24.23.0, sandboxed Chrome and `STUDIO_LEARNING_SOAK=1`. Workspace build and type checks, 135 Studio unit cases, eight API and post-merge cases, Select values and bundle budgets passed. The reporter suite passed 16 cases with one POSIX signal skip. The source browser phase passed 104 cases with seven configured skips. All seven built browser cases passed, including the ten-minute playback test. The remaining workspace advisories and package paths are in [Security](SECURITY.md).

## Studio route teardown verification

Candidate `10a42dd` ran `pnpm verify:release` from a frozen pnpm 10.34.5 install on Windows with Node 24.23.0 and sandboxed Chrome. The run enabled `STUDIO_LEARNING_SOAK=1` for the built playback test. Workspace builds and type checks, 135 Studio unit cases, six API and post-merge cases, Select values and bundle budgets passed. The reporter suite had 16 passes and one POSIX signal skip on Windows.

The source browser phase finished with 104 passes, seven configured skips and zero failures. It passed all five new route and capture cases. Six of the source-phase skips are built-only checks and the seventh is the opt-in AudioWorklet case. The baseline `c2787f0` reproduced the leaked schedule, late unlock and active count-in in isolated Chromium regressions.

All seven built browser checks passed on their first attempts, including the ten-minute playback test, demo startup, mobile layout, static routes and a complete save, export, reload and re-import workflow. The full release command exited zero.

At that revision the dependency audit reported 80 workspace advisories and three in the production-only scan. The production dependency verification above records the follow-up.

## Reliability foundation acceptance record

The December 8 run used fresh synthetic projects and headless Chrome on Windows. Automated browser checks and the scripted UI smoke exercise the real application workflows. Physical device and production-host checks require separate acceptance.

- A clean locked pnpm 10.34.5 install, the Node 24.23.0 workspace type checks and production builds, Studio unit tests, API loopback and dependency regressions, post-merge tests, bundle budgets, and the Select values guard passed. Reporter tests passed 16 cases with the POSIX signal case skipped on Windows. No lint script is configured.
- The first combined dev browser run lost its Vite server. The supervised rerun finished with 96 passing, 7 skipped and 3 failing. The automation locator was corrected, and the dense-demo heartbeat and sidebar reset passed independent warmed reruns. The final focused recorder, export, persistence, and automation suite passed all 14 tests. The later route-teardown run above passed the full gate.
- Workspace advisory checks were nonzero in the baseline and candidate. Review the affected paths and planned remediation in [Security](SECURITY.md).

| Check | Evidence |
| --- | --- |
| Load with no console errors, Enable Audio, Space Play/Pause | Desktop UI smoke opened Studio and enabled audio, drove Play/Pause/Resume through Space with focus on the workspace, and recorded zero console errors. |
| Stop releases audio, Panic stops all audio | Focused Chrome recorder and audio continuity cases exercised real graph stop state, delayed vocal finalization, pending unlock cancellation, and Panic ownership. |
| Playback for ten minutes | The built baseline and candidate each passed the opt-in ten-minute playback test while switching Studio versions and operating the mixer. The candidate passed the soak in the first static run, which also surfaced the separate Windows backup test fixture issue. |
| Mixer and visualizer during playback, hidden panels, Performance Mode | Mixer and Audio Diagnostics opened during playback in desktop smoke. Closing Audio Diagnostics released its visual ticker subscription. Basic mode stopped oscilloscope drawing. Settings reduced the ticker cap and removed the animated backdrop. |
| Normal sample import and unchanged autosave | A 0.5-second synthetic WAV dropped on the timeline, decoded, was assigned to the kick pad, and reloaded from IndexedDB at its original byte count. At the next 15-second idle autosave tick, the skip counter increased and no project or blob write was observed. Neither probe logged browser errors. |
| Demo, project save/load, JSON and WAV export | Six built-artifact checks passed using the corrected browser fixture. Built Basic saved and reopened a five-track project, verified downloaded JSON and non-silent PCM16 WAV, re-imported the same downloaded JSON bytes and verified the restored musical content. The checks also exercised demo startup, preset selection, routes, 404 behavior and mobile viewport. Windows host-path uploads had failed in both baseline and candidate runs. |
| Repeated kit/instrument switching and project replacement | Existing bounded graph, replacement, and kit-switch tests cover parts of this. Sustained native-memory trend and scheduler event counts across repeated route exits and project replacements still require a profile. The dev smoke reproduced master transport advancing on the landing page after Back to home, with one tracked event remaining. The synthetic recording stream was released. |
| Built versus development | Both ran the Studio in Chrome. The bundle guard passed on baseline and candidate. A comparable dev-versus-production latency or CPU profile was outside this run. |
