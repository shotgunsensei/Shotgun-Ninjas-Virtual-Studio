# Sample licenses and provenance

[Direct synthesis · rc.27](DIRECT_SYNTHESIS.md) uses the [existing downloads and notices](evidence/keys/licenses.json). No engine binary or source bank is added to the publication. Direct SoundFont projects retain the entire original bank. Check source redistribution rights before sharing.

The [Firefox preview regression](AUDIO_ENGINE.md#sound-library-previews--rc26) uses the existing Demon Truck pack. The routing change adds no recordings or third-party code.

[Instrument modules · rc.26](INSTRUMENT_MODULES.md#engine-supply) are user-initiated upstream downloads. See the [pinned files and notices](evidence/keys/licenses.json). No recording is bundled by this change. Capturing a bank does not grant permission to share its samples. The fixture is an original generated 440 Hz test tone.

## New keyboard deliveries · manifest v1

[Keyboard rights and adaptations](KEYBOARD_FIDELITY.md#recording-and-adaptation-decisions) cover 64 additional Salamander v3 attacks under CC BY 3.0 and 48 VCSL FM recordings under CC0. Sixteen prior hammer releases are reused. The [source lock](../scripts/keys/sources.json) and [delivery manifest](../artifacts/studio/public/keys/manifest.json) bind the exact editions and notices. [External engine notices](evidence/keys/licenses.json) identify open redistribution work.

[Compatibility startup · rc.25](AUDIO_ENGINE.md#buffer-requests-on-the-compatibility-path--rc25) changes no recordings, attribution or distribution rights. The clock checks use browser instrumentation and generated test tones.

[Firefox playback checks](AUDIO_ENGINE.md#firefox-clip-playback--rc25) use a generated 500 Hz technical signal outside the catalog. The recording counts and license inventory remain unchanged.

[rc.24 production](evidence/rc24/publication.json) matched all ten inventories, including 1,637 library recordings. The rc.25 fade trial uses a constant test signal and adds no recordings or sources to those counts.

The [Dense Mix comparison](MIXER_ROUTE_REVERSAL.md#dense-mix-route-timing--rc24) generates the pulse, delay reference, filter input and sample counter in memory. Only numerical measurements are recorded. The ten delivery inventories are unchanged.

The [rc.23 publication](evidence/rc23/publication.json) checked 1,637 library audio files totaling 401,732,391 bytes. The 34 demos are separate. The rc.24 mixer trial uses the existing generated tone fixture and carries no new samples, presets or licenses.

The [numbered reference input](MIXER_ROUTE_REVERSAL.md#render-block-boundaries) is an in-memory test sequence of exact fractions. No files are distributed or counted as sounds.

The [rc.23 cabinet test](MIXER_ROUTE_REVERSAL.md) creates a single nonzero tap in memory. The input and comparison signal are synthetic and silent at the speakers. There are no new distributable files or inventory entries.

The [rc.22 return test](MIXER_ROUTE_REVERSAL.md) filters the existing synthetic signal. No recordings, arrangements, effects or licenses are added to the inventory.

The [mixer continuity check](MIXER_ROUTE_REVERSAL.md) generates a constant signal and silence locally. It adds no recordings, samples or presets to inventory.

The [rc.20 selection tests](PROJECT_OPEN.md) reuse Window Lines and Field Notes from the reference sessions. Their synthetic guide clips and saved copies add no new recordings or licenses.

The [ten-inventory audit](evidence/qualification/inventory.json) counts 1,513 CC0, 64 CC BY 3.0 and 60 CC BY 4.0 deliveries as labeled by the source records. See the [scope and duplicate checks](QUALIFICATION.md) before interpreting these numbers. No new audio or licensing terms were introduced in rc.19.

The [public listening gallery](INSTRUMENT_DISCOVERY.md) reuses existing dry and mixed preview files and their source manifests. No separate recordings were added by indexing, creating peaks, or linking these files. Preserve the CC BY attribution for the Forge and Shogun material.

[Palm Room · VCSL](../artifacts/studio/public/hand/manifest.json) uses 48 CC0 stereo recordings from the pinned factory edition with [edits and notices](../scripts/hand/README.md). The [ten-inventory comparison](evidence/hand/pcm-audit.md) flags 15 likely shared takes across edited variants. Count mapped files separately from performances.

**[Stereo export ceiling · rc.16](TRUE_PEAK.md)** — Night Signal is an original synthesized musical fixture. WAV and FLAC encode the same limited take. Neither version adds a factory recording, preset or audio catalog entry.

**[Winds, installation and pitch editing · rc.15](WIND_INSTRUMENTS.md)** — The new wind files use VSCO 2 Community Edition, CC0. See [all nine inventories](evidence/wind/inventory.json) and [pre-edit PCM audit](evidence/wind/PCM_FINGERPRINTS.md). Forge Room credits on the site include the CC BY 4.0 attribution and adaptation notice.

**[Cabinet responses and vocal cleanup · rc.14](CABINET.md)** — The cabinet impulse and listening signals are original tests. A verified CC0 clarinet was used as a preservation control. User-loaded impulses remain user media. Review distribution rights before sharing archives.

The [rc.13 file inventory](evidence/bow/inventory.json) covers 1,307 indexed WAV and FLAC deliveries across eight inventories. The 34 confirmed guitar overlaps reduce the upper bound to 1,273 performances. Further source edits can share performances. Many files are components of a single bank, so this cannot establish 1,000 independent catalog items. Run `python scripts/instrument-inventory.py` for delivery hashes and byte counts. Only index digests normalize CRLF to LF.

**[Bowed strings · rc.13](BOWED_INSTRUMENTS.md)** — VSCO 2 Community Edition, CC0. The bank manifest pins source paths, original and delivery hashes, loop adaptations, notices, four studies and eight auditions. The [source comparison](evidence/bow/overlap.json) found no reused source paths or hashes across the six comparison inventories.

**[Glide, rhythm and lossless mixdown · rc.12](BASS_AND_EXPORT.md)** — The paired WAV and FLAC renders and the glide comparison are original synthesis fixtures. They add no recordings or factory instruments. The encoder uses original TypeScript.

**[Recording and reversible editing · rc.11](PCM_RECORDING.md)** — Generated sine fixtures verify stereo and punch boundaries. No user recording or new licensed recording ships with this milestone.

**[Recorded bass and guitar · rc.10](FRETTED_INSTRUMENTS.md)** — The [asset manifest](../artifacts/studio/public/fret/manifest.json) pins 240 CC0 recordings from Karoryfer Black And Blue Basses v1.002, FreePats Spanish classical guitar (2019-06-18) and FreePats FSBS clean bridge (2026-08-07). All 34 nylon takes also occur in Sound Vault. The collection adds 206 source recordings relative to that inventory. Rendered demos and profiles are excluded.

**[Ninja Audio Engine 2.0 · rc.9](ENGINE_2.md)** — The generated SoundFont fixture is a sine. Neither FluidSynth nor the external js-synthesizer package is redistributed. No factory sample counts changed.

**[Reference sessions · rc.8](REFERENCE_SESSIONS.md)** — Sessions adapt Studio Originals MIDI, include only synthetic guide blobs and reference normal built-in voices. No third-party source samples are embedded in these downloads.

**[Recorded mixes · rc.7](INSTRUMENT_MIXES.md)** — Four processed or dry excerpts use the existing recorded bank licenses and edits. The performances are Glass Steps and Iron Gate. Preserve the manifest credits on redistribution.

**[Forge Room · rc.6](FORGE_ROOM.md)** — MuldjordKit from Lars Muldjord, FreePats stereo edition 2020-10-18, CC BY 4.0. Preserve attribution, changes and license links. Sixty source and delivery file pairs. The original archive stays external.

**[Time stretch and local song forms · rc.5](STRETCH_AND_FORM.md)** — The five tempo-fit loops are existing CC0 WAVs from Stargate. Crossed by Kevin B. / Fugue State Audio is also provided as a 96 BPM comparison output. Exclude it from the asset count.

**[Shared dynamics · rc.4](CLIP_AND_SIDECHAIN.md)** — Two Blocks is original MIDI rendered with local instrument voices and two alternate processing states. No additional sample zones.

**[Local versions and scores · rc.3](LOCAL_VERSIONS.md)** — Studio Originals genre scores are authored MIDI arrangements using existing instruments. They add zero recorded files and zero new instrument definitions.

**[Shogun Grand · rc.2](SHOGUN_GRAND.md)** — Alexander Holm, Salamander Grand Piano v3, CC BY 3.0. One new optional instrument, 48 attacks and 16 releases. The smaller profile is a subset. Preserve the pinned source, notices and modifications.

Keep the [separate factory and Vault inventories](PROFESSIONAL_PROGRAM.md#inventory) distinct. A new mapping, downloadable score or MIDI representation cannot increase recording counts.

## Afterglow playback in Studio

The two selectable [Afterglow](AFTERGLOW.md) banks reuse the same 40 processed WAVs in the archive. The 14 upright piano files and 26 cello files occupy 23,333,948 bytes before HTTP compression. Count them once. They are separate from the 498 Vault recordings and the 36 acoustic files. The four synthesis recipes do not add recordings.

Run `python scripts/afterglow/verify.py` to compare the ZIP, notices, mapping, rights evidence and individual WAV hashes. The explicit `--write-banks` mode regenerates the extracted set from the checked archive. Preserve all five evidence files under `public/afterglow` with the samples.

## Afterglow

See the [Afterglow inventory and download](AFTERGLOW.md) for the opt-in score and patch archive. Verify its digest, embedded WAVs and credits with `python scripts/afterglow/verify.py`. The two score files share 40 distinct CC0 takes. The existing Vault and in-app acoustic bank are unchanged.

## Controlled evaluation

The local [multitrack fixture](../scripts/producer/test-multitrack.py) reads hashed CC0 recordings from Spanish Classical, Growlybass and Stargate. It produces no new Vault entries. The acoustic study uses the upstream [VSCO 2 Community Edition](https://versilian-studios.com/vsco-community/) with [CC0 at the pinned revision](https://github.com/sgossner/VSCO-2-CE/blob/440300901dfe9275fd84e0b7763af1f8443ae62e/LICENSE). Credit Versilian Studios LLC, Sam Gossner and Simon Dalzell of Ivy Audio. Keep the upstream piano mapping chart and attribution with the recordings.

## First-visit offline recovery

The acoustic notices and manifest use LF on every checkout. Windows newline conversion previously changed the license digest on disk after a branch switch. Verify raw bytes against the reviewed hash on both platforms.

The editor cache fill accepts only same-origin fingerprinted scripts and styles. No sample bank or model enters that list. Public verification of 61c8b6c covered all 498 Vault recordings and notices plus the separate 36 acoustic recordings and attribution.

## Playable orchestral and drum banks

The two instruments in Sound Vault use 36 distinct unmodified VSCO 2 CE WAVs (8,418,808 bytes) from [the pinned CC0 release](https://github.com/sgossner/VSCO-2-CE/blob/440300901dfe9275fd84e0b7763af1f8443ae62e/LICENSE). The archived staging manifest, attribution and license in `public/acoustic` supply each source path and hash. The matching runtime index covers 24 staccato clarinet and 12 pizzicato contrabass takes. Each zone has two velocities and two alternating takes per root. Four Stargate kit mappings reuse seven previously catalogued recordings each. Estuary and Ember add six original synthesis scores. Their MIDI and WAV versions count once. Synth Lab synthesizes its own excitation and tables without recordings or trained models.

## December 15 · Original programming and research

[Studio Originals 1.3](VAULT_ORIGINALS.md) adds 12 two-bar loops, six synthesized hits and six MIDI parts under the existing CC0 dedication. The inventory records provenance and hashes. MIDI versions of the 21 generated loops, transpositions and the four combined demonstrations count as representations of existing material. The 498 on-demand recordings and their original source notices are unchanged.

[Six Shape recipes](SHAPE_SYNTHS.md) use existing modeled instruments. They add no recordings, cloned voices or external training data. [Local qualification](NINJA_PRODUCER_AUDIO_REVIEW.md) uses generated probes. No third-party checkpoint or inference executable is included in factory content.

## Ninja Producer · December 14, 2026

No factory recordings, datasets, model weights or third-party voices were added. Original rule-based patterns use existing Studio instruments. Cinematic brass is a synthesis preset. Generated events, harmony parts, transcriptions and alternate voicings do not increase the count of licensed source recordings. Analysis tests use original synthetic signals. Recording splits reuse the user's media and do not change its rights.

The [technology review](NINJA_PRODUCER_AUDIO_REVIEW.md) records the candidates considered. No candidate checkpoint is approved for redistribution by this review. Check code, weights, data provenance and user-facing terms separately before adding any model. A user-installed text interpreter is outside the shipped catalog.

## Sound Vault recordings · December 13, 2026

The [asset ledger](../artifacts/studio/public/vault/credits/provenance.json) ties each WAV to its creator, source path, upstream URL, notices, original SHA-256 and PCM fingerprint. The [credits](../artifacts/studio/public/vault/credits/index.txt) accompany 12 unchanged notice files. The on-demand collection includes 493 individual recordings and five beat-aligned loops totaling 218,016,153 bytes. Count takes, layers and synthesized variants as files. They do not add instrument presets or factory zones.

| Collection | WAVs | Source and scope |
| --- | ---: | --- |
| Spanish Classical | 38 | [FreePats](https://freepats.zenvoid.org/Guitar/acoustic-guitar.html), Roberto’s classical guitar |
| Growlybass | 36 | [Karoryfer](https://shop.karoryfer.com/pages/free-samples), electric bass |
| Emilyguitar | 52 | [Karoryfer](https://shop.karoryfer.com/pages/free-samples), electric guitar |
| World Percussion | 231 | [FreePats](https://freepats.zenvoid.org/Percussion/world-and-rare-percussion.html), 235 mappings including four reused bongo takes. The photograph is excluded. |
| Stargate | 141 | [Pinned CC0 license](https://github.com/stargatedaw/stargate-sample-pack/blob/dbfd6ec52d4ed53b60bdbea5fc6adf295127c027/LICENSE), including five loops and synthesized sounds |

Reproduce offline with Python 3.11 or later using `python scripts/build-recording-catalog.py <Studio-CC0-Recordings.zip> <fresh-directory>`. The generator checks archive SHA-256 `20c5ba1dcf8afc8fc6710de6e8c2519f976881407a18c21e31728d485b39787f`. Compare the resulting `vault/` with `artifacts/studio/public/vault/` and `recordingManifest.ts` with the file under `src/lib/creative/`. No source archive is needed to build or run Studio. The released WAVs retain the original bytes. No duplicate PCM was found within the 498 or against the existing 62 factory WAVs. Reference listening remains a separate quality check.

## December 12, 2026 · Optional local recordings

The 62 built-in factory zones are unchanged. The following review packs are separate user imports. SHA-256 manifests and source credits travel with each archive. Reference listening and a separate distribution review remain open before promoting any recordings into the factory library.

- [FreePats Spanish classical guitar](https://freepats.zenvoid.org/Guitar/acoustic-guitar.html) and [Karoryfer Growlybass and Emilyguitar](https://shop.karoryfer.com/pages/free-samples) have CC0 notices in the reviewed editions. The [pinned guitar intake](../content/factory/studio-guitars/README.md) covers 38, 36 and 52 WAVs respectively. Set `STUDIO_TEST_GUITAR_STAGE` to the parent of both staged folders. Check release, dynamics and alternate takes with `staged-guitars.spec.ts`.
- [FreePats World percussion](https://freepats.zenvoid.org/Percussion/world-and-rare-percussion.html) credits Xavimart, Gonzalo, Roberto and Versilian Studios. Run `python scripts/prepare-world-percussion.py <archive> <new-directory>` with the [2020-09-05 SFZ+WAV archive](https://github.com/freepats/world-percussion/releases/download/2020-09-05/WorldPercussion-SFZ+WAV-20200905.7z), Python 3.12+ and bsdtar. The builder checks the archive digest and CC0 notice, excludes the separately licensed image and retains 231 distinct WAVs across 235 zones. The two one-shot banks cycle takes in order and retain the velocity split on key 53. Set `STUDIO_TEST_PERCUSSION_STAGE` to the output directory. `staged-percussion.spec.ts` rendered every file offline and metered all 24 keys in Studio.
- The [pinned Stargate sample pack](https://github.com/stargatedaw/stargate-sample-pack/tree/dbfd6ec52d4ed53b60bdbea5fc6adf295127c027) includes a [CC0 dedication](https://github.com/stargatedaw/stargate-sample-pack/blob/dbfd6ec52d4ed53b60bdbea5fc6adf295127c027/LICENSE). The external selection retains 78 Fugue State Audio, 11 Stargate and 52 sgossner WAVs with notices. Five loops passed timing and boundary checks. Other files include variations. All 141 passed browser decoding. No hosted uploads are part of this intake.

Studio ships 62 factory PCM WAV zones across 12 instrument families. The checked-in inventory totals 106,304,651 bytes (101.38 MiB). The files are a pinned subset of the Versilian Community Sample Library (VCSL) at commit `c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e`, dedicated under CC0 1.0. The distribution retains the upstream license text and credit. CC0 generally allows copying, modifying and commercial redistribution of the covered works. Verify any additional rights or restrictions for new sources separately. [VCSL project](https://github.com/sgossner/VCSL) · [Pinned upstream license](https://raw.githubusercontent.com/sgossner/VCSL/c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e/LICENSE) · [CC0 deed](https://creativecommons.org/publicdomain/zero/1.0/)

| Factory family | WAV zones |
| --- | ---: |
| Kawai Grand Piano | 6 |
| Steinway B Grand | 6 |
| TX81Z Piano 1 | 6 |
| French Harpsichord | 5 |
| Chapel Pipe Organ | 5 |
| Folk Harp | 4 |
| Vibraphone | 4 |
| Concert Marimba | 8 |
| Orchestral Glockenspiel | 6 |
| Tanzanian Kalimba | 4 |
| Ocarina | 4 |
| Tenor Saxophone Staccato | 4 |

The [factory source manifest](../artifacts/studio/public/samples/factory/vcsl/SOURCES.json) records each file’s upstream path, source Git blob ID, local SHA-256, exact byte length and root note. The [vendored license](../artifacts/studio/public/samples/factory/vcsl/LICENSE-CC0-1.0.txt) is included with the assets. The WAV bytes are preserved from upstream. The root-note normalization adapts the VCSL naming convention to MIDI 60 = C4 while preserving the Steinway files’ existing scientific note labels. Sparse, single-velocity zones support pitched playback across the keyboard.

Factory files are served on demand from the Studio origin. The worker precaches the app shell, and samples enter a separate runtime cache after first use. The app limits decode concurrency to three jobs and tracks a 64 MiB decoded cache budget. The test suite checks the source manifest, asset hashes, actual WAV format, pitch mapping, payload size and references from the preset library. To restore a missing or changed factory file, the existing fetcher reads from the pinned source and verifies Git blob identity before replacing it. [Factory README](../artifacts/studio/public/samples/factory/vcsl/README.md) · [Asset tests](../artifacts/studio/scripts/factory-samples.test.ts) · [Fetcher](../scripts/fetch-vcsl-factory-samples.mjs)

## Sound Vault originals

`Studio Originals 1` edition 1.2 contains 19 distinct assets, including nine audio loops. Porch (88 BPM, C major) and Relay (126 BPM, E minor) each have separate two-bar drum, bass and keys parts. All are generated from Shotgun Ninjas Productions recipes with no third-party recordings and carry the CC0-1.0 designation. Previews, tempo renders and transpositions do not add to the count. Two builds matched all 25 emitted files and preserved all 18 payload and preview hashes from edition 1.1.

Build a versioned catalog into a directory outside Git with `pnpm --filter @workspace/studio run build:vault <output-folder>`. The builder records payload and preview SHA-256 values, generation metadata, creator, license, tags, file size, format and sample rate where applicable. It rejects duplicated generated payloads with a separate fingerprint that excludes naming metadata. The pipeline writes a manifest and content-addressed files for a future reviewed CDN upload. Verify an immutable source, license and creator at the asset level before adding any externally recorded library. [CC0 deed](https://creativecommons.org/publicdomain/zero/1.0/) · [Content recipes](../artifacts/studio/src/lib/creative/vault.ts)

## Other sound sources

The mixing and production fixtures synthesize their own tones, noise and impulse-shaped signals. The tuner uses the user's selected local input, the vocal processor uses the project's recording, and mastering references use a local file chosen by the user. This milestone adds no redistributed cabinet impulse responses.

- Modeled synth voices and synthesized drum recipes generate audio locally. Sound packs can define playable presets and editable musical sketches. Count sample files, sound packs, instrument families and presets independently.
- Imported samples, recordings and user-created instruments remain user-provided media. Portable project exports can include audio from those sources. Assess permission for the source material before sharing an exported project or distributing a pack containing it.
- The separate video artifact uses `public/audio/bg_music.mp3`, which `.agents/agent_assets_metadata.toml` records as generated background music. The root promotional MP4 is a separate tracked deliverable. The factory inventory covers the Studio WAVs. Capture the promotional soundtrack’s applicable terms and the MP4’s content provenance before either is repackaged or offered as a library asset.

## New factory content

Record the source revision, creator or rights holder, license identifier and text, required notices, source path, integrity hash, any transformation and the specific permitted distribution uses. Keep the notice with the shipped package and validate duplicate content, supported formats, safe decode size and scientific root-note metadata before release. Negotiate and record permission for content with ambiguous or restrictive terms. Per-note transposition, aliases and variations of metadata count toward neither the distinct-preset nor the distinct-source targets. A new sample zone counts as a source recording only when it contains genuinely different recorded material.

### Source review

| Source | Primary licensing evidence | Scope for intake |
| --- | --- | --- |
| Salamander Grand Piano v3 | Original author Alexander Holm’s archive identifies CC BY 3.0 Unported. The SFZ Instruments repository includes the same license text and identifies kinwie’s FLAC/SFZ remap. [Original release](https://archive.org/details/SalamanderGrandPianoV3) · [Remap license](https://github.com/sfzinstruments/SalamanderGrandPiano/blob/master/LICENSE) · [Attribution terms](https://creativecommons.org/licenses/by/3.0/) | Pin one specific edition and file list. Keep Alexander Holm’s attribution, the original title and links. Credit kinwie and the SFZ source where the remap informs the mapping. Record conversions and other changes. The SFZ remap uses ARIA extensions and includes release and pedal behavior beyond the intake’s key/velocity model. Preserve the authored velocity layers when selecting playable zones. |
| Versilian Community Sample Library | Versilian Studios identifies the VCSL collection as CC0 and links its source repository. [Publisher collection](https://versilian-studios.com/vcsl/) · [Pinned source license](https://raw.githubusercontent.com/sgossner/VCSL/c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e/LICENSE) | Pin the exact archive edition or source commit. Keep asset paths and hashes. Treat paid Versilian products, promotional demo music, and third-party packs linked from the site as separate works. |
| VSCO 2 Community Edition | Versilian Studios identifies the original CE WAV edition as CC0. The upstream raw sample repository supplies its own CC0 license file. [Publisher raw WAV terms](https://versilian-studios.com/vsco-community/) · [Raw CE repository](https://github.com/sgossner/VSCO-2-CE) | Select and pin the original CE recordings. Check editions, separate bonus packs, derivative mappings and mixed-source repacks against their own notices. Track contributor credits and possible overlap with VCSL selections. |
| FreePats | FreePats’ intake policy requires suitable free licenses. The instrument pages document differing terms by download, including CC0 and CC BY 3.0 grand pianos and CC BY 4.0 acoustic drums. [Project policy](https://freepats.zenvoid.org/about.html) · [Piano licenses](https://freepats.zenvoid.org/Piano/acoustic-grand-piano.html) · [Drum kit licenses](https://freepats.zenvoid.org/Percussion/acoustic-drum-kit.html) | Review the exact download and any component notices. Record its author and edition. A directory listing alone cannot establish rights for a pack, mapping, or raw sample. For CC BY releases retain the author and supplied notices, link the license, and describe changes. [CC BY 4.0 terms](https://creativecommons.org/licenses/by/4.0/) |
| SFZ Instruments | The site explicitly catalogs both free and commercial instruments and points to separate maintainers and downloads. [Directory](https://sfzinstruments.github.io/) | Use the catalog to discover sources. For every selected pack obtain the original license covering the exact samples and separately identify any SFZ mapping terms. Exclude items whose grant remains unclear, requires noncommercial use, or prohibits sample redistribution or adaptation. |

### Review, download and staging

The next reviewed acoustic pack uses the original CC0 VSCO 2 Community Edition WAVs at revision `440300901dfe9275fd84e0b7763af1f8443ae62e`. The review covers 24 clarinet staccato takes and 12 contrabass pizzicato takes, 8,418,808 original bytes total. Each mapped pitch has two recorded velocity layers and two takes per layer. Concert-pitch checks confirm the upstream octave convention and exclude a contrabass set with an unstable attack pitch. The original WAVs keep their native sample rate and dynamics. Credits and the source notice travel with the pack. The files are staged outside Git and distributed separately from the built-in catalog. [Reviewed source](../content/factory/vsco-ce-acoustic/reviewed-source.json) · [Publisher WAV license](https://versilian-studios.com/vsco-community/) · [Pinned license](https://github.com/sgossner/VSCO-2-CE/blob/440300901dfe9275fd84e0b7763af1f8443ae62e/LICENSE)

Rebuild the acoustic pack with `node scripts/stage-factory-samples.mjs --fetch-missing content/factory/vsco-ce-acoustic/reviewed-source.json <new-stage-directory>` and `pnpm --filter @workspace/studio run build:staged-sfz <stage-directory>`. The second command checks every staged recording against its SHA-256 and verifies the generated regions with Studio’s actual SFZ importer. In Studio choose the desired `.sfz` and its containing directory through **Import SF2 or SFZ**. The limited articulation and key ranges are described in [the pack notes](../content/factory/vsco-ce-acoustic/README.md).

Provide a locally acquired, unpacked source and its license notices. Write a review manifest in the source directory with the upstream revision, a license record for each grant, and a zone that references its grant for each recording. Store the evidence from the original provider or archive alongside the selected files. The staging tool supports CC0 1.0, CC BY 3.0 Unported and CC BY 4.0 International. Its heading checks and evidence hashes confirm which reviewed bytes are being staged. The reviewer establishes that the grant covers each recording and permits commercial use, redistribution of the sample itself and adaptation. Record required credits and the grant scope before setting `review` to `approved`.

```json
{
  "schemaVersion": 1,
  "source": {
    "id": "reviewed-piano",
    "name": "Reviewed Piano",
    "url": "https://example.invalid/source",
    "revision": "exact-upstream-release-or-commit"
  },
  "licenses": [{
    "id": "recordings-cc0",
    "spdx": "CC0-1.0",
    "review": "approved",
    "commercialUse": true,
    "sampleRedistribution": true,
    "adaptation": true,
    "creator": "Credit specified by the source",
    "attribution": "Title, rights notices and required credit",
    "scope": "Selected original recordings covered by this edition",
    "evidenceUrl": "https://example.invalid/license",
    "evidencePath": "LICENSE.txt",
    "evidenceSha256": "replace-with-the-64-digit-sha256"
  }],
  "samples": [{
    "sourcePath": "Samples/piano-c4.wav",
    "sha256": "replace-with-the-64-digit-sha256",
    "licenseId": "recordings-cc0",
    "instrument": "reviewed-piano",
    "articulation": "sustain",
    "rootMidi": 60,
    "lowMidi": 59,
    "highMidi": 61,
    "lowVelocity": 1,
    "highVelocity": 127,
    "roundRobin": 1,
    "preview": { "startMs": 0, "durationMs": 1500 }
  }]
}
```

Verify a manifest with `node scripts/stage-factory-samples.mjs reviewed-source.json`. Add a new output directory as the second argument to stage the pack. Stage outside the Studio public and build directories. The tool preserves the original WAV bytes and writes normalized playback metadata, original evidence and an attribution file. It writes the completed manifest last. Repeated staging with the same inputs yields the same manifest and files. [Staging tool](../scripts/stage-factory-samples.mjs)

Intake defaults to offline. To allow acquisition of an absent WAV, add a `download` object to that sample’s reviewed manifest entry with a direct public HTTPS `url` and the exact `bytes` of the approved file. The sample’s `sha256` and `licenseId` still identify the reviewed audio and its grant. Supply stable links without credentials. Run `node scripts/stage-factory-samples.mjs --fetch-missing reviewed-source.json new-stage-directory`. Local license evidence and present WAVs must verify before any request opens. A failed local hash requires resolving the discrepancy before download can proceed.

The fetcher requires public DNS answers and a valid TLS certificate, rejects redirects and encoded responses, and limits each request to 30 seconds and the reviewed byte count. It verifies the final SHA-256 before WAV inspection and staging. Downloads use temporary files that the tool removes after each attempt. The source directory keeps its original contents. Only a completed stage contains `MANIFEST.json`.

The intake validates file and audio fingerprints, format and resource budgets, scientific MIDI roots, key and velocity intervals and round-robin identity. It accepts mono or stereo integer PCM WAV at 22,050 to 192,000 Hz with 16-, 24- or 32-bit samples. It rejects identical PCM even if WAV metadata differs and rejects intersecting zones for the same instrument, articulation and round-robin slot. The publisher batch is bounded at 2,048 files, 20 MiB per WAV, 128 MiB total source audio and 40 MiB of decoded source PCM per instrument. The audio bytes retain their original dynamics. The explicit ranges control which recorded layer receives each nonzero MIDI velocity.

To create a preview, add the optional `preview` object to one reviewed WAV per instrument. Provide an integer `startMs` and a `durationMs` of 100–3,000 ms entirely inside the recording. The license review must approve adaptation along with commercial use and redistribution. The preview preserves the source sample rate, bit depth and channel layout. It applies approximately 5 ms of linear fade at each edge and copies the interior PCM unchanged. Preview files are capped at 16 MiB per stage. The staging manifest records the preview digest, exact frame ranges, source digest and the applicable reviewed license. The attribution file identifies the sample and describes the changes.

The existing pinned VCSL fetcher handles the current shipped subset. Archive extraction, reproducible lossless conversion, per-platform decoded memory measurements and optional object-storage publication require additional implementation and verification. The stage command accepts individual reviewed PCM WAVs and provides a manifest for those later steps. Promote a stage only after selecting the exact files, completing the source review, listening to and validating pitches and dynamic layers, and qualifying the browser runtime. External storage additionally requires an authorized destination and credentials. [VCSL fetcher](../scripts/fetch-vcsl-factory-samples.mjs)

Run the standalone intake tests with `node --test scripts/tests/stage-factory-samples.test.mjs`. The fixtures verify deterministic staging, repeatable preview bytes and attribution, preserved source and interior PCM, license and hash errors, traversal, link escapes, duplicate PCM, invalid mappings and format checks. Controlled HTTPS responses verify offline defaults, private DNS and redirect rejection, byte bounds, hash checks and download cleanup. A local smoke run also staged the existing CC0 VCSL Ocarina A4 zone as its original 1,730,756-byte, 44.1 kHz stereo WAV under the pinned manifest and verified a byte-for-byte match. [Intake tests](../scripts/tests/stage-factory-samples.test.mjs)
