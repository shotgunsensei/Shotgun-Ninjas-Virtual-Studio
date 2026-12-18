# Local versions and Studio Originals · 4.6.0-rc.3

## Release measurements

[All 25 WAV renders](evidence/rc3/genre-wav.json) completed after saving, reopening and adjusting bass pan. On Windows Chrome the combined render and PCM scan took 226.924 seconds. Peak absolute PCM16 values ranged from 15,135 to 24,437. The scanner omits the first 1,024 words to exclude the header. These are signal checks. Musician review remains outstanding. The score regression separately checks all 25 rhythm signatures, instrument compatibility and restoration via compact project JSON.

The previous Replit publication reported 4.6.0-rc.2 at 2ccac85372c075ec9df5940bb2ad24bd0af44745, built 2026-12-18T03:32:19.108Z. Its tree matched bc96196f22cc8f24051038150a4dcad4fc6e5b93 on GitHub. Live manifest SHA-256 e98b496a8938ad7c97c07f40a299b26a8e4c36978e667e6fa82be4e7ac8e1399 verified 113 active files. The retained manifest matched rc.1. The [separate media audit](evidence/rc3/piano-verification.json) compared the 64 piano FLACs, three catalog and credit files and both demo WAVs byte for byte against that checkout.

## Predecessor verification

PR 27 merged at 0c41823f69f2c92f85ac00741eb7090f487c2cea. [Release verification](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/actions/runs/50215608557) passed on the identical reviewed tree. Chromium passed 224 development cases with 23 skips and 18 built-site cases with one skip. Windows locally saw one discontinuity of 128 frames in mixer-live-transitions.spec.ts, 223 passes and 23 skips. Three isolated repeats on this host passed unchanged. The cause is unresolved. Keep this measurement separate from the dense spectrum fixture.

[Native verification](https://github.com/shotgunsensei/Shotgun-Ninjas-Virtual-Studio/actions/runs/50215608569) passed desktop Safari. iOS 18 failed to launch Mobile Safari via simctl. The other simulator delivered pointerdown and touchstart without a trusted click in the independent plain document, then Studio timed out. This blocks qualification without establishing why Studio onboarding failed. No physical iPhone, Bluetooth or microphone result is inferred.

## Keep a version

Open Load → Local snapshots → Save snapshot. The snapshot includes a separate copy of the current notes, mixer and available recording data. Missing media blocks snapshot creation. Restore copy adds a working version under Your projects. Open it when ready. Deleting a snapshot removes only its project and copied audio. Local versions count against browser quota. Save a portable backup with media outside the browser for device loss, site-data deletion or eviction.

With multiple songs in recovery, choose the draft by title and time. If there are two windows editing the same version, only the first writer can advance it. Keep the other window open. Choose Project → Save as in Advanced or export a backup with samples. This protects both edits without silently merging them. A tab with an unresolved draft must choose recovery, discard or Save as. A newer tab cannot make an older browser build obey these checks. Update all editing tabs together when convenient.

## Transaction contract

Fingerprinting and file preparation precede the write transaction. Existing per-tab FIFO sequencing stays in place. In IndexedDB v2, the project, blob and meta stores share the transaction for a durable save. A draft needs only blobs and meta. Compare the observed revision before enqueuing media writes, then persist the next counter in that transaction. Update the tab’s counter and fingerprints only after commit. Deleted IDs retain a counter so another window cannot revive one by stale autosave. Read project, counter and media in one snapshot. A later background read does not renew an active writer.

The existing global draft remains readable. A draft for a different project moves to a per-project metadata key before replacement. Recovery and discard check the displayed timestamp and revision. Snapshots are separately keyed project copies, excluded from normal project listings. The current project pointer is preserved when saving or restoring one. Estimate warnings are advisory. A real quota error still matters if the estimate is unavailable.

[Browser regressions](../artifacts/studio/tests/revision-safety.spec.ts) cover stale saves, draft writes, relinking, deletion, an aborted transaction, stale discard, same-song recovery and snapshot media independence. [Rollback](RELEASE_CHECKLIST.md) requires backups and no mixed-version writers. Local recovery cannot guarantee completion of a last-moment pagehide write after abrupt browser termination.

## Studio Originals v1

Open Sound Vault → Browse Sound Vault catalog → Genre projects. Select the style. Preview chorus renders bars seven and eight through the Studio offline engine. Choose project tempo for a timing match. Select a single part to audition or insert just that track. Insert starts at bar one, preserves project tempo and uses a single undoable edit. Save full project writes a new 16-bar arrangement at the score's own BPM. It leaves the current song open. Open the new project from Load → Your projects.

[25 scores](../artifacts/studio/src/lib/creative/genreScores.ts) contain individually authored sixteenth-note rhythms, chord progressions and melodic phrases. A deterministic arranger makes eight two-bar sections, with a bridge, breakdown, solo and ending. Each arrangement has four editable MIDI tracks and 24 clips. Those clips, isolated parts, transpositions and rendered previews are not separate inventory items. The scores use existing local presets and kits and add no external recordings or models. The template label describes the writing style. An orchestral arrangement does not imply new recorded string players.

| Genre | Project | BPM | Key |
|---|---|---:|---|
| Hip-hop | Canal Letters | 92 | D minor |
| Trap | Rear Window | 146 | F minor |
| Drill | Cut Stone | 142 | C# minor |
| Phonk | Ember Run | 156 | G minor |
| EDM | Paper Sky | 128 | A minor |
| House | Two Blocks | 124 | F# minor |
| Techno | Rail Logic | 132 | C minor |
| Dubstep | Low Orbit | 140 | E minor |
| Drum and bass | Split Horizon | 174 | B minor |
| Rock | Overpass | 122 | E minor |
| Metal | Iron Bloom | 162 | D minor |
| Country | Red Clay | 104 | G major |
| Blues | Corner Light | 82 | A major |
| Jazz | Night Ferry | 138 | D minor |
| Gospel | Sunday Linen | 98 | C major |
| R&B | Amber Room | 76 | Eb minor |
| Pop | Postcard | 116 | D major |
| Reggae | Cedar Dock | 78 | G major |
| Funk | Meter Maid | 110 | A minor |
| Cinematic | North Tower | 88 | D minor |
| Orchestral | Map of Snow | 108 | C minor |
| Ambient | Violet Shoal | 66 | B major |
| Lo-fi | Tin Roof | 74 | F major |
| Synthwave | Night Toll | 108 | F# minor |
| Industrial | Cold Mill | 126 | C# minor |

Run genre-scores.spec.ts with STUDIO_SCORE_EVIDENCE set to a JSON output path for the full saved-project WAV qualification. Keep listening, browser memory and physical audio acceptance separate from non-silence checks.
