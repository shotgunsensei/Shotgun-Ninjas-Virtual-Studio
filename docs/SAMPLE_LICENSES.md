# Sample licenses and provenance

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

## Other sound sources

- Modeled synth voices and synthesized drum recipes generate audio locally. Sound packs can define playable presets and editable musical sketches. Count sample files, sound packs, instrument families and presets independently.
- Imported samples, recordings and user-created instruments remain user-provided media. Portable project exports can include audio from those sources. Assess permission for the source material before sharing an exported project or distributing a pack containing it.
- The separate video artifact uses `public/audio/bg_music.mp3`, which `.agents/agent_assets_metadata.toml` records as generated background music. The root promotional MP4 is a separate tracked deliverable. The factory inventory covers the Studio WAVs. Capture the promotional soundtrack’s applicable terms and the MP4’s content provenance before either is repackaged or offered as a library asset.

## New factory content

Record the source revision, creator or rights holder, license identifier and text, required notices, source path, integrity hash, any transformation and the specific permitted distribution uses. Keep the notice with the shipped package and validate duplicate content, supported formats, safe decode size and scientific root-note metadata before release. Negotiate and record permission for content with ambiguous or restrictive terms. Per-note transposition, aliases and variations of metadata count toward neither the distinct-preset nor the distinct-source targets. A new sample zone counts as a source recording only when it contains genuinely different recorded material.
