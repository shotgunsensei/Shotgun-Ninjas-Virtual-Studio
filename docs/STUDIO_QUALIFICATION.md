# Studio 4.6 · release evidence

These are release candidates. A successful desktop run does not qualify a phone, an audio interface or a listening session. Each linked publication report records the exact GitHub merge, matching tree, hosting revision, build date, entry, active and retained digests and check time. Later candidates replace the live build identifier.

| Candidate | GitHub | Production | Browser checks |
|---|---|---|---|
| rc.9 | [PR 34](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/pull/34) | [Verified files](evidence/rc9/publication.json) | [Five profiles](evidence/rc9/public-browser.json) |
| rc.10 | [PR 35](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/pull/35) | [Verified files](evidence/rc10/publication.json) | [Five profiles](evidence/rc10/public-browser.json) |
| rc.11 | [PR 36](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/pull/36) | [Verified files](evidence/rc11/publication.json) | [Five profiles](evidence/rc11/public-browser.json) |
| rc.12 | [PR 37](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/pull/37) | [Verified files](evidence/rc12/publication.json) | [Five profiles](evidence/rc12/public-browser.json) |

The rc.12 [sampled bass](evidence/rc12/Hollow-Five.png) was added with MIDI, [frozen](evidence/rc12/Frozen.png), restored and [exported](evidence/rc12/Export.png) on the production site. [Independent decoding](evidence/rc12/Jetty.json) confirmed a 13-second stereo 24-bit FLAC at 48 kHz. The Studio demo plays alongside the new study.

## Device matrix

| Environment | Observed evidence | Qualification still needed |
|---|---|---|
| Windows Chrome 159 | Production checks, local real and offline Web Audio, sample cache and delivery, storage, rendering and MIDI import | Interfaces, hardware MIDI and prolonged use across drivers |
| Windows Edge 159 and Firefox 150 | Public entry, fresh profiles, recorded previews, save and download hash | Comprehensive recording and device latency |
| Desktop Safari | Native GitHub runner builds, trusted startup, playback and consent-driven tab update | The deployed origin on physical Macs |
| iOS Safari | Independent control failures on both simulator profiles. See findings below. | Physical iPhone, iPad and successful simulator end-to-end pass |
| 320 × 568 and 390 × 844 | Chrome touch emulation. See [seven sizes and nine workspaces](evidence/layout14/README.md). | Native Android Chrome and iOS, Bluetooth routes, device microphones, background recovery and home-screen updates |

### iPhone simulator investigation

The [rc.10 iOS 18 log](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/actions/runs/50349596798/job/155324141308) passed a trusted button, started Studio and detected output. The title assertion failed before Save. After explicit gesture release and removal of an artificial hold, the harness tested only a plain input before loading the application. In [rc.13 iOS](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/actions/runs/50353358814/job/155336865853) and [iOS 18](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/actions/runs/50353358814/job/155336865840) the field received focus but retained its initial text with zero input events after SafariDriver reported the key command. This isolates an input infrastructure blocker. Do not mark the application as passed or infer lost project data. Keep the trusted click, trusted input, actual audio and both update consents as separate requirements.

## Release inventory through rc.15

The preset registry has 45 melodic entries and 19 sound packs. The authored Vault list has 49 recipes, including 27 audio loops, 10 one-shots, four drum patterns, six melodies or progressions, one instrument setting and one effect setting. There are 498 on-demand Vault audio files, 25 editable genre scores and seven reference sessions. These categories overlap. Scores, multiple versions and components of a sample map must stay out of any distinct-asset total.

The [instrument file audit](evidence/wind/inventory.json) covers 1,589 deliveries across nine inventories. The [independent PCM comparison](evidence/wind/PCM_FINGERPRINTS.md) found 1,555 pre-edit fingerprints. Of the 1,091 mapped files outside Vault, 1,057 were absent from the earlier Vault audio. Fingerprints are not acoustic performances. The sampled FM bank, repeated layers and five Vault loops are included.

There are eleven native bus insert types. Seven biquad types share a common implementation. The other four are the compressor, signal-driven sidechain compressor, amplifier and cabinet. Offline vocal tools are separate. None of these observations establishes the 60-effect or 1,000 independent catalog-item targets.

### Recorded coverage and next work

- Grand and upright pianos, pipe organ, nylon and clean electric guitars, fingered and picked bass, upright bass, acoustic drums, solo violin, section viola and cello, flute, clarinet, short tenor sax, trumpet, tenor trombone, horn, marimba and vibraphone are represented. The ranges and articulations vary. Double bass and upright bass count once.
- Prioritize recorded electromechanical piano, steel-string acoustic, muted electric, slap bass, dedicated jazz and rock kits, solo viola and cello, combined string ensemble, banjo and mandolin. A sampled FM voice does not supply an electromechanical piano.
- [Manual pitch](MANUAL_PITCH.md) targets single-voice notes. The 24-bit isolated render preserved all 58,560 decoded samples outside the edited regions. Human listening and live low-latency correction remain open.
- Keep [optional engine work](ENGINE_2.md) outside the client until licensing and backend tests are complete. General tempo and meter maps, swipe comping, full automation parity, pedalboard, multiband mastering, clip scenes, independent device capacity results and assisted-mix listening remain open.
- Dojo Sessions offers portable reviews. Hosted collaboration is disabled. Enabling it requires a separate decision on cost, identity, access, privacy and rollback.

## Project protection and rollback

Back up with media before downgrading. Verify the copy in another profile. Remove cabinets from a second copy for readers earlier than 15. Thaw frozen scores before reader 14. Keep the original, microphone takes, impulse WAV and reference mix. Restore the previous verified static deployment and hashed assets at the same origin with collaboration off. Keep browser storage intact. Verify the build identifier and both generations of assets before asking users to reload. Never force a playing or recording tab to reload.

Partial master settings are reconstructed on a separate object. Missing or non-numeric values use the current defaults, and out-of-range finite values use the documented control limits. The migration regression preserves zero width and disabled glue. It covers a broken master settings object, not arbitrary media corruption.
