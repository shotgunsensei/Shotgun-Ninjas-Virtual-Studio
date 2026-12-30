# Studio 4.6 · release evidence

From rc.23 the owner has deferred iOS support. Retain the [native evidence](SAFARI_TOUCH.md) for any future iOS release. Desktop Safari remains a separate requirement. No simulator or physical iPhone acceptance is claimed.

These are release candidates. A successful desktop run does not qualify a phone, an audio interface or a listening session. Each linked publication report records the exact GitHub merge, matching tree, hosting revision, build date, entry, active and retained digests and check time. Later candidates replace the live build identifier.

| Candidate | GitHub | Production | Browser checks |
|---|---|---|---|
| rc.9 | [PR 34](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/pull/34) | [Verified files](evidence/rc9/publication.json) | [Five profiles](evidence/rc9/public-browser.json) |
| rc.10 | [PR 35](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/pull/35) | [Verified files](evidence/rc10/publication.json) | [Five profiles](evidence/rc10/public-browser.json) |
| rc.11 | [PR 36](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/pull/36) | [Verified files](evidence/rc11/publication.json) | [Five profiles](evidence/rc11/public-browser.json) |
| rc.12 | [PR 37](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/pull/37) | [Verified files](evidence/rc12/publication.json) | [Five profiles](evidence/rc12/public-browser.json) |
| rc.13 | [PR 38](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/pull/38) | [Verified files](evidence/rc13/publication.json) | [Five profiles](evidence/rc13/public-browser.json) |
| rc.14 | [PR 39](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/pull/39) | [Verified files](evidence/rc14/publication.json) | [Five profiles](evidence/rc14/public-browser.json) |
| rc.15 | [PR 40](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/pull/40) | [Verified files](evidence/rc15/publication.json) | [Five profiles](evidence/rc15/public-browser.json) |
| rc.16 | [PR 41](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/pull/41) | [Verified files](evidence/rc16/publication.json) | [Five profiles](evidence/rc16/public-browser.json) |
| rc.23 | [PR 49](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/pull/49) | [Verified files](evidence/rc23/publication.json) | [Five profiles](evidence/rc23/public-browser.json) |
| rc.24 | [PR 52](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/pull/52) | [Verified files](evidence/rc24/publication.json) | [Five profiles](evidence/rc24/public-browser.json) |

### December 30 · rc.24 on Replit

Replit published the exact GitHub merge `4971898edd3199306c6e9fdb169a2ccfcab545b9`. The [build record](evidence/rc24/publication.json) gives 17:52:35 UTC. All 1,727 media and metadata files and 238 unique bundles passed the byte checks. The current and retained manifests each list 134 files. The retained digest matches the [rc.23 active manifest](evidence/rc23/publication.json). The [archive receipt](evidence/rc24/verified.json) identifies the deployed HTML, service worker and entry for the next upgrade test.

Two independent Chrome profiles opened the real site on rc.23 and stayed open through the release. The [upgrade cases](../artifacts/studio/tests/pwa-upgrade.spec.ts) used the actual public URLs, entry bytes and workers in place of the local host switch. Each profile saved a named B and then a distinct A. Both moved from `vmya7uxfl` to `vmyafndb5`. In the first, B kept its original document until it accepted the update. The old landing page loaded Studio, dismissed its release notes and updated to A. In the second, restore was off and B had a pending rename. Save and reload preserved that edit for one load. The next ordinary launch showed the starter again.

All 12 public project opening checks passed across Chrome, Edge and Firefox, including the offline copy of 01 Window Lines with restore disabled. Chrome 159, Edge 159, Firefox 150 and two simulated touch layouts passed the public editor and gallery checks. Chrome verified 104 files offline, froze and thawed a track and exported stereo 24-bit FLAC. [Independent decoding](evidence/rc24/measured-jetty.json) found 624,000 frames at 48 kHz with a 16× peak estimate of −6.224 dBTP for a −6 dBTP ceiling. [Desktop Safari 27.2](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/actions/runs/52796084450/job/163422131234) passed on the source candidate. iOS failures remain deferred. Publication authorization and automated measurements leave physical listening, microphone and Android qualification open.

### December 30 · rc.23 on Replit

The [deployed build](https://shotgunninjas.studio/studio-build.json) reported `f5661e1` at verification. Its Git tree matched both merge `4931e6c` and Replit sync `dff92e0`. The [publication check](evidence/rc23/publication.json) covered all 1,727 media and metadata files, 134 current and 129 retained assets, with 238 unique bundles. The retained digest matched the prior rc.17 release.

The first browser probe failed when it tried to add a gallery tab to a single-page profile. After creating a fresh shared context per profile, Chrome 159, Edge 159, Firefox 150 and Chrome touch simulations at 320 and 390 pixels passed the editor and gallery checks. Chrome also installed and verified 104 files offline, froze and thawed a track and exported 13 seconds of stereo FLAC. [Independent decoding](evidence/rc23/measured-jetty.json) measured −6.216 dBTP at 16× for a −6 dBTP ceiling across 624,000 frames at 48 kHz and 24 bits.

All 12 public [project opening checks](../artifacts/studio/tests/project-open.spec.ts) passed on the three desktop browsers. They covered the saved drum edit in a second tab with an isolated-profile control, opening 01 Window Lines with restore on and off, and choosing a project after import, Save as and New. The restore-off trial disconnected after the cache indicator appeared and reopened the renamed copy at 147 BPM.

On a [local staging server](evidence/rc23/verified.json), Chrome and Firefox upgraded two tabs from archived rc.17 to the verified rc.23 files. Both waited for individual consent and preserved the project. The old release notes were dismissed before acceptance. These checks used default cache scheduling. [Desktop Safari](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/actions/runs/52696792570/job/163086885182) passed on the source candidate. Native iOS remained unsuccessful and deferred. Physical playback, microphone and Android acceptance remain open.

The rc.12 [sampled bass](evidence/rc12/Hollow-Five.png) was added with MIDI, [frozen](evidence/rc12/Frozen.png), restored and [exported](evidence/rc12/Export.png) on the production site. [Independent decoding](evidence/rc12/Jetty.json) confirmed a 13-second stereo 24-bit FLAC at 48 kHz. The Studio demo plays alongside the new study.

After live verification, see the publication receipts on [rc.17 on PR 42](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/pull/42) and [rc.18 on PR 43](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/pull/43). The [browser probe](../artifacts/studio/scripts/check-live-editor.mjs) requires a matching publication receipt for rc.15 and later.

See [release qualification](QUALIFICATION.md) for the full publication media scope, the Safari diagnostic and the [rc.19 release record](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/pull/44).

## Responsive follow-up

[Touch layouts and multitrack export](evidence/discovery/CAPACITY.md) add the 390 × 844 and 1024 × 768 controls and measure 15 stereo WAVs on the same desktop host. [Instrument search](INSTRUMENT_DISCOVERY.md) uses the existing 16 banks. Listen from the public page or select the mapped instrument in Sound Vault.

## Short desktop playback runs

[Five isolated trials](evidence/rc15/capacity.json) on the rc.15 production bundle used Windows Chrome 159 at 1440 × 980 in Dense mode. Each session played two-bar generated audio tracks for 16 seconds and changed mixer visibility three times. The observed quantum was 768 frames at 48 kHz with a reported base latency of 80 ms. All observed spectra contained every tone. The browser reported zero underruns and zero transport errors during these windows.

| Audio tracks | Import ms | Enable to play ms | Full spectra | Clock ratio | Maximum observed JS heap MiB | Longest task ms |
|---:|---:|---:|---:|---:|---:|---:|
| 8 | 917 | 323 | 80/80 | 0.99952 | 64.2 | 66 |
| 16 | 1096 | 287 | 79/79 | 1.00430 | 76.5 | 95 |
| 32 | 1366 | 388 | 80/80 | 0.99928 | 110.5 | 0 |
| 64 | 2079 | 693 | 80/80 | 0.99909 | 203.3 | 0 |
| 128 | 3256 | 1192 | 80/80 | 1.00385 | 158.9 | 63 |

Startup includes the user actions to unlock audio and request playback. CPU seconds cover browser renderers across the trial and include UI work. Heap observations omit native audio memory. These runs exclude synths, compressors, independent DSP utilization, long sessions and physical devices. Run each stress profile alone. See [stress checks](STUDIO_STRESS.md).

A separate local rc.16 exercise downloaded Hollow Five, reopened it offline, inserted Jetty, froze and thawed its score, and exported at 24-bit 48 kHz. With the ceiling set to −6 dBTP the editor reported −6.25 dBTP. [Independent 16× measurement](evidence/true-peak/measured-jetty.json) found −6.228 dBTP over the decoded 13-second stereo file.

## Device matrix

| Environment | Observed evidence | Qualification still needed |
|---|---|---|
| Windows Chrome 159 | Production checks, local real and offline Web Audio, sample cache and delivery, storage, rendering and MIDI import | Interfaces, hardware MIDI and prolonged use across drivers |
| Windows Edge 159 and Firefox 150 | Public entry, fresh profiles, recorded previews, save and download hash | Comprehensive recording and device latency |
| Desktop Safari | Native GitHub runner builds, trusted startup, playback and consent-driven tab update | The deployed origin on physical Macs |
| iOS Safari | Independent control failures on both simulator profiles. See findings below. | Physical iPhone, iPad and successful simulator end-to-end pass |
| 320 × 568 and 390 × 844 | Chrome touch emulation. See [seven sizes and nine workspaces](evidence/layout14/README.md). | Native Android Chrome and iOS, Bluetooth routes, device microphones, background recovery and home-screen updates |

### Simulator evidence after the independent control

In [iOS 18](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/actions/runs/50361984171/job/155366796495) the native blank start and playback passed on rc.17. Both the standalone HTML field and Studio title retained their original values with focus and no input events. Save and the two-tab update were blocked. The [second simulator](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/actions/runs/50361984171/job/155366796241) sent trusted down and up events 8,464 ms apart with no click on the blank starter. The chooser remained open. This is a failed interaction with unresolved cause. No result here qualifies production on a physical iPhone.

On [desktop Safari](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/actions/runs/50359568798/job/155365634622) the isolated rerun of rc.16 passed the title, save and two-tab checks on the same revision. The subsequent [rc.17 run](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/actions/runs/50361984171/job/155366796335) passed on the first attempt.

### Native harness changes in rc.17

A simulator that accepts the typing command but keeps the independent field focused, unchanged and without a single event now records a separate failed control and continues the Studio checks for diagnosis. A failed trusted click still halts the run. A deferred failure always returns a failing job. No JavaScript text substitution or synthetic input is used. The [desktop rc.16 job](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/actions/runs/50359568798/job/155358447639) timed out comparing the new title before requesting Save. This does not establish a failed write. The desktop driver now records length and focus after clear and on failed entry.

### iPhone simulator investigation

The [rc.10 iOS 18 log](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/actions/runs/50349596798/job/155324141308) passed a trusted button, started Studio and detected output. The title assertion failed before Save. After explicit gesture release and removal of an artificial hold, the harness tested only a plain input before loading the application. In [rc.13 iOS](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/actions/runs/50353358814/job/155336865853) and [iOS 18](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/actions/runs/50353358814/job/155336865840) the field received focus but retained its initial text with zero input events after SafariDriver reported the key command. This isolates an input infrastructure blocker. Do not mark the application as passed or infer lost project data. Keep the trusted click, trusted input, actual audio and both update consents as separate requirements.

## Release inventory through rc.17

The [hand percussion bank](PALM_ROOM.md) adds 48 mappings. The [ten-inventory audit](evidence/hand/pcm-audit.md) covers 1,637 delivered audio files with 1,603 distinct source PCM fingerprints and 401,732,391 delivered bytes. A separate comparison matched 15 conga takes to 30 edited mono files. These totals describe audited deliveries and exclude preview files. Use the [export ceiling](TRUE_PEAK.md) on short final stereo integer renders. The effects inventory below covers native bus inserts only.

### Baseline before the hand percussion bank

The preset registry has 45 melodic entries and 19 sound packs. The authored Vault list has 49 recipes, including 27 audio loops, 10 one-shots, four drum patterns, six melodies or progressions, one instrument setting and one effect setting. There are 498 on-demand Vault audio files, 25 editable genre scores and seven reference sessions. These categories overlap. Scores, multiple versions and components of a sample map must stay out of any distinct-asset total.

The [instrument file audit](evidence/wind/inventory.json) covers 1,589 deliveries across nine inventories. The [independent PCM comparison](evidence/wind/PCM_FINGERPRINTS.md) found 1,555 pre-edit fingerprints. Of the 1,091 mapped files outside Vault, 1,057 were absent from the earlier Vault audio. Fingerprints are not acoustic performances. The sampled FM bank, repeated layers and five Vault loops are included.

The `MIXER_INSERTS` registry contains eleven native bus insert types across five processing paths. Seven biquad types share a common implementation. The other four are the compressor, signal-driven sidechain compressor, amplifier and cabinet. The eight track-rack identifiers have partial render parity. Preset names, offline vocal tools, master analysis and the optional stereo export ceiling are separate from the bus count. None of these observations establishes the 60-effect or 1,000 independent catalog-item targets.

### Recorded coverage and next work

- Grand and upright pianos, pipe organ, nylon and clean electric guitars, fingered and picked bass, upright bass, acoustic drums, solo violin, section viola and cello, flute, clarinet, short tenor sax, trumpet, tenor trombone, horn, marimba and vibraphone are represented. The ranges and articulations vary. Double bass and upright bass count once.
- Prioritize recorded electromechanical piano, steel-string acoustic, muted electric, slap bass, dedicated jazz and rock kits, solo viola and cello, combined string ensemble, banjo and mandolin. A sampled FM voice does not supply an electromechanical piano.
- [Manual pitch](MANUAL_PITCH.md) targets single-voice notes. The 24-bit isolated render preserved all 58,560 decoded samples outside the edited regions. Human listening and live low-latency correction remain open.
- Keep [optional engine work](ENGINE_2.md) outside the client until licensing and backend tests are complete. General tempo and meter maps, swipe comping, full automation parity, pedalboard, live true-peak control, multiband mastering, clip scenes, independent device capacity results and assisted-mix listening remain open.
- Dojo Sessions offers portable reviews. Hosted collaboration is disabled. Enabling it requires a separate decision on cost, identity, access, privacy and rollback.

## Project protection and rollback

Keep an original project backup with media, source recordings, impulse WAV and reference mix. Restore snapshots as working copies. Save each conflicting draft separately and close editing tabs before switching versions. Use a disposable copy for [schema rollback](IMPLEMENTATION_ROADMAP.md#reversible-rollout). Remove cabinet slots even when bypassed for readers below 15, thaw scores below 14, then remove sidechain inserts and their automation and reset clip envelopes below 13.

A [standard v2 backup](PORTABLE_BACKUP.md) changes the archive format only. Check the embedded project schema and restore the copy with the intended reader in a second profile. If it exceeds the 150 MiB import limit, keep the compatible build and the full backup while preparing smaller copies. Restore the previous verified static deployment and its hashed assets at the same origin with collaboration off. Preserve browser storage, check the build identity and both generations of assets, and leave reload timing to the user. Never force a playing or recording tab to reload.

Partial master settings are reconstructed on a separate object. Missing or non-numeric values use the current defaults, and out-of-range finite values use the documented control limits. The migration regression preserves zero width and disabled glue. It covers a broken master settings object, not arbitrary media corruption.
